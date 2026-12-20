import secrets

from django.conf import settings
from django.db import models


def new_client_id():
    return secrets.token_urlsafe(24)


class OAuthClient(models.Model):
    """An MCP client that registered itself (OAuth dynamic client registration, RFC 7591).

    Public clients only: no secret, PKCE protects the code. Registering gives no access by itself: a user must sign
    in and approve the client, and the code only goes to one of the redirect URIs given here.
    """

    client_id = models.CharField(max_length=64, unique=True, default=new_client_id, editable=False)
    name = models.CharField(max_length=200)
    redirect_uris = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class AuthorizationCode(models.Model):
    """A code from an approved sign-in, exchanged once for a token. Stored as a SHA-256 hash."""

    code_hash = models.CharField(max_length=64, unique=True)
    client = models.ForeignKey(OAuthClient, on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    redirect_uri = models.TextField()
    code_challenge = models.CharField(max_length=128)
    resource = models.TextField(blank=True)
    expires_at = models.DateTimeField()
