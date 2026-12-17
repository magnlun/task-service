"""Confirming an email address: a new account's, or a new address for an existing account.

A new account (from signing up, or the first sign-in with another service) has email_confirmed False and can not log
in until the link mailed to its address is opened. A changed address waits in pending_email until the link mailed to
the new address is opened. Both are off when settings.REQUIRE_EMAIL_CONFIRMATION is False.

The token is made from the user's id, the addresses and whether it is confirmed, so it works once: confirming changes
what it was made from, and so does asking for yet another address.
"""
import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core.mail import EmailMultiAlternatives
from django.db import IntegrityError, transaction
from django.template.loader import render_to_string
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from django.utils.encoding import force_bytes
from django.utils.http import base36_to_int, urlsafe_base64_decode, urlsafe_base64_encode

from tasks.models import email_in_use

User = get_user_model()
log = logging.getLogger(__name__)

# A new account that was never confirmed gives its username and address back after this long
STALE_SIGNUP = timedelta(hours=24)
BAD_LINK = "Länken är fel, redan använd eller för gammal."


class ConfirmError(Exception):
    """The message is fit to show the user."""


class ConfirmationTokenGenerator(PasswordResetTokenGenerator):
    key_salt = "realtime.confirmation.ConfirmationTokenGenerator"

    def _make_hash_value(self, user, timestamp):
        return f"{user.pk}{timestamp}{user.email}{user.pending_email}{user.email_confirmed}"

    def check_token(self, user, token):
        """Like Django's, but with EMAIL_CONFIRMATION_TIMEOUT instead of PASSWORD_RESET_TIMEOUT."""
        if not (user and isinstance(token, str)):
            return False
        try:
            ts = base36_to_int(token.split("-")[0])
        except ValueError:
            return False
        if self._num_seconds(self._now()) - ts > settings.EMAIL_CONFIRMATION_TIMEOUT:
            return False
        return any(
            constant_time_compare(self._make_token_with_timestamp(user, ts, secret), token)
            for secret in [self.secret, *self.secret_fallbacks]
        )


tokens = ConfirmationTokenGenerator()


def required():
    return settings.REQUIRE_EMAIL_CONFIRMATION


def needs_confirmation(user):
    """True if the user may not log in yet."""
    return required() and not user.email_confirmed


def forget_stale_signups():
    """Delete new accounts that were never confirmed within STALE_SIGNUP, so someone who signed up with another
    person's address, or mistyped their own, does not keep it (or the username) for ever."""
    User.objects.filter(
        email_confirmed=False, last_login__isnull=True, is_staff=False,
        date_joined__lt=timezone.now() - STALE_SIGNUP,
    ).delete()


def link_for(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    return f"{settings.SITE_URL}/confirm-email/{uid}/{tokens.make_token(user)}"


def send_confirmation(user):
    """Mail the link: to pending_email if the user is changing address, otherwise to email (a new account)."""
    change = bool(user.pending_email)
    address = user.pending_email or user.email
    context = {
        "change": change,
        "app_name": settings.APP_NAME,
        "username": user.username,
        "email": address,
        "link": link_for(user),
        "hours": settings.EMAIL_CONFIRMATION_TIMEOUT // 3600,
    }
    try:
        mail = EmailMultiAlternatives(
            "Bekräfta din nya e-postadress" if change else f"Välkommen till {settings.APP_NAME}",
            render_to_string("realtime/email/confirm_email.txt", context),
            settings.DEFAULT_FROM_EMAIL,
            [address],
        )
        mail.attach_alternative(render_to_string("realtime/email/confirm_email.html", context), "text/html")
        mail.send()
    except Exception:  # noqa: BLE001 - the user can ask for the mail again, so a failure is only logged
        log.exception("Could not send a confirmation email to user %s", user.pk)


def change_email(user, email):
    """Set the user's address. A new one waits in pending_email, and is mailed a link, if confirmation is required.
    Removing the address (""), or going back to the current one, needs no link and cancels a pending change."""
    if not required() or not email or email.lower() == user.email.lower():
        user.email, user.pending_email = email, ""
        user.save(update_fields=["email", "pending_email"])
        return
    user.pending_email = email
    user.save(update_fields=["pending_email"])
    send_confirmation(user)


def confirm(uid, token):
    """Open a link. Returns (user, kind): kind is "signup" for a new account and "change" for a new address.
    Raises ConfirmError."""
    try:
        pk = urlsafe_base64_decode(uid).decode()
    except (TypeError, ValueError, UnicodeDecodeError):
        raise ConfirmError(BAD_LINK) from None
    with transaction.atomic():
        user = User.objects.select_for_update().filter(pk=pk, is_active=True).first() if pk.isdigit() else None
        if user is None or not tokens.check_token(user, token):
            raise ConfirmError(BAD_LINK)
        if user.pending_email:
            if email_in_use(user.pending_email, exclude_pk=user.pk):
                raise ConfirmError("Adressen används redan av ett annat konto.")
            user.email, user.pending_email, user.email_confirmed = user.pending_email, "", True
            kind = "change"
        elif not user.email_confirmed:
            user.email_confirmed = True
            kind = "signup"
        else:
            raise ConfirmError(BAD_LINK)
        try:
            with transaction.atomic():
                user.save(update_fields=["email", "pending_email", "email_confirmed"])
        except IntegrityError:  # the address was taken at the same moment
            raise ConfirmError("Adressen används redan av ett annat konto.") from None
    return user, kind
