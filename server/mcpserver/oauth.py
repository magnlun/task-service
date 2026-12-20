"""Signing in an MCP client: OAuth 2.1 with PKCE, as the MCP authorization spec describes.

1. The client calls /mcp without a token and gets 401 with a link to the protected resource metadata (RFC 9728),
   which names this site as the authorization server. Its metadata (RFC 8414) gives the endpoints below.
2. The client registers itself (RFC 7591) and opens the browser at {SITE_URL}/authorize. That is a page of the
   app: the user signs in there exactly as in the app (password, Microsoft, Google), then approves the client.
   The page asks AuthorizeView to check the request and, once approved, to make a code.
3. The browser goes back to the client with the code, and the client exchanges it for a token at TokenView.

The token is an ordinary session token, like the app's: it follows the user's session length, is renewed when
used, and ends with "log out everywhere". There are no refresh tokens: when it has expired the client signs in
again, which is one click on the consent page if the user is still signed in to the app.
"""
import base64
import hashlib
import re
import secrets
from datetime import timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from django.conf import settings
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from knox.models import AuthToken
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from realtime.models import session_ttl

from .models import AuthorizationCode, OAuthClient

CODE_TTL = timedelta(minutes=2)
LOOPBACK = {"localhost", "127.0.0.1", "::1"}
BLOCKED_SCHEMES = {"javascript", "data", "file", "vbscript", "about", "blob", "ftp", "ws", "wss"}


def resource_url(path="/mcp"):
    """The MCP endpoint's address, which identifies it as an OAuth resource (RFC 8707)."""
    return settings.SITE_URL + path


def resource_metadata_url(path="/mcp"):
    return f"{settings.SITE_URL}/.well-known/oauth-protected-resource{path}"


def protected_resource_metadata(request, path=""):
    """RFC 9728, at /.well-known/oauth-protected-resource/mcp, for /mcp/ with the slash, and without a path."""
    return JsonResponse({
        "resource": resource_url("/mcp/" if path == "mcp/" else "/mcp"),
        "authorization_servers": [settings.SITE_URL],
        "bearer_methods_supported": ["header"],
        "resource_name": settings.APP_NAME,
    })


def authorization_server_metadata(request):
    """RFC 8414, at /.well-known/oauth-authorization-server."""
    return JsonResponse({
        "issuer": settings.SITE_URL,
        "authorization_endpoint": f"{settings.SITE_URL}/authorize",  # a page of the app, see client/src/auth
        "token_endpoint": f"{settings.SITE_URL}/api/oauth/token/",
        "registration_endpoint": f"{settings.SITE_URL}/api/oauth/register/",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "authorization_response_iss_parameter_supported": True,
    })


def digest(code):
    return hashlib.sha256(code.encode()).hexdigest()


def valid_redirect_uri(uri):
    """https anywhere, http only to this computer (a client listening on a local port), or an app's own scheme."""
    if not isinstance(uri, str) or len(uri) > 2000:
        return False
    try:
        parts = urlsplit(uri)
    except ValueError:
        return False
    if parts.fragment:
        return False
    if parts.scheme == "https":
        return bool(parts.hostname)
    if parts.scheme == "http":
        return parts.hostname in LOOPBACK
    return bool(re.fullmatch(r"[a-z][a-z0-9+.-]*", parts.scheme)) and parts.scheme not in BLOCKED_SCHEMES


def redirect_matches(registered, given):
    """Exactly as registered; for this computer the port may differ, since it is picked when the client starts
    (RFC 8252, section 7.3)."""
    if given == registered:
        return True
    a, b = urlsplit(registered), urlsplit(given)
    return (a.scheme == b.scheme == "http" and a.hostname in LOOPBACK and a.hostname == b.hostname
            and a.path == b.path and a.query == b.query)


def with_query(uri, params):
    """uri with params added to its query string."""
    parts = urlsplit(uri)
    query = parse_qsl(parts.query, keep_blank_values=True) + [(k, v) for k, v in params.items() if v is not None]
    return urlunsplit(parts._replace(query=urlencode(query)))


class AuthorizeError(Exception):
    """A request that can not go back to the client: shown on the page instead (unknown client, wrong redirect)."""


def check_authorization(params):
    """Checks the authorization request. Returns (client, redirect_uri, error); with an error the browser goes back
    to the client with it, as OAuth says. Raises AuthorizeError when the client or redirect can not be trusted."""
    client = OAuthClient.objects.filter(client_id=params.get("client_id") or "").first()
    if client is None:
        raise AuthorizeError("Okänd klient. Starta inloggningen igen från programmet.")
    redirect_uri = params.get("redirect_uri")
    if not redirect_uri and len(client.redirect_uris) == 1:
        redirect_uri = client.redirect_uris[0]
    if not redirect_uri or not any(redirect_matches(r, redirect_uri) for r in client.redirect_uris):
        raise AuthorizeError("Programmet skickade en adress att återvända till som det inte har registrerat.")

    error = None
    if params.get("response_type") != "code":
        error = ("unsupported_response_type", "Only response_type=code is supported.")
    elif params.get("code_challenge_method") != "S256" or not params.get("code_challenge"):
        error = ("invalid_request", "PKCE with code_challenge_method=S256 is required.")
    elif params.get("resource") and params["resource"].rstrip("/") != resource_url().rstrip("/"):
        error = ("invalid_target", "Unknown resource.")
    return client, redirect_uri, error


