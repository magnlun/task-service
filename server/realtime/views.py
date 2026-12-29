from django.conf import settings
from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from knox.models import get_token_model
from knox.views import LoginView as KnoxLoginView
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.authtoken.serializers import AuthTokenSerializer
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from realtime import confirmation, webpush
from realtime.auth import expiry_for, push_expiry
from realtime.casing import from_wire, to_wire
from realtime.external import (
    NeedsEmail, NeedsLink, link, link_pending, read_pending, unlink, user_for, user_from_pending,
)
from realtime.models import SESSION_TTL, PushSubscription, UserSettings, get_settings, session_ttl
from realtime.password_reset import send_reset_email, user_for_link
from realtime.providers import SignInError, get_provider

from tasks.actor import acting_as
from tasks.models import email_in_use
from tasks.services import leave_all_groups

User = get_user_model()

class LoginView(KnoxLoginView):
    """POST {"username", "password"} -> {"token", "expiry"}"""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [AnonRateThrottle]

    def post(self, request, format=None):
        serializer = AuthTokenSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        if confirmation.needs_confirmation(user):  # said only to someone who knows the password
            return Response({
                "code": "email_unconfirmed",
                "detail": "Bekräfta din e-postadress först. Öppna länken i mejlet vi skickade.",
            }, status=403)
        request.user = user  # Knox makes the token for request.user
        return super().post(request, format=format)

    def get_token_ttl(self):
        return session_ttl(self.request.user)


class RegisterThrottle(AnonRateThrottle):
    scope = "register"


class RegisterSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)
    email = serializers.EmailField(max_length=254)

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("A user with that username already exists.")
        return value

    def validate(self, attrs):
        try:
            password_validation.validate_password(attrs["password"], User(username=attrs["username"]))
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": list(error.messages)})
        return attrs

    def validate_email(self, value):
        if email_in_use(value):
            raise serializers.ValidationError("A user with that email already exists.")
        return value


