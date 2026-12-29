from asgiref.sync import sync_to_async
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TransactionTestCase
from django.utils import timezone
from knox.models import AuthToken

from config.asgi import application
from tasks.models import Task, TaskGroup, TaskSeries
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


class DeleteAccountTests(TransactionTestCase):
    PASSWORD = "x-long-password-1"

    def setUp(self):
        cache.clear()  # the throttle counts per user id, across tests
        self.user = User.objects.create_user("anna", email="anna@example.com", password=self.PASSWORD)
        self.token = AuthToken.objects.create(self.user)[1]

    def delete(self, data):
        return self.client.delete("/api/account/", data, content_type="application/json",
                                  headers={"authorization": f"Token {self.token}"})

    def test_needs_the_password(self):
        for data in ({}, {"password": "wrong"}, {"username": "anna"}):
            self.assertEqual(self.delete(data).status_code, 400)
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())
        self.assertEqual(self.client.delete("/api/account/").status_code, 401)

    def test_guessing_is_limited(self):
        codes = [self.delete({"password": "wrong"}).status_code for _ in range(6)]
        self.assertEqual(codes, [400] * 5 + [429])

    def test_without_a_password_the_username_is_asked_for(self):
        self.user.set_unusable_password()
        self.user.save()
        self.assertEqual(self.delete({"username": "bo"}).status_code, 400)
        self.assertEqual(self.delete({"username": "anna"}).status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())

    def test_own_groups_are_deleted_and_shared_ones_left(self):
        bo = User.objects.create_user("bo", email="bo@example.com")
        own, shared = TaskGroup.objects.create(name="own"), TaskGroup.objects.create(name="shared")
        own.members.add(self.user)
        shared.members.add(self.user, bo)
        series = TaskSeries.objects.create(title="s", group=own, rrule="FREQ=DAILY", starts_at=timezone.now())
        Task.objects.create(title="occurrence", series=series, occurrence_at=series.starts_at)
        Task.objects.create(title="own", group=own, assignee=self.user)
        kept = Task.objects.create(title="shared", group=shared, assignee=self.user)
        kept_series = TaskSeries.objects.create(
            title="t", group=shared, rrule="FREQ=DAILY", starts_at=timezone.now(), default_assignee=self.user)

        self.assertEqual(self.delete({"password": self.PASSWORD}).status_code, 204)

        self.assertEqual(list(User.objects.all()), [bo])
        self.assertEqual(list(TaskGroup.objects.all()), [shared])
        self.assertEqual(list(shared.members.all()), [bo])
        self.assertEqual(list(Task.objects.all()), [kept])
        self.assertEqual(list(TaskSeries.objects.all()), [kept_series])
        kept.refresh_from_db()
        kept_series.refresh_from_db()
        self.assertIsNone(kept.assignee)
        self.assertIsNone(kept_series.default_assignee)
        self.assertEqual(AuthToken.objects.count(), 0)

    async def test_open_apps_are_logged_out(self):
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": self.token}})
        self.assertEqual((await ws.receive_json_from())["type"], "auth.ok")
        res = await sync_to_async(self.delete)({"password": self.PASSWORD})
        self.assertEqual(res.status_code, 204)
        self.assertEqual((await ws.receive_output())["code"], 4403)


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
