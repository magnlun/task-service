from datetime import timedelta
from urllib.parse import urlencode

from django.utils import timezone

from . import services
from .models import Task, TaskSeries
from .test_members import Base


class UpdateTaskTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)  # anna and bo; cleo is outside
        self.task = Task.objects.create(title="Handla", group=self.group)
        self.url_task = f"{self.url}tasks/{self.task.pk}/"

    def patch(self, data, user=None):
        return self.call("patch", self.url_task, user or self.anna, data)

    def test_assign_and_unassign(self):
        res = self.patch({"assignee": "bo"})
        self.assertEqual((res.status_code, res.json()["assignee"]), (200, "bo"))
        self.task.refresh_from_db()
        self.assertEqual(self.task.assignee, self.bo)
        self.assertEqual(self.patch({"assignee": None}).json()["assignee"], None)

    def test_only_members_can_be_assigned(self):
        self.assertEqual(self.patch({"assignee": "cleo"}).status_code, 400)
        self.assertEqual(self.patch({"assignee": "nobody"}).status_code, 400)
        self.assertEqual(self.patch({"assignee": 5}).status_code, 400)
        self.task.refresh_from_db()
        self.assertIsNone(self.task.assignee)

    def test_set_and_clear_due_date(self):
        at = timezone.now().replace(microsecond=0) + timedelta(days=3)
        res = self.patch({"dueDate": at.isoformat()})
        self.assertEqual(res.status_code, 200)
        self.task.refresh_from_db()
        self.assertEqual(self.task.due_date, at)
        self.assertEqual(self.patch({"dueDate": None}).json()["dueDate"], None)

    def test_bad_requests(self):
        self.assertEqual(self.patch({}).status_code, 400)  # nothing to change
        self.assertEqual(self.patch({"dueDate": "2026-12-24T10:00:00"}).status_code, 400)  # no time zone
        self.assertEqual(self.patch({"dueDate": "tomorrow"}).status_code, 400)
        self.assertEqual(self.patch({"status": "nope"}).status_code, 400)

    def test_everything_at_once_and_outsiders_are_refused(self):
        at = timezone.now().replace(microsecond=0) + timedelta(days=1)
        res = self.patch({"status": "done", "assignee": "bo", "dueDate": at.isoformat()})
        body = res.json()
        self.assertEqual((body["status"], body["assignee"], body["dueDate"]), ("done", "bo", at.isoformat()))
        self.assertEqual(self.patch({"assignee": "bo"}, self.cleo).status_code, 404)

    def test_occurrence_of_a_recurring_task(self):
        start = timezone.now().replace(microsecond=0) + timedelta(days=1)
        series = TaskSeries.objects.create(title="Veckostäd", rrule="FREQ=WEEKLY", group=self.group, starts_at=start)
        at = services.occurrence_times(series, start, start + timedelta(days=1))[0]
        slot = {"seriesId": str(series.pk), "occurrenceAt": at.isoformat()}
        url = f"{self.url}tasks/{services.occurrence_id(series.pk, at)}/"

        moved = at + timedelta(hours=5)
        res = self.call("patch", url, self.anna, {**slot, "assignee": "bo", "dueDate": moved.isoformat()})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual((body["assignee"], body["dueDate"], body["occurrenceAt"]), ("bo", moved.isoformat(), at.isoformat()))
        series.refresh_from_db()
        self.assertIsNone(series.default_assignee)  # only that occurrence changed

        # It can be moved but not made undated
        self.assertEqual(self.call("patch", url, self.anna, {**slot, "dueDate": None}).status_code, 400)
        self.assertEqual(self.call("patch", url, self.anna, {**slot, "assignee": "cleo"}).status_code, 400)

        query = urlencode({"start": at.isoformat(), "end": (at + timedelta(days=1)).isoformat()})
        listing = self.call("get", f"{self.url}tasks/?{query}", self.anna)
        self.assertEqual(
            [(t["title"], t["assignee"]) for t in listing.json()["tasks"] if t["seriesId"]], [("Veckostäd", "bo")]
        )


class OverdueListTests(Base):
    def test_overdue_one_off_tasks_can_be_included(self):
        now = timezone.now().replace(microsecond=0)
        Task.objects.create(title="Försenad", group=self.group, due_date=now - timedelta(days=3))
        Task.objects.create(title="Försenad men klar", group=self.group, due_date=now - timedelta(days=3), status="done")
        Task.objects.create(title="Snart", group=self.group, due_date=now + timedelta(days=1))
        Task.objects.create(title="Utan datum", group=self.group)
        query = {"start": now.isoformat(), "end": (now + timedelta(days=30)).isoformat()}

        def titles(**extra):
            res = self.call("get", f"{self.url}tasks/?{urlencode({**query, **extra})}", self.anna)
            return [t["title"] for t in res.json()["tasks"]]

        self.assertEqual(titles(), ["Snart", "Utan datum"])
        # Earliest first, undated last
        self.assertEqual(titles(overdue="1"), ["Försenad", "Snart", "Utan datum"])