class RegisterView(APIView):
    """POST {"username", "password", "email"} -> 201 {"username", "needsConfirmation", "email"}.
    With needsConfirmation, a link is mailed and the account can log in once it is opened. Otherwise log in at once.
    Off if ALLOW_REGISTRATION is False."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [RegisterThrottle]

    def post(self, request):
        if not settings.ALLOW_REGISTRATION:
            raise NotFound()
        confirmation.forget_stale_signups()  # before the checks: an old unconfirmed account gives its name back
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        needed = confirmation.required()
        user = User.objects.create_user(**serializer.validated_data, email_confirmed=not needed)
        if needed:
            confirmation.send_confirmation(user)
        return Response({"username": user.username, "needsConfirmation": needed, "email": user.email}, status=201)


class AccountSerializer(serializers.ModelSerializer):
    # Declared here so the username check ignores case (like registration) and ignores the user's own row
    username = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    email = serializers.EmailField(max_length=254, allow_blank=True)
    has_password = serializers.SerializerMethodField()
    identities = serializers.SerializerMethodField()
    pending_email = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = ["username", "email", "pending_email", "has_password", "identities"]

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError("A user with that username already exists.")
        return value

    def validate_email(self, value):
        if not value and self.instance.has_usable_password():
            raise serializers.ValidationError("Email is required.")
        if email_in_use(value, exclude_pk=self.instance.pk):
            raise serializers.ValidationError("A user with that email already exists.")
        return value

    def get_identities(self, user):
        return sorted(user.identities.values_list("provider", flat=True))

    def get_has_password(self, user):
        return user.has_usable_password()


class PasswordThrottle(UserRateThrottle):
    scope = "password"  # the current password is checked here, so guessing it is limited


class AccountView(APIView):
    """GET or PATCH /api/account/ -> {"username", "email", "pendingEmail", ...}. email may be "" (none).

    A new email is not used at once: it is pendingEmail until the link mailed to it is opened (see confirmation.py).
    Sending the current email again cancels a pending change.

    DELETE {"password"} -> 204, or {"username"} for an account without a password. Deletes the account for good, and
    the groups where the user is the only member. Other groups are left. Every session is logged out."""
    permission_classes = [permissions.IsAuthenticated]

    def get_throttles(self):
        return [PasswordThrottle()] if self.request.method == "DELETE" else []

    def get(self, request):
        return Response(to_wire(AccountSerializer(request.user).data))

    def patch(self, request):
        if not isinstance(request.data, dict):
            raise ValidationError("Send a JSON object.")
        serializer = AccountSerializer(request.user, data=from_wire(request.data), partial=True)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data.pop("email", None)
        user = serializer.save()
        if email is not None:
            confirmation.change_email(user, email)
        return Response(to_wire(AccountSerializer(user).data))

    def delete(self, request):
        user = request.user
        if user.has_usable_password():
            if not user.check_password(_body(request, "password")):
                raise ValidationError({"password": ["Fel lösenord."]})
        elif _body(request, "username") != user.username:
            raise ValidationError({"username": ["Fel användarnamn."]})
        with transaction.atomic(), acting_as(user):
            leave_all_groups(user)
            user.delete()  # the sessions go too, which closes their sockets (signals.py)
        return Response(status=204)


class PasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Wrong password.")
        return value

    def validate_new_password(self, value):
        try:
            password_validation.validate_password(value, self.context["request"].user)
        except DjangoValidationError as error:
            raise serializers.ValidationError(list(error.messages))
        return value


class PasswordView(APIView):
    """POST /api/account/password/ {"currentPassword", "newPassword"} -> 204.
    Every other session of the user is logged out (and their sockets closed). This one stays."""
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [PasswordThrottle]

    def post(self, request):
        if not isinstance(request.data, dict):
            raise ValidationError("Send a JSON object.")
        serializer = PasswordSerializer(data=from_wire(request.data), context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        get_token_model().objects.filter(user=request.user).exclude(digest=request.auth.digest).delete()
        # Also those of sessions that have expired, which are not deleted with their session
        PushSubscription.objects.filter(user=request.user).exclude(session_digest=request.auth.digest).delete()
        return Response(status=204)


class SettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserSettings
        fields = ["session_length", "default_view", "show_done", "notify_by_default"]


class SettingsView(APIView):
    """GET or PATCH /api/settings/ -> {"sessionLength": "12h"|"1d"|"7d"|"30d", "defaultView": "month"|"flow"}

    Changing sessionLength applies to all the user's sessions (devices) at once.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(to_wire(SettingsSerializer(get_settings(request.user)).data))

    def patch(self, request):
        if not isinstance(request.data, dict):
            raise ValidationError("Send a JSON object.")
        current = get_settings(request.user)
        serializer = SettingsSerializer(current, data=from_wire(request.data), partial=True)
        serializer.is_valid(raise_exception=True)
        saved = serializer.save()
        if "session_length" in serializer.validated_data:
            self.apply_session_length(request.user, SESSION_TTL[saved.session_length])
        return Response(to_wire(SettingsSerializer(saved).data))

    @staticmethod
    def apply_session_length(user, ttl):
        """Both a shorter and a longer length take effect now, not at the next renewal."""
        for token in get_token_model().objects.filter(user=user, expiry__gt=timezone.now()):
            expiry = expiry_for(token, ttl)
            if expiry != token.expiry:
                token.expiry = expiry
                token.save(update_fields=["expiry"])
                push_expiry(token)


class PushKeysSerializer(serializers.Serializer):
    p256dh = serializers.CharField(max_length=200)
    auth = serializers.CharField(max_length=100)


class PushSubscriptionSerializer(serializers.Serializer):
    """What PushSubscription.toJSON() gives in the browser."""
    endpoint = serializers.CharField(max_length=1000)
    keys = PushKeysSerializer()

    def validate_endpoint(self, value):
        if not webpush.is_push_service(value):
            raise serializers.ValidationError("Unknown push service.")
        return value


