import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction

from tasks.models import ExternalIdentity, email_in_use
from .confirmation import forget_stale_signups, required as confirmation_required
from .providers import SignInError

User = get_user_model()
PENDING_SALT, PENDING_MAX_AGE = "external-pending", 900  # seconds to fill in the email


class EmailTaken(Exception):
    """Another account has the email that was entered."""


class NeedsEmail(Exception):
    """A new account without a usable email. The user is made only when they have entered one."""

    def __init__(self, pending):
        self.pending = pending


def free_username(name):
    base = re.sub(r"[^\w.@+-]", "", (name or "user").split("@")[0])[:140] or "user"
    candidate, number = base, 1
    while User.objects.filter(username__iexact=candidate).exists():
        number += 1
        candidate = f"{base}{number}"
    return candidate


def known_user(provider_id, subject):
    identity = ExternalIdentity.objects.select_related("user").filter(provider=provider_id, subject=subject).first()
    return identity.user if identity else None


def create_user(provider_id, subject, name, email):
    with transaction.atomic():
        # no password. Not confirmed yet: the address came from the provider or was typed in, and is not proven
        user = User.objects.create_user(free_username(name), email=email, email_confirmed=not confirmation_required())
        ExternalIdentity.objects.create(user=user, provider=provider_id, subject=subject)
    return user


def user_for(provider_id, identity):
    forget_stale_signups()
    user = known_user(provider_id, identity.subject)
    if user:
        return user
    if not settings.ALLOW_REGISTRATION:
        raise SignInError("Nya konton kan inte skapas just nu.")
    if identity.email and not email_in_use(identity.email):
        return create_user(provider_id, identity.subject, identity.name, identity.email)
    raise NeedsEmail(signing.dumps(
        {"provider": provider_id, "subject": identity.subject, "name": identity.name}, salt=PENDING_SALT
    ))


def user_from_pending(pending, email):
    try:
        data = signing.loads(pending, salt=PENDING_SALT, max_age=PENDING_MAX_AGE)
    except signing.BadSignature:
        raise SignInError("Inloggningen är för gammal. Försök igen.") from None
    forget_stale_signups()
    user = known_user(data["provider"], data["subject"])  # already made, say by a double click
    if user:
        return user
    if not settings.ALLOW_REGISTRATION:
        raise SignInError("Nya konton kan inte skapas just nu.")
    if email_in_use(email):
        raise EmailTaken
    return create_user(data["provider"], data["subject"], data["name"], email)


def link(user, provider, identity):
    if ExternalIdentity.objects.filter(user=user, provider=provider.id).exists():
        raise SignInError(f"Du har redan kopplat ett {provider.label}-konto.")
    if ExternalIdentity.objects.filter(provider=provider.id, subject=identity.subject).exists():
        raise SignInError(f"Det {provider.label}-kontot används redan av ett annat konto.")
    ExternalIdentity.objects.create(user=user, provider=provider.id, subject=identity.subject)


def unlink(user, provider_id):
    """Remove a provider, as long as there is another way in: a password or another provider."""
    if not user.has_usable_password() and user.identities.exclude(provider=provider_id).count() == 0:
        raise SignInError("Sätt ett lösenord först, annars kan du inte logga in.")
    user.identities.filter(provider=provider_id).delete()
