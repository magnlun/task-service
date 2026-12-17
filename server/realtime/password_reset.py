"""Forgot password: an email with a link that holds a one-time token.

The token comes from Django's token generator. It is made from the user's id, password hash and last login,
so it stops working as soon as the password changes (the link works once) or the user logs in, and
PASSWORD_RESET_TIMEOUT limits how long it lives.
"""
import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail, EmailMultiAlternatives
from django.template.loader import render_to_string
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from realtime.providers import label_of

User = get_user_model()
log = logging.getLogger(__name__)


def send_reset_email(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    external_only = not user.has_usable_password()
    names = [label_of(p) for p in sorted(user.identities.values_list("provider", flat=True))]
    context = {
        "external_only": external_only,
        "providers": " och ".join(names) or "en annan tjänst",
        "app_name": settings.APP_NAME,
        "username": user.username,
        "link": f"{settings.SITE_URL}/reset-password/{uid}/{default_token_generator.make_token(user)}",
        "minutes": settings.PASSWORD_RESET_TIMEOUT // 60,
    }
    try:
        # Plain text first, which every mail app can show, and the designed HTML version as an alternative
        mail = EmailMultiAlternatives(
            "Välj ett lösenord" if external_only else "Återställ ditt lösenord",
            render_to_string("realtime/email/password_reset.txt", context),
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
        )
        mail.attach_alternative(render_to_string("realtime/email/password_reset.html", context), "text/html")
        mail.send()
    except Exception:  # noqa: BLE001 - the answer must not tell if an address has an account, so a failure is only logged
        log.exception("Could not send a password reset email to user %s", user.pk)


def user_for_link(uid, token):
    """The user a reset link belongs to, or None if the link is wrong, used or too old."""
    try:
        user = User.objects.get(pk=urlsafe_base64_decode(uid).decode(), is_active=True)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist, UnicodeDecodeError):
        return None
    return user if default_token_generator.check_token(user, token) else None
