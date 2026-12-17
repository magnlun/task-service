from datetime import datetime
from zoneinfo import ZoneInfo

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TransactionTestCase
from knox.models import AuthToken

from config.asgi import application
from . import services
from .models import Task, TaskSeries

TZ = ZoneInfo("Europe/Stockholm")
MARCH = ("2027-03-01T00:00:00+01:00", "2027-03-31T23:59:00+02:00")


class RecurrenceTests(TransactionTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("anna")
        self.series = TaskSeries.objects.create(
            title="Weekly", rrule="FREQ=WEEKLY", default_assignee=self.user,
            starts_at=datetime(2027, 3, 1, 9, tzinfo=TZ),
        )

    def test_list_stores_nothing_and_survives_dst(self):
        tasks = services.list_tasks(self.user, *MARCH)
        self.assertEqual(len(tasks), 5)
        self.assertEqual(Task.objects.count(), 0)
        hours = {datetime.fromisoformat(t["due_date"]).astimezone(TZ).hour for t in tasks}
        self.assertEqual(hours, {9})

    def test_reassigned_and_cancelled_slots(self):
        other = get_user_model().objects.create_user("bo")
        slots = services.list_tasks(self.user, *MARCH)
        first = services.materialize(self.series, services.parse_time(slots[0]["occurrence_at"]))
        self.assertEqual(str(first.pk), slots[0]["id"])
        first.assignee = other
        first.save()
        second = services.materialize(self.series, services.parse_time(slots[1]["occurrence_at"]))
        second.is_cancelled = True
        second.save()
        self.assertEqual(len(services.list_tasks(self.user, *MARCH)), 3)
        self.assertEqual(len(services.list_tasks(other, *MARCH)), 1)

    def test_invalid_rule(self):
        self.series.rrule = "FREQ=SECONDLY"
        with self.assertRaises(ValidationError):
            self.series.full_clean()

    async def test_subscribe_before_row_exists(self):
        _, token = await sync_to_async(AuthToken.objects.create)(self.user)
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()

        async def send(type_, payload):
            await ws.send_json_to({"type": type_, "id": "1", "payload": payload})

        await send("auth", {"token": token})
        await ws.receive_json_from()
        slot = {"seriesId": str(self.series.pk), "occurrenceAt": "2027-03-08T09:00:00+01:00"}
        await send("task.subscribe", slot)
        self.assertEqual((await ws.receive_json_from())["type"], "task.subscribe.ok")
        self.assertEqual(await Task.objects.acount(), 0)

        await send("task.set_status", {**slot, "status": "done"})
        replies = {(await ws.receive_json_from())["type"] for _ in range(2)}
        self.assertEqual(replies, {"task.updated", "task.set_status.ok"})
        self.assertEqual(await Task.objects.acount(), 1)

        await send("task.subscribe", {**slot, "occurrenceAt": "2027-03-09T09:00:00+01:00"})
        self.assertEqual((await ws.receive_json_from())["payload"]["code"], "not_found")
        await send("task.unsubscribe", slot)
        self.assertEqual((await ws.receive_json_from())["type"], "task.unsubscribe.ok")
        await ws.disconnect()
