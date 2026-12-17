from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from knox.models import AuthToken

from config.asgi import application
from .models import Task


class SubscriptionTests(TransactionTestCase):
    async def test_subscribe_and_update(self):
        user = await sync_to_async(get_user_model().objects.create_user)("anna")
        _, token = await sync_to_async(AuthToken.objects.create)(user)
        task = await Task.objects.acreate(title="Test", assignee=user)
        other = await Task.objects.acreate(title="Not mine")

        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()

        async def request(type_, payload):
            await ws.send_json_to({"type": type_, "id": "1", "payload": payload})
            return await ws.receive_json_from()

        await request("auth", {"token": token})
        res = await request("task.subscribe", {"taskId": str(other.pk)})
        self.assertEqual(res["payload"]["code"], "not_found")
        res = await request("task.subscribe", {"taskId": str(task.pk)})
        self.assertEqual(res["type"], "task.subscribe.ok")

        task.status = Task.Status.DONE
        await task.asave()
        res = await ws.receive_json_from()
        self.assertEqual((res["type"], res["payload"]["status"]), ("task.updated", "done"))
        await ws.disconnect()
