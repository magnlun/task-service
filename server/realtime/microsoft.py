"""Sign in with a Microsoft account: a work or school account (Entra ID) or a personal one (outlook.com and so on).

The browser signs the user in with Microsoft (MSAL, authorization code + PKCE) and sends the ID token here.
We only trust it after checking the signature against Microsoft's public keys, who it is for (our app),
who issued it (the user's own tenant) and that it is fresh.
"""
import time

import jwt
from django.conf import settings

from realtime.providers import Identity, Provider, SignInError

JWKS_URL = "https://login.microsoftonline.com/common/discovery/v2.0/keys"
MAX_TOKEN_AGE = 600  # seconds. A login is sent at once, so an old token is a stolen or replayed one.

_jwks = jwt.PyJWKClient(JWKS_URL, cache_keys=True, lifespan=3600)  # fetches and remembers Microsoft's keys

def verify_id_token(id_token):
    client_id = settings.MICROSOFT_CLIENT_ID
    if not client_id:
        raise SignInError("Inloggning med Microsoft är inte påslagen.")
    try:
        key = _jwks.get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token, key, algorithms=["RS256"], audience=client_id, leeway=30,
            options={"require": ["exp", "iat", "aud", "iss", "sub", "tid"]},
        )
    except jwt.PyJWTError:
        raise SignInError("Microsoft-inloggningen kunde inte godkännas.") from None
    tenant = claims["tid"]
    if claims["iss"] != f"https://login.microsoftonline.com/{tenant}/v2.0":
        raise SignInError("Microsoft-inloggningen kunde inte godkännas.")
    allowed = settings.MICROSOFT_ALLOWED_TENANTS
    if allowed and tenant not in allowed:
        raise SignInError("Din organisation har inte tillgång.")
    if time.time() - claims["iat"] > MAX_TOKEN_AGE:
        raise SignInError("Inloggningen är för gammal. Försök igen.")
    return claims


PENDING_SALT, PENDING_MAX_AGE = "microsoft-pending", 900  # seconds to fill in the email


def identity_key(claims):
    return claims["tid"], claims.get("oid") or claims["sub"]

class Microsoft(Provider):
    id = "microsoft"
    label = "Microsoft"

    def enabled(self):
        return bool(settings.MICROSOFT_CLIENT_ID)

    def verify(self, credential):
        claims = verify_id_token(credential)
        # oid is the user's id in the tenant. If a token has none, sub (the user's id for this app) is the stable one.
        return Identity(
            subject=f"{claims['tid']}:{claims.get('oid') or claims['sub']}",
            name=claims.get("preferred_username") or claims.get("name") or "",
            email=claims.get("email", ""),
        )
