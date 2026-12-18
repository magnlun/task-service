import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction

from tasks.models import ExternalIdentity, email_in_use
from .confirmation import forget_stale_signups, required as confirmation_required
from .providers import Identity, SignInError, get_provider

User = get_user_model()
# A signed note of a proven sign-in with another service, that is not an account's yet: for entering an email,
# or for linking it to an existing account after logging in to that. Seconds it lasts:
PENDING_SALT, PENDING_MAX_AGE = "external-pending", 900


class NeedsEmail(Exception):
    """A new account without a usable email. The user is made only when they have entered one."""

    def __init__(self, pending):
        self.pending = pending


class NeedsLink(Exception):
    """An account already has the address. It is not linked by the address alone (another service's address
    may not be verified): the user logs in to that account, and the pending sign-in is linked to it then."""

    def __init__(self, pending, email):
        self.pending, self.email = pending, email


def pending_for(provider_id, identity):
    return signing.dumps({"provider": provider_id, "subject": identity.subject, "name": identity.name}, salt=PENDING_SALT)


def read_pending(pending):
    try:
        return signing.loads(pending, salt=PENDING_SALT, max_age=PENDING_MAX_AGE)
    except signing.BadSignature:
        raise SignInError("Inloggningen är för gammal. Försök igen.") from None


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
    if not identity.email:
        raise NeedsEmail(pending_for(provider_id, identity))
    if email_in_use(identity.email):
        raise NeedsLink(pending_for(provider_id, identity), identity.email)
    return create_user(provider_id, identity.subject, identity.name, identity.email)


def user_from_pending(pending, email):
    """The user for a pending sign-in, now that they have entered an email. Raises NeedsLink if it is taken."""
    data = read_pending(pending)
    forget_stale_signups()
    user = known_user(data["provider"], data["subject"])  # already made, say by a double click
    if user:
        return user
    if not settings.ALLOW_REGISTRATION:
        raise SignInError("Nya konton kan inte skapas just nu.")
    if email_in_use(email):
        raise NeedsLink(pending, email)
    return create_user(data["provider"], data["subject"], data["name"], email)


def link(user, provider, identity):
    if ExternalIdentity.objects.filter(user=user, provider=provider.id).exists():
        raise SignInError(f"Du har redan kopplat ett {provider.label}-konto.")
    if ExternalIdentity.objects.filter(provider=provider.id, subject=identity.subject).exists():
        raise SignInError(f"Det {provider.label}-kontot används redan av ett annat konto.")
    ExternalIdentity.objects.create(user=user, provider=provider.id, subject=identity.subject)


def link_pending(user, provider_id, pending):
    """Link a pending sign-in (from NeedsLink or NeedsEmail) to the user, who has just logged in."""
    data = read_pending(pending)
    if data["provider"] != provider_id:
        raise SignInError("Inloggningen hör till en annan tjänst.")
    link(user, get_provider(provider_id), Identity(subject=data["subject"], name=data["name"]))


def unlink(user, provider_id):
    """Remove a provider, as long as there is another way in: a password or another provider."""
    if not user.has_usable_password() and user.identities.exclude(provider=provider_id).count() == 0:
        raise SignInError("Sätt ett lösenord först, annars kan du inte logga in.")
    user.identities.filter(provider=provider_id).delete()