def back_to_client(redirect_uri, state, **params):
    return with_query(redirect_uri, {**params, "state": state, "iss": settings.SITE_URL})


class AuthorizeView(APIView):
    """For the app's /authorize page, signed in as the user (the app's own token).

    GET with the authorization request as query: checks it, and tells what to show: {"clientName", "redirectHost"}.
    POST with the same parameters and "approve": true or false: {"redirectTo"}, where the page sends the browser.
    Either answers 400 {"error"} with a message for the page when the client can not be sent back to.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            client, redirect_uri, error = check_authorization(request.query_params)
        except AuthorizeError as problem:
            return Response({"error": str(problem)}, status=400)
        if error:
            state = request.query_params.get("state")
            return Response({"redirectTo": back_to_client(redirect_uri, state, error=error[0],
                                                          error_description=error[1])})
        return Response({"clientName": client.name, "redirectHost": urlsplit(redirect_uri).netloc or redirect_uri})

    def post(self, request):
        params = request.data if isinstance(request.data, dict) else {}
        try:
            client, redirect_uri, error = check_authorization(params)
        except AuthorizeError as problem:
            return Response({"error": str(problem)}, status=400)
        state = params.get("state")
        if error:
            return Response({"redirectTo": back_to_client(redirect_uri, state, error=error[0],
                                                          error_description=error[1])})
        if params.get("approve") is not True:
            return Response({"redirectTo": back_to_client(redirect_uri, state, error="access_denied")})

        code = secrets.token_urlsafe(32)
        AuthorizationCode.objects.filter(expires_at__lt=timezone.now()).delete()
        AuthorizationCode.objects.create(
            code_hash=digest(code), client=client, user=request.user, redirect_uri=redirect_uri,
            code_challenge=params["code_challenge"], resource=params.get("resource") or "",
            expires_at=timezone.now() + CODE_TTL,
        )
        return Response({"redirectTo": back_to_client(redirect_uri, state, code=code)})


class RegisterThrottle(AnonRateThrottle):
    scope = "oauth_register"


class OAuthView(APIView):
    """An endpoint the MCP client calls itself: no session, and errors as OAuth describes them."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    @staticmethod
    def oauth_error(error, description, status=400):
        return Response({"error": error, "error_description": description}, status=status,
                        headers={"Cache-Control": "no-store"})


class RegisterView(OAuthView):
    """POST /api/oauth/register/ - dynamic client registration (RFC 7591), for public clients."""

    throttle_classes = [RegisterThrottle]

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        uris = data.get("redirect_uris")
        if not isinstance(uris, list) or not uris or len(uris) > 10 or not all(map(valid_redirect_uri, uris)):
            return self.oauth_error("invalid_redirect_uri",
                                    "Give 1-10 redirect_uris: https, http://localhost or an app's own scheme.")
        name = data.get("client_name")
        name = name.strip()[:200] if isinstance(name, str) and name.strip() else "MCP-klient"
        client = OAuthClient.objects.create(name=name, redirect_uris=uris)
        return Response({
            "client_id": client.client_id,
            "client_id_issued_at": int(client.created_at.timestamp()),
            "client_name": client.name,
            "redirect_uris": uris,
            "grant_types": ["authorization_code"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        }, status=201)


class TokenThrottle(AnonRateThrottle):
    scope = "oauth_token"


def pkce_ok(verifier, challenge):
    if not isinstance(verifier, str) or not re.fullmatch(r"[A-Za-z0-9\-._~]{43,128}", verifier):
        return False
    made = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return secrets.compare_digest(made, challenge)


class TokenView(OAuthView):
    """POST /api/oauth/token/ (form encoded) - exchanges a code for a token: grant_type=authorization_code,
    code, redirect_uri, client_id, code_verifier and optionally resource."""

    throttle_classes = [TokenThrottle]

    def post(self, request):
        data = request.data
        if data.get("grant_type") != "authorization_code":
            return self.oauth_error("unsupported_grant_type", "Only authorization_code is supported.")
        client = OAuthClient.objects.filter(client_id=data.get("client_id") or "").first()
        if client is None:
            return self.oauth_error("invalid_client", "Unknown client_id.", status=401)

        with transaction.atomic():  # a code works once, even if it is sent twice at the same time
            grant = (AuthorizationCode.objects.select_for_update()
                     .filter(code_hash=digest(data.get("code") or ""), client=client).first())
            if grant is not None:
                grant.delete()
        invalid = None
        if grant is None or grant.expires_at < timezone.now():
            invalid = "The code is unknown, used or expired."
        elif data.get("redirect_uri") and data["redirect_uri"] != grant.redirect_uri:
            invalid = "redirect_uri differs from the one in the authorization request."
        elif not pkce_ok(data.get("code_verifier"), grant.code_challenge):
            invalid = "code_verifier does not match the code_challenge."
        elif data.get("resource") and data["resource"].rstrip("/") != (grant.resource or resource_url()).rstrip("/"):
            return self.oauth_error("invalid_target", "Unknown resource.")
        if invalid:
            return self.oauth_error("invalid_grant", invalid)

        instance, token = AuthToken.objects.create(grant.user, expiry=session_ttl(grant.user))
        return Response({
            "access_token": token,
            "token_type": "Bearer",
            "expires_in": int((instance.expiry - timezone.now()).total_seconds()),
        }, headers={"Cache-Control": "no-store", "Pragma": "no-cache"})