class PushView(APIView):
    """/api/push/: web push notifications to this device.
    GET -> {"publicKey"}, null if the server has web push switched off.
    POST {"endpoint", "keys": {"p256dh", "auth"}} -> 204. Turns them on. A device belongs to whoever did it last.
    DELETE {"endpoint"} -> 204. Turns them off."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({"publicKey": webpush.public_key()})

    def post(self, request):
        serializer = PushSubscriptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        PushSubscription.objects.update_or_create(endpoint=data["endpoint"], defaults={
            "user": request.user, **data["keys"], "session_digest": getattr(request.auth, "digest", ""),
        })
        return Response(status=204)

    def delete(self, request):
        endpoint = request.data.get("endpoint") if isinstance(request.data, dict) else None
        if not isinstance(endpoint, str):
            raise ValidationError({"endpoint": ["This field is required."]})
        PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
        return Response(status=204)


class PushTestThrottle(UserRateThrottle):
    scope = "push_test"


class PushTestView(APIView):
    """POST /api/push/test/ {"endpoint"} -> 204: a test notification to one of the user's own devices.
    400 with the reason in "detail" if it could not be sent."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [PushTestThrottle]

    def post(self, request):
        endpoint = request.data.get("endpoint") if isinstance(request.data, dict) else None
        subscription = PushSubscription.objects.filter(user=request.user, endpoint=str(endpoint)).first()
        if subscription is None or not settings.VAPID_PRIVATE_KEY:
            raise ValidationError({"detail": ["Enheten är inte registrerad. Slå av och på notiserna igen."]})
        try:
            webpush.send_test(subscription)
        except webpush.PushError as error:
            raise ValidationError({"detail": [str(error)]})
        return Response(status=204)


class ResetRequestThrottle(AnonRateThrottle):
    scope = "reset"  # an email is sent, so how many one visitor can ask for is limited


class ResetConfirmThrottle(AnonRateThrottle):
    scope = "reset_confirm"


class PasswordResetRequestView(APIView):
    """POST /api/password-reset/ {"email"} -> 204, whether or not the address has an account (so it can not be probed).

    Accounts with that email (not case sensitive) and a password each get a mail with a link. An account that only
    signs in with Microsoft has no password to reset.
    """

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ResetRequestThrottle]

    def post(self, request):
        email = request.data.get("email") if isinstance(request.data, dict) else None
        if not isinstance(email, str) or not email.strip() or len(email) > 254:
            raise ValidationError({"email": ["Enter an email address."]})
        for user in User.objects.filter(email__iexact=email.strip(), is_active=True):
            send_reset_email(user)
        return Response(status=204)


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(max_length=40)
    token = serializers.CharField(max_length=100)
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)


class PasswordResetConfirmView(APIView):
    """POST /api/password-reset/confirm/ {"uid", "token", "password"} -> 204. Every session of the user is logged out."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ResetConfirmThrottle]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = user_for_link(data["uid"], data["token"])
        if user is None:
            raise ValidationError({"detail": ["The link is wrong or has expired. Ask for a new one."]})
        try:
            password_validation.validate_password(data["password"], user)
        except DjangoValidationError as error:
            raise ValidationError({"password": list(error.messages)})
        user.set_password(data["password"])
        user.email_confirmed = True  # the link was mailed to the address, so it is the user's
        user.save(update_fields=["password", "email_confirmed"])
        get_token_model().objects.filter(user=user).delete()  # whoever had the old password is out too
        PushSubscription.objects.filter(user=user).delete()
        return Response(status=204)


class ExternalSessionView(LoginView):
    """Signs a user in who has been found through another service. Same session as a password login."""

    def sign_in(self, request, user, format=None):
        if not user.is_active:
            raise ValidationError("Kontot är avstängt.")
        request.user = user
        return KnoxLoginView.post(self, request, format=format)  # not LoginView.post: that checks a password

    def get_post_response_data(self, request, token, instance):
        return {**super().get_post_response_data(request, token, instance), "username": request.user.username}

    @staticmethod
    def needs_link(provider_id, needs):
        return Response({"needsLink": True, "provider": provider_id, "email": needs.email, "pending": needs.pending})

    def sign_in_or_confirm(self, request, user, format=None):
        """A new account is not signed in: it is mailed a link to confirm its address first."""
        if confirmation.needs_confirmation(user):
            confirmation.send_confirmation(user)
            return Response({"needsConfirmation": True, "email": user.email})
        return self.sign_in(request, user, format)


def _body(request, name):
    value = request.data.get(name) if isinstance(request.data, dict) else None
    if not isinstance(value, str):
        raise ValidationError(f"Send {name}.")
    return value


def verified_identity(request, provider_id):
    try:
        provider = get_provider(provider_id)
        return provider, provider.verify(_body(request, "credential"))
    except SignInError as error:
        raise ValidationError(str(error))


class ExternalLoginView(ExternalSessionView):
    """POST /api/login/<provider>/ {"credential"} -> one of
    {"token", "expiry", "username"}: signed in,
    {"needsEmail": true, "pending"}: no usable address, send one to /api/login/external/email/,
    {"needsLink": true, "provider", "email", "pending"}: an account has the address. Log in to it and send pending to
        POST /api/account/identities/<provider>/ to link this sign-in,
    {"needsConfirmation": true, "email"}: the account's address is not confirmed yet (a link is mailed)."""

    def post(self, request, provider, format=None):
        provider, identity = verified_identity(request, provider)
        try:
            user = user_for(provider.id, identity)
        except SignInError as error:
            raise ValidationError(str(error))
        except NeedsEmail as needs:
            return Response({"needsEmail": True, "pending": needs.pending})
        except NeedsLink as needs:
            return self.needs_link(provider.id, needs)
        return self.sign_in_or_confirm(request, user, format)


