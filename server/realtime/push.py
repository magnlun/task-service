"""Server-initiated messages, callable from views and tasks (shell needs Redis)."""
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from .protocol import user_group


def send_to_user(user_id, type_, payload=None):
    async_to_sync(get_channel_layer().group_send)(
        user_group(user_id), {"type": "server.push", "msg_type": type_, "payload": payload or {}}
    )
