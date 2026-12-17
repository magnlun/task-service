import asyncio
import json
import uuid
from datetime import datetime

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.utils import timezone
from knox.auth import TokenAuthentication
from knox.models import get_token_model
from knox.settings import knox_settings
from rest_framework.exceptions import AuthenticationFailed

from tasks import services
from tasks.events import group_channel, task_group

from .auth import PushingTokenAuthentication
from .casing import from_wire, to_wire
from .models import notify_group_ids, set_notify
from .protocol import envelope, user_group

AUTH_TIMEOUT = 10  # seconds
CLOSE_BAD_REQUEST = 4400
CLOSE_UNAUTHORIZED = 4401
CLOSE_EXPIRED = 4402
CLOSE_REVOKED = 4403

@database_sync_to_async
def authenticate(token):
    try:
        return PushingTokenAuthentication().authenticate_credentials(token.encode())
    except (AuthenticationFailed, UnicodeError):
        return None


can_view = database_sync_to_async(services.can_view)
can_view_occurrence = database_sync_to_async(services.can_view_occurrence)
list_tasks = database_sync_to_async(services.list_tasks)
set_status = database_sync_to_async(services.set_status)
is_member = database_sync_to_async(services.is_member)
get_notify_ids = database_sync_to_async(notify_group_ids)
save_notify = database_sync_to_async(set_notify)

class AppConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = None
        self.group = None
        self.expiry_task = None
        self.subscriptions = set()
        self.group_subscriptions = set()
        await self.accept()
        self.auth_task = asyncio.create_task(self.close_after(AUTH_TIMEOUT, CLOSE_UNAUTHORIZED))

    async def disconnect(self, code):
        for task in (self.auth_task, self.expiry_task):
            if task:
                task.cancel()
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)

        for task_id in self.subscriptions:
            await self.channel_layer.group_discard(task_group(task_id), self.channel_name)

        for group_id in self.group_subscriptions:
            await self.channel_layer.group_discard(group_channel(group_id), self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            msg = json.loads(text_data)
            type_, msg_id = msg["type"], msg["id"]
            payload = from_wire(msg.get("payload") or {})
            if not isinstance(type_, str) or not isinstance(payload, dict):
                raise ValueError
        except (TypeError, ValueError, KeyError):
            await self.close(code=CLOSE_BAD_REQUEST)
            return

        if self.user is None:
            await self.handle_auth(type_, msg_id, payload)
        elif timezone.now() >= self.expires_at:
            await self.close(code=CLOSE_EXPIRED)
        elif type_ == "ping":
            expiry = await refresh_session(self.digest)
            if expiry is None:
                await self.close(code=CLOSE_EXPIRED)
                return
            self.set_expiry(expiry)
            await self.send_msg("pong", self.session_info(), msg_id)
        elif type_ == "echo":  # example: replace with your own handlers
            await self.send_msg("echo", payload, msg_id)
        elif type_ in ("task.subscribe", "task.unsubscribe"):
            await self.handle_subscription(type_, msg_id, payload)
        elif type_ in ("group.subscribe", "group.unsubscribe"):
            await self.handle_group_subscription(type_, msg_id, payload.get("group_id"))
        elif type_ == "notify.set":
            await self.handle_notify_set(msg_id, payload)
        elif type_ in ("task.list", "task.set_status"):
            await self.handle_task_request(type_, msg_id, payload)
        else:
            await self.send_msg("error", {"code": "unknown_type"}, msg_id)

    async def handle_auth(self, type_, msg_id, payload):
        token = payload.get("token")
        result = await authenticate(token) if type_ == "auth" and isinstance(token, str) else None
        if result is None:
            await self.close(code=CLOSE_UNAUTHORIZED)
            return
        self.auth_task.cancel()
        self.user, auth_token = result
        self.digest = auth_token.digest
        self.expires_at = auth_token.expiry
        self.group = user_group(self.user.pk)
        await self.channel_layer.group_add(self.group, self.channel_name)
        self.expiry_task = asyncio.create_task(
            self.close_after(self.seconds_left(), CLOSE_EXPIRED)
        )
        info = {**self.session_info(), "is_admin": self.user.is_staff,
                "notify_group_ids": await get_notify_ids(self.user)}
        await self.send_msg("auth.ok", info, msg_id)

    async def handle_subscription(self, type_, msg_id, payload):
        """Accepts {"task_id"} or {"series_id", "occurrence_at"}."""
        try:
            if "series_id" in payload:
                series, at = await database_sync_to_async(services.find_slot)(
                    payload["series_id"], payload.get("occurrence_at")
                )
                task_id = str(services.occurrence_id(series.pk, at))
                check = can_view_occurrence(self.user, series, at)
            else:
                task_id = str(uuid.UUID(payload.get("task_id")))
                check = can_view(self.user, task_id)
        except (TypeError, ValueError, AttributeError, OverflowError):
            await self.send_msg("error", {"code": "bad_request"}, msg_id)
            return
        except services.NotFound:
            check, task_id = None, None

        if type_ == "task.subscribe":
            if check is None or not await check:
                await self.send_msg("error", {"code": "not_found"}, msg_id)
                return
            await self.channel_layer.group_add(task_group(task_id), self.channel_name)
            self.subscriptions.add(task_id)
        else:
            if check is not None:
                check.close()  # permission is not needed to unsubscribe
            if task_id:
                await self.channel_layer.group_discard(task_group(task_id), self.channel_name)
                self.subscriptions.discard(task_id)
        await self.send_msg(f"{type_}.ok", {"task_id": task_id}, msg_id)

    async def handle_group_subscription(self, type_, msg_id, group_id):
        try:
            group_id = str(uuid.UUID(group_id))
        except (TypeError, ValueError, AttributeError):
            await self.send_msg("error", {"code": "bad_request"}, msg_id)
            return
        if type_ == "group.subscribe":
            if not await is_member(self.user, group_id):
                await self.send_msg("error", {"code": "not_found"}, msg_id)
                return
            await self.channel_layer.group_add(group_channel(group_id), self.channel_name)
            self.group_subscriptions.add(group_id)
        else:
            await self.channel_layer.group_discard(group_channel(group_id), self.channel_name)
            self.group_subscriptions.discard(group_id)
        await self.send_msg(f"{type_}.ok", {"group_id": group_id}, msg_id)

    async def handle_task_request(self, type_, msg_id, payload):
        try:
            if type_ == "task.list":
                tasks = await list_tasks(
                    self.user, payload.get("start"), payload.get("end"), payload.get("group_id")
                )
                result = {"tasks": tasks}
            else:
                result = await set_status(self.user, payload)
        except services.NotFound:
            await self.send_msg("error", {"code": "not_found"}, msg_id)
        except (TypeError, ValueError, AttributeError, OverflowError):
            await self.send_msg("error", {"code": "bad_request"}, msg_id)
        else:
            await self.send_msg(f"{type_}.ok", result, msg_id)

    def seconds_left(self):
        return max(0, (self.expires_at - timezone.now()).total_seconds())

    def session_info(self):
        # expires_in lets the client count down even if its clock is wrong
        return {"session_expires_at": self.expires_at.isoformat(),
                "expires_in": int(self.seconds_left())}

    async def close_after(self, seconds, code):
        await asyncio.sleep(seconds)
        await self.close(code=code)

    async def send_msg(self, type_, payload=None, reply_to=None):
        await self.send(text_data=json.dumps(to_wire(envelope(type_, payload, reply_to))))

    async def handle_notify_set(self, msg_id, payload):
        """{"group_id", "on"}. Saved, and every socket of the user (this one too) is told with notify.changed."""
        try:
            group_id, on = str(uuid.UUID(payload.get("group_id"))), payload.get("on")
        except (TypeError, ValueError, AttributeError):
            group_id, on = None, None
        if group_id is None or not isinstance(on, bool):
            await self.send_msg("error", {"code": "bad_request"}, msg_id)
            return
        if not await is_member(self.user, group_id):
            await self.send_msg("error", {"code": "not_found"}, msg_id)
            return
        await save_notify(self.user, group_id, on)
        await self.channel_layer.group_send(self.group, {
            "type": "server.push", "msg_type": "notify.changed", "payload": {"group_id": group_id, "on": on},
        })

    # --- channel layer events ---
    async def server_push(self, event):
        if timezone.now() < self.expires_at:
            await self.send_msg(event["msg_type"], event["payload"])

    async def task_updated(self, event):
        # re-check: the task may have been reassigned since subscribing
        task_id = event["task"]["id"]
        if timezone.now() < self.expires_at and await can_view(self.user, task_id):
            await self.send_msg("task.updated", event["task"])

    async def group_event(self, event):
        if timezone.now() >= self.expires_at:
            return
        # Membership may have been removed. A deleted group has no members left.
        if event["event"] != "group.deleted" and not await is_member(self.user, event["group_id"]):
            return
        await self.send_msg(
            f"group.{event['event']}" if not event["event"].startswith("group.") else event["event"],
            {"group_id": event["group_id"], "data": event["data"], "actor": event.get("actor")},
        )

    async def session_revoked(self, event):
        if event["digest"] == self.digest:
            await self.close(code=CLOSE_REVOKED)

    async def session_renewed(self, event):
        """A REST request, or a message on another socket, extended this session."""
        if event["digest"] == self.digest and self.set_expiry(datetime.fromisoformat(event["expires_at"])):
            await self.send_msg("session.renewed", self.session_info())

    def set_expiry(self, expiry):
        """Returns True if it changed. The socket closes when the session ends, so that timer moves too."""
        if expiry == self.expires_at:
            return False
        self.expires_at = expiry
        self.expiry_task.cancel()
        self.expiry_task = asyncio.create_task(self.close_after(self.seconds_left(), CLOSE_EXPIRED))
        return True

@database_sync_to_async
def refresh_session(digest):
    """The token's current expiry, or None if it is gone or has expired.
    Re-reads it (a REST request may have extended it) and extends it like a REST request would."""
    token = get_token_model().objects.filter(digest=digest).select_related("user").first()
    if token is None or (token.expiry and token.expiry < timezone.now()):
        return None
    stored = token.expiry
    if knox_settings.AUTO_REFRESH and stored:
        PushingTokenAuthentication().renew_token(token)  # sets the new expiry in memory, saves it at most every MIN_REFRESH_INTERVAL
        if (token.expiry - stored).total_seconds() > knox_settings.MIN_REFRESH_INTERVAL:
            return token.expiry  # it was saved
    return stored