class ExternalEmailSerializer(serializers.Serializer):
    pending = serializers.CharField()
    email = serializers.EmailField(max_length=254)


class ExternalEmailView(ExternalSessionView):
    """POST {"pending", "email"} -> like /api/login/<provider>/. Makes the user, now that there is an email."""

    def post(self, request, format=None):
        serializer = ExternalEmailSerializer(data=request.data if isinstance(request.data, dict) else {})
        serializer.is_valid(raise_exception=True)
        pending = serializer.validated_data["pending"]
        try:
            user = user_from_pending(pending, serializer.validated_data["email"])
        except NeedsLink as needs:
            return self.needs_link(read_pending(pending)["provider"], needs)
        except SignInError as error:
            raise ValidationError(str(error))
        return self.sign_in_or_confirm(request, user, format)


class ConfirmThrottle(AnonRateThrottle):
    scope = "confirm"


class ConfirmEmailSerializer(serializers.Serializer):
    uid = serializers.CharField(max_length=40)
    token = serializers.CharField(max_length=100)


class ConfirmEmailView(ExternalSessionView):
    """POST /api/confirm-email/ {"uid", "token"}, from the link in the mail.

    A new account: -> {"kind": "signup", "token", "expiry", "username"}. It is confirmed and signed in.
    A changed address: -> {"kind": "change", "email"}. The new address is now the account's.
    """

    throttle_classes = [ConfirmThrottle]

    def post(self, request, format=None):
        serializer = ConfirmEmailSerializer(data=request.data if isinstance(request.data, dict) else {})
        serializer.is_valid(raise_exception=True)
        try:
            user, kind = confirmation.confirm(serializer.validated_data["uid"], serializer.validated_data["token"])
        except confirmation.ConfirmError as error:
            raise ValidationError({"detail": [str(error)]})
        if kind == "change":
            return Response({"kind": "change", "email": user.email})
        return self.sign_in(request, user, format)

    def get_post_response_data(self, request, token, instance):
        return {**super().get_post_response_data(request, token, instance), "kind": "signup"}


class ConfirmResendThrottle(AnonRateThrottle):
    scope = "confirm_resend"  # an email is sent


class ConfirmResendView(APIView):
    """POST /api/confirm-email/resend/ {"username", "password"} -> 204. Mails the link again to an account that is not
    confirmed yet. The password is asked for so that nobody else can make it send mail."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ConfirmResendThrottle]

    def post(self, request):
        serializer = AuthTokenSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        if confirmation.needs_confirmation(user):
            confirmation.send_confirmation(user)
        return Response(status=204)


class IdentityView(APIView):
    """POST /api/account/identities/<provider>/ links a service. DELETE removes it.
    Send {"credential"} from the service, or {"pending"} from a sign-in that answered needsLink (or needsEmail)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, provider):
        pending = request.data.get("pending") if isinstance(request.data, dict) else None
        try:
            if isinstance(pending, str):
                link_pending(request.user, provider, pending)
            else:
                verified_provider, identity = verified_identity(request, provider)
                link(request.user, verified_provider, identity)
        except SignInError as error:
            raise ValidationError(str(error))
        return Response(to_wire(AccountSerializer(request.user).data))

    def delete(self, request, provider):
        try:
            unlink(request.user, provider)
        except SignInError as error:
            raise ValidationError(str(error))
        return Response(to_wire(AccountSerializer(request.user).data))
