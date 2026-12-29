"""Sign in with a Google account (Gmail or Google Workspace).

The browser opens Google's sign-in in a popup, or in the same window in an installed app (OpenID Connect,
response_type=id_token, with a nonce it checks itself) and sends the ID token here. We only trust it after checking the signature against Google's public keys, who it is
for (our client id), who issued it (Google) and that it is fresh.
"""
import time

import jwt
from django.conf import settings

from realtime.providers import Identity, Provider, SignInError

JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
MAX_TOKEN_AGE = 600  # seconds. A login is sent at once, so an old token is a stolen or replayed one.

_jwks = jwt.PyJWKClient(JWKS_URL, cache_keys=True, lifespan=3600)  # fetches and remembers Google's keys


def verify_id_token(id_token):
    client_id = settings.GOOGLE_CLIENT_ID
    if not client_id:
        raise SignInError("Inloggning med Google är inte påslagen.")
    try:
        key = _jwks.get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token, key, algorithms=["RS256"], audience=client_id, issuer=ISSUERS, leeway=30,
            options={"require": ["exp", "iat", "aud", "iss", "sub"]},
        )
    except jwt.PyJWTError:
        raise SignInError("Google-inloggningen kunde inte godkännas.") from None
    allowed = settings.GOOGLE_ALLOWED_DOMAINS
    if allowed and claims.get("hd") not in allowed:  # hd: the Workspace domain. Personal accounts have none.
        raise SignInError("Din organisation har inte tillgång.")
    if time.time() - claims["iat"] > MAX_TOKEN_AGE:
        raise SignInError("Inloggningen är för gammal. Försök igen.")
    return claims


class Google(Provider):
    id = "google"
    label = "Google"

    def enabled(self):
        return bool(settings.GOOGLE_CLIENT_ID)

    def verify(self, credential):
        claims = verify_id_token(credential)
        # sub is the account's stable id at Google. The address is used only if Google has verified it,
        # and a new account still confirms it by mail (confirmation.py).
        email = claims.get("email", "") if claims.get("email_verified") is True else ""
        return Identity(subject=claims["sub"], name=claims.get("email") or claims.get("name") or "", email=email)
