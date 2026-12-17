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


class SeriesMoveAcrossDstTests(TransactionTestCase):
    """Moving a whole series counts on the local clock, like the rule does."""

    def setUp(self):
        from .models import TaskGroup
        self.user = get_user_model().objects.create_user("anna")
        self.group = TaskGroup.objects.create(name="Home")
        self.group.members.add(self.user)
        self.series = TaskSeries.objects.create(
            title="Weekly", rrule="FREQ=WEEKLY", group=self.group, starts_at=datetime(2027, 3, 18, 9, tzinfo=TZ),
        )

    def test_stored_occurrence_on_the_other_side_still_matches_the_rule(self):
        november = datetime(2027, 11, 4, 9, tzinfo=TZ)  # winter time, like the start
        services.materialize(self.series, november, status=Task.Status.DONE)
        first = datetime(2027, 3, 18, 9, tzinfo=TZ)
        moved = datetime(2027, 4, 1, 9, tzinfo=TZ)  # two weeks on, but in summer time
        services.update_occurrence(
            self.group, services.occurrence_id(self.series.pk, first), {"due_date": services.parse_time(moved)},
            str(self.series.pk), first.isoformat(), scope="all",
        )
        self.series.refresh_from_db()
        self.assertEqual(self.series.starts_at, moved)
        stored = Task.objects.get(series=self.series)
        self.assertEqual(stored.occurrence_at, datetime(2027, 11, 18, 9, tzinfo=TZ))  # still 09:00
        listed = services.list_tasks(
            self.user, "2027-11-01T00:00:00+01:00", "2027-11-30T23:59:00+01:00", str(self.group.pk))
        self.assertEqual([t["due_date"] for t in listed], [  # Thursdays at 09:00, and one on the 18th, not two
            "2027-11-04T08:00:00+00:00", "2027-11-11T08:00:00+00:00",
            "2027-11-18T08:00:00+00:00", "2027-11-25T08:00:00+00:00",
        ])
        self.assertEqual([t["status"] for t in listed], ["todo", "todo", "done", "todo"])


class LaterStartTests(TransactionTestCase):
    """rule(after=...) gives the same occurrences as counting from the first date."""

    def test_same_occurrences(self):
        from datetime import timedelta
        firsts = [datetime(2019, 1, 31, 9, 30, tzinfo=TZ), datetime(2020, 2, 29, 23, 15, tzinfo=TZ),
                  datetime(2018, 3, 25, 2, 30, tzinfo=TZ), datetime(2017, 10, 29, 2, 30, tzinfo=TZ),
                  datetime(2021, 8, 15, 0, 0, tzinfo=TZ)]
        rules = ["FREQ=DAILY", "FREQ=DAILY;INTERVAL=3", "FREQ=WEEKLY", "FREQ=WEEKLY;INTERVAL=2",
                 "FREQ=MONTHLY", "FREQ=MONTHLY;INTERVAL=5", "FREQ=YEARLY", "FREQ=YEARLY;INTERVAL=3",
                 "FREQ=WEEKLY;BYDAY=MO,TH"]  # the last is not simple: counted from the start as before
        windows = [datetime(2027, 1, 1, tzinfo=TZ), datetime(2027, 3, 28, 1, tzinfo=TZ),
                   datetime(2028, 2, 28, 12, tzinfo=TZ), datetime(2019, 2, 1, tzinfo=TZ)]
        for first in firsts:
            for rule in rules:
                series = TaskSeries(title="x", rrule=rule, starts_at=first)
                for start in windows:
                    end = start + timedelta(days=366 * 4 if "YEARLY" in rule else 120)
                    with self.subTest(first=first, rule=rule, start=start):
                        self.assertEqual(
                            series.rule(after=start).between(start, end, inc=True),
                            series.rule().between(start, end, inc=True),
                        )
