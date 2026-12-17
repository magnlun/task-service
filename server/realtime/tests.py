from asgiref.sync import sync_to_async
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from knox.models import AuthToken

from config.asgi import application
from .protocol import user_group

User = get_user_model()


class SocketTests(TransactionTestCase):
    async def test_session_flow(self):
        user = await sync_to_async(get_user_model().objects.create_user)("anna", password="x-long-password-1")
        res = await sync_to_async(self.client.post)(
            "/api/login/", {"username": "anna", "password": "x-long-password-1"})
        self.assertEqual(res.status_code, 200)
        token = res.json()["token"]

        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
        ok = await ws.receive_json_from()
        self.assertEqual(ok["type"], "auth.ok")
        self.assertGreater(ok["payload"]["expiresIn"], 0)
        self.assertIs(ok["payload"]["isAdmin"], False)  # a normal user

        await get_channel_layer().group_send(
            user_group(user.pk), {"type": "server.push", "msg_type": "notice", "payload": {}})
        self.assertEqual((await ws.receive_json_from())["type"], "notice")

        await sync_to_async(AuthToken.objects.all().delete)()
        self.assertEqual((await ws.receive_output())["code"], 4403)

    async def test_bad_token(self):
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": "nope"}})
        self.assertEqual((await ws.receive_output())["code"], 4401)


class AdminFlagTests(TransactionTestCase):
    async def test_auth_ok_says_whether_the_user_is_staff(self):
        for name, staff in (("boss", True), ("anna", False)):
            user = await sync_to_async(User.objects.create_user)(name, password="x-long-password-1", is_staff=staff)
            _, token = await sync_to_async(AuthToken.objects.create)(user)
            ws = WebsocketCommunicator(application, "/ws/")
            await ws.connect()
            await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
            self.assertIs((await ws.receive_json_from())["payload"]["isAdmin"], staff)
            await ws.disconnect()


class AccountTests(TransactionTestCase):
    def setUp(self):
        self.user = User.objects.create_user("anna", email="anna@example.com", password="x-long-password-1")
        self.headers = {"authorization": f"Token {AuthToken.objects.create(self.user)[1]}"}

    def patch(self, data):
        return self.client.patch("/api/account/", data, content_type="application/json", headers=self.headers)

    def test_profile_changes_are_saved(self):
        res = self.patch({"username": "anna2", "email": "new@example.com"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["username"], "anna2")
        self.user.refresh_from_db()
        # The new address waits for its link to be opened (realtime/test_confirmation.py)
        self.assertEqual((self.user.username, self.user.email, self.user.pending_email),
                         ("anna2", "anna@example.com", "new@example.com"))

    def test_rejected_changes_are_not_saved(self):
        User.objects.create_user("bo", email="bo@example.com")
        self.assertEqual(self.patch({"email": "BO@example.com"}).status_code, 400)
        self.assertEqual(self.patch({"email": ""}).status_code, 400)  # has a password, so needs an email
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "anna@example.com")


class LoginTests(TransactionTestCase):
    def test_login_makes_a_token_but_no_django_session(self):
        user = User.objects.create_user("anna", password="x-long-password-1")
        res = self.client.post("/api/login/", {"username": "anna", "password": "x-long-password-1"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(AuthToken.objects.filter(user=user).count(), 1)
        self.assertNotIn("sessionid", res.cookies)
        from django.contrib.sessions.models import Session
        self.assertEqual(Session.objects.count(), 0)
        user.refresh_from_db()
        self.assertIsNotNone(user.last_login)  # still set: it is what ends a password reset link

    def test_wrong_password(self):
        User.objects.create_user("anna", password="x-long-password-1")
        res = self.client.post("/api/login/", {"username": "anna", "password": "wrong"})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(AuthToken.objects.count(), 0)
