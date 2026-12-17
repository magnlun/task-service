from asgiref.sync import sync_to_async
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from knox.models import AuthToken

from config.asgi import application
from .protocol import user_group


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
