from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from knox.models import AuthToken
from rest_framework.test import APIClient

from config.asgi import application
from .models import Task, TaskGroup


class ActorTests(TransactionTestCase):
    """Events say who caused them, so a client can skip notifying the person who made the change."""

    async def test_events_carry_the_username_of_whoever_made_the_change(self):
        anna = await sync_to_async(get_user_model().objects.create_user)("anna")
        bo = await sync_to_async(get_user_model().objects.create_user)("bo")
        group = await TaskGroup.objects.acreate(name="Home")
        await group.members.aadd(anna, bo)
        _, token = await sync_to_async(AuthToken.objects.create)(anna)

        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
        await ws.receive_json_from()
        await ws.send_json_to({"type": "group.subscribe", "id": "2", "payload": {"groupId": str(group.pk)}})
        await ws.receive_json_from()

        def as_user(user):
            client = APIClient()
            client.force_authenticate(user)
            return client

        # Through the API: bo creates a task, then anna changes it
        res = await sync_to_async(as_user(bo).post)(
            f"/api/groups/{group.pk}/tasks/", {"title": "a"}, format="json"
        )
        self.assertEqual(res.status_code, 201)
        event = await ws.receive_json_from()
        self.assertEqual((event["type"], event["payload"]["actor"]), ("group.task.created", "bo"))
        task_id = res.json()["task"]["id"]

        await sync_to_async(as_user(anna).patch)(
            f"/api/groups/{group.pk}/tasks/{task_id}/", {"status": "done"}, format="json"
        )
        event = await ws.receive_json_from()
        self.assertEqual((event["type"], event["payload"]["actor"]), ("group.task.updated", "anna"))

        # Not through a request (the admin, a script): nobody is named
        task = await Task.objects.aget(pk=task_id)
        task.title = "b"
        await task.asave()
        event = await ws.receive_json_from()
        self.assertIsNone(event["payload"]["actor"])

        # The actor does not leak into the next change
        await sync_to_async(as_user(bo).patch)(
            f"/api/groups/{group.pk}/tasks/{task_id}/", {"status": "todo"}, format="json"
        )
        self.assertEqual((await ws.receive_json_from())["payload"]["actor"], "bo")
        await ws.disconnect()
