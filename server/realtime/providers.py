"""Ways to sign in with another service. Each provider proves who someone is; external.py does the rest."""
from dataclasses import dataclass
from functools import cache


class SignInError(Exception):
    """The message is fit to show the user."""


@dataclass
class Identity:
    subject: str  # the provider's stable id for the person
    name: str = ""  # something to make a username from: a username or an email
    email: str = ""  # "" if the provider gave none


class Provider:
    id = ""  # in the address and in the database
    label = ""  # shown to people

    def enabled(self):
        raise NotImplementedError

    def verify(self, credential):
        """Check what the browser got from the provider. Returns an Identity or raises SignInError."""
        raise NotImplementedError


@cache
def providers():
    """All providers by id. Imported when first needed, since each one imports this module."""
    from .google import Google
    from .microsoft import Microsoft

    return {p.id: p for p in (Microsoft(), Google())}


def get_provider(provider_id):
    provider = providers().get(provider_id)
    if provider is None or not provider.enabled():
        raise SignInError("Den inloggningen är inte påslagen.")
    return provider


def label_of(provider_id):
    provider = providers().get(provider_id)
    return provider.label if provider else provider_id