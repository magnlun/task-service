"""Web Push: notifications to installed apps (PWA), which arrive also when the app is closed.

The browser gives the app an address at its push service (Apple, Google, ...). The client saves it here with
POST /api/push/, and we send encrypted messages to it, signed with our VAPID key. Off without VAPID_PRIVATE_KEY.
"""
import base64
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.conf import settings
from django.db import connection
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush

from .models import PushSubscription

logger = logging.getLogger(__name__)

TIMEOUT = 10  # seconds
TTL = 24 * 60 * 60  # how long the push service keeps a message for a phone that is off, in seconds
MAX_TEXT = 200  # a message can be at most 4 kB

# The push services of the browsers. The address comes from the client, and the server must not be made to call others.
PUSH_HOSTS = ("push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com")

# The same texts as ACTIONS in client/src/notify.ts: without a name (not made through the app) and with one
ACTIONS = {
    "task.created": ("Ny uppgift", "{} skapade en uppgift"),
    "task.updated": ("Uppgift ändrad", "{} ändrade en uppgift"),
    "task.deleted": ("Uppgift borttagen", "{} tog bort en uppgift"),
    "series.created": ("Ny återkommande uppgift", "{} skapade en återkommande uppgift"),
    "series.updated": ("Återkommande uppgift ändrad", "{} ändrade en återkommande uppgift"),
    "series.deleted": ("Återkommande uppgift borttagen", "{} tog bort en återkommande uppgift"),
    "group.updated": ("Gruppen bytte namn", "{} bytte namn på gruppen"),
    # Not group.deleted: only its last member can delete a group, so there is nobody else to tell
}

# Calling the push services takes time, so it is done outside the request
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="webpush")


@lru_cache
def _public_key(private_key):
    point = Vapid02.from_string(private_key).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode()


def public_key():
    """The key the browser needs to subscribe, or None if web push is off."""
    return _public_key(settings.VAPID_PRIVATE_KEY) if settings.VAPID_PRIVATE_KEY else None


def is_push_service(url):
    try:
        parts = urlsplit(url)
        host, port = parts.hostname or "", parts.port
    except ValueError:
        return False
    return (
        parts.scheme == "https" and port in (None, 443) and "@" not in parts.netloc
        and any(host == known or host.endswith(f".{known}") for known in PUSH_HOSTS)
    )


def push_group_event(group_id, event, data, actor):
    """Notify the members who have the bell on for the group, except whoever made the change."""
    if event not in ACTIONS:
        return
    plain, by = ACTIONS[event]
    subscriptions = PushSubscription.objects.filter(
        user__group_notifications__group_id=group_id, user__task_groups=group_id
    )
    if actor:
        subscriptions = subscriptions.exclude(user__username=actor)
    _send(subscriptions, by.format(actor) if actor else plain, data.get("title") or data.get("name") or "",
          f"/groups/{group_id}")


def push_invitation(user, group, invited_by):
    _send(PushSubscription.objects.filter(user=user), f"{invited_by} bjöd in dig", group.name, f"/groups/{group.pk}")


def _send(subscriptions, title, body, url):
    """Never raises: the change that the notification is about has already been saved."""
    if not settings.VAPID_PRIVATE_KEY:
        return
    try:
        message = json.dumps({"title": title[:MAX_TEXT], "body": body[:MAX_TEXT], "url": url})
        for subscription in subscriptions.filter(user__is_active=True).distinct():
            _pool.submit(_deliver, subscription, message)
    except Exception:
        logger.exception("Could not send push notifications")


def _deliver(subscription, message):
    try:
        webpush(
            {"endpoint": subscription.endpoint, "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth}},
            message,
            vapid_private_key=settings.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": settings.VAPID_SUBJECT},  # a new dict each time: webpush adds to it
            ttl=TTL,
            timeout=TIMEOUT,
        )
    except WebPushException as error:
        status = error.response.status_code if error.response is not None else None
        if status in (404, 410):  # the app was removed, or notifications were turned off in the phone
            _forget(subscription)
        else:
            logger.warning("The push service answered %s: %s", status, error)
    except Exception:
        logger.exception("Could not send a push notification")


def _forget(subscription):
    try:
        PushSubscription.objects.filter(pk=subscription.pk).delete()
    except Exception:
        logger.exception("Could not delete a push subscription")
    finally:
        connection.close()  # this thread is not a request, so Django does not close it
