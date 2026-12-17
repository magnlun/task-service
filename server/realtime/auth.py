from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.utils import timezone
from knox.auth import TokenAuthentication
from knox.settings import knox_settings

from .models import session_ttl
from .protocol import user_group


def expiry_for(auth_token, ttl):
    """ttl from now, but never beyond AUTO_REFRESH_MAX_TTL (if set) from when the token was made."""
    expiry = timezone.now() + ttl
    if knox_settings.AUTO_REFRESH_MAX_TTL is not None:
        expiry = min(expiry, auth_token.created + knox_settings.AUTO_REFRESH_MAX_TTL)
    return expiry


def push_expiry(auth_token):
    """Tell the user's open sockets that this token now expires at a different time."""
    async_to_sync(get_channel_layer().group_send)(
        user_group(auth_token.user_id),
        {"type": "session.renewed", "digest": auth_token.digest, "expires_at": auth_token.expiry.isoformat()},
    )


class PushingTokenAuthentication(TokenAuthentication):
    """Knox's TokenAuthentication, with the session length the user has chosen,
    and which tells the user's open sockets when the token is extended."""

    def renew_token(self, auth_token):
        current = auth_token.expiry
        auth_token.expiry = expiry_for(auth_token, session_ttl(auth_token.user))
        # Like Knox: save at most every MIN_REFRESH_INTERVAL, and only if it becomes later
        if (auth_token.expiry - current).total_seconds() > knox_settings.MIN_REFRESH_INTERVAL:
            auth_token.save(update_fields=("expiry",))
            push_expiry(auth_token)