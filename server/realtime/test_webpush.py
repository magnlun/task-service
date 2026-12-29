import base64
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

import http_ece
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from knox.models import AuthToken
from pywebpush import WebPushException
from rest_framework.test import APIClient

from tasks.models import Task, TaskGroup

from . import webpush
from .models import GroupNotification, PushSubscription

ENDPOINT = "https://web.push.apple.com/abc"


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


KEY = b64((12345).to_bytes(32, "big"))
DEVICE_KEY = ec.generate_private_key(ec.SECP256R1())
DEVICE_AUTH = b"0123456789abcdef"
KEYS = {
    "p256dh": b64(DEVICE_KEY.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)),
    "auth": b64(DEVICE_AUTH),
}


@override_settings(VAPID_PRIVATE_KEY=KEY, VAPID_SUBJECT="https://tasks.example.com")
class WebPushTests(TransactionTestCase):
    def setUp(self):
        self.anna = get_user_model().objects.create_user("anna", "anna@example.com", "pw-anna-123")
        self.bo = get_user_model().objects.create_user("bo")
        self.group = TaskGroup.objects.create(name="Home")
        self.group.members.add(self.anna, self.bo)
        GroupNotification.objects.create(user=self.anna, group=self.group)
        # Send at once instead of in another thread
        pool = patch.object(webpush, "_pool", SimpleNamespace(submit=lambda fn, *args: fn(*args)))
        send = patch.object(webpush, "webpush")
        close = patch.object(webpush, "connection")
        pool.start(), close.start()
        self.sent = send.start()
        self.addCleanup(patch.stopall)

    def client_for(self, user):
        token, secret = AuthToken.objects.create(user)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {secret}")
        return client, token

    def subscribe(self, client, endpoint=ENDPOINT):
        return client.post("/api/push/", {"endpoint": endpoint, "keys": KEYS}, format="json")

    def add_task(self, client):
        res = client.post(f"/api/groups/{self.group.pk}/tasks/", {"title": "Köp mjölk"}, format="json")
        self.assertEqual(res.status_code, 201)

    def test_a_change_by_someone_else_is_sent(self):
        self.assertEqual(self.subscribe(self.client_for(self.anna)[0]).status_code, 204)
        self.add_task(self.client_for(self.bo)[0])
        self.sent.assert_called_once()
        subscription, message = self.sent.call_args.args
        self.assertEqual(subscription, {"endpoint": ENDPOINT, "keys": KEYS})
        self.assertJSONEqual(message, {
            "title": "bo skapade en uppgift", "body": "Köp mjölk", "url": f"/groups/{self.group.pk}",
        })

    def test_not_sent_for_own_changes_or_with_the_bell_off(self):
        anna, _ = self.client_for(self.anna)
        self.subscribe(anna)
        self.add_task(anna)
        GroupNotification.objects.all().delete()
        self.add_task(self.client_for(self.bo)[0])
        self.sent.assert_not_called()

    def test_an_invitation_is_sent_whatever_the_bell_says(self):
        carl = get_user_model().objects.create_user("carl")
        self.subscribe(self.client_for(carl)[0])
        self.client_for(self.anna)[0].post(f"/api/groups/{self.group.pk}/members/", {"username": "carl"}, format="json")
        self.assertEqual(json.loads(self.sent.call_args.args[1])["title"], "anna bjöd in dig")

    def test_a_device_that_is_gone_is_forgotten_and_other_errors_are_not(self):
        self.subscribe(self.client_for(self.anna)[0])
        for status, left in ((500, 1), (410, 0)):
            self.sent.side_effect = WebPushException("no", response=SimpleNamespace(status_code=status, text=""))
            with self.assertLogs("realtime.webpush") if left else self.assertNoLogs("realtime.webpush"):
                Task.objects.create(title="a", group=self.group)
            self.assertEqual(PushSubscription.objects.count(), left)

    def test_logging_out_ends_them_but_an_expired_session_does_not(self):
        client, token = self.client_for(self.anna)
        self.subscribe(client)
        AuthToken.objects.filter(pk=token.pk).update(expiry=timezone.now() - timedelta(hours=1))
        self.assertEqual(client.get("/api/push/").status_code, 401)  # Knox deletes the token here
        self.assertFalse(AuthToken.objects.filter(pk=token.pk).exists())
        self.assertEqual(PushSubscription.objects.count(), 1)

        client, _ = self.client_for(self.anna)
        self.subscribe(client)
        client.post("/api/logout/")
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_a_new_password_ends_them_on_other_devices(self):
        client, _ = self.client_for(self.anna)
        self.subscribe(client)
        PushSubscription.objects.create(user=self.anna, endpoint="https://web.push.apple.com/lost", session_digest="gone")
        res = client.post("/api/account/password/", {
            "currentPassword": "pw-anna-123", "newPassword": "another-pw-456",
        }, format="json")
        self.assertEqual(res.status_code, 204)
        self.assertEqual([s.endpoint for s in PushSubscription.objects.all()], [ENDPOINT])

    def test_a_device_belongs_to_whoever_used_it_last(self):
        self.subscribe(self.client_for(self.anna)[0])
        self.subscribe(self.client_for(self.bo)[0])
        self.assertEqual(PushSubscription.objects.get().user, self.bo)

    def test_turning_off(self):
        client, _ = self.client_for(self.anna)
        self.subscribe(client)
        self.assertEqual(client.delete("/api/push/", {"endpoint": ENDPOINT}, format="json").status_code, 204)
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_a_test_notification_says_what_went_wrong(self):
        client, _ = self.client_for(self.anna)
        self.subscribe(client)
        send = lambda c=client: c.post("/api/push/test/", {"endpoint": ENDPOINT}, format="json")
        self.assertEqual(send().status_code, 204)
        self.assertEqual(send(self.client_for(self.bo)[0]).status_code, 400)  # not bo's device
        self.sent.assert_called_once()
        self.sent.side_effect = WebPushException("no", response=SimpleNamespace(status_code=403, text="BadJwtToken"))
        with self.assertLogs("realtime.webpush"):
            self.assertIn("403: BadJwtToken", send().json()["detail"][0])

    def test_the_contact_address_is_one_that_apple_accepts(self):
        for site, sender, expected in (
            ("https://tasks.example.com:8443", "", "https://tasks.example.com"),
            ("http://localhost", "Uppgifter <no@example.com>", "mailto:no@example.com"),
            ("https://192.168.1.50", "no@example.com", "mailto:no@example.com"),
        ):
            with override_settings(VAPID_SUBJECT="", SITE_URL=site, DEFAULT_FROM_EMAIL=sender):
                self.assertEqual(webpush.subject(), expected)
        with override_settings(VAPID_SUBJECT="", SITE_URL="http://localhost", DEFAULT_FROM_EMAIL="a <noreply@localhost>"):
            with self.assertRaises(webpush.PushError):
                webpush.subject()

    def test_only_push_services_are_called(self):
        client, _ = self.client_for(self.anna)
        for url in ("https://nas.local/", "http://web.push.apple.com/a", "https://evilpush.apple.com.example.com/",
                    "https://notpush.apple.com/", "https://web.push.apple.com:8000/", "https://web.push.apple.com@nas.local/"):
            self.assertEqual(self.subscribe(client, url).status_code, 400, url)

    def test_the_key(self):
        client, _ = self.client_for(self.anna)
        self.assertEqual(len(client.get("/api/push/").json()["publicKey"]), 87)
        with override_settings(VAPID_PRIVATE_KEY=""):
            self.assertIsNone(client.get("/api/push/").json()["publicKey"])
        self.assertEqual(APIClient().get("/api/push/").status_code, 401)


@override_settings(VAPID_PRIVATE_KEY=KEY, VAPID_SUBJECT="https://tasks.example.com")
class DeliveryTests(TransactionTestCase):
    def test_the_device_can_read_what_is_sent(self):
        """All the way through pywebpush, except the network."""
        subscription = PushSubscription(endpoint=ENDPOINT, **KEYS)
        with patch("pywebpush.requests.post", return_value=SimpleNamespace(status_code=201, text="", headers={})) as post:
            webpush._deliver(subscription, '{"title": "Hej"}')
        self.assertEqual(post.call_args.args[0], ENDPOINT)
        headers = {k.lower(): v for k, v in post.call_args.kwargs["headers"].items()}
        self.assertTrue(headers["authorization"].startswith("vapid t="))
        self.assertIn(webpush.public_key(), headers["authorization"])
        self.assertEqual(headers["ttl"], str(webpush.TTL))
        plain = http_ece.decrypt(post.call_args.kwargs["data"], private_key=DEVICE_KEY, auth_secret=DEVICE_AUTH)
        self.assertEqual(plain, b'{"title": "Hej"}')
