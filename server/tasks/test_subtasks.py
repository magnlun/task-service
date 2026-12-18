from datetime import timedelta
from urllib.parse import urlencode

from django.utils import timezone

from . import services
from .models import Subtask, Task, TaskGroup, TaskSeries
from .test_members import Base


def titles(task_json):
    return [(s["title"], s["done"]) for s in task_json["subtasks"]]


class OneOffSubtaskTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)  # anna and bo; cleo is outside
        self.task = Task.objects.create(title="Städa", group=self.group)
        self.url_subtasks = f"{self.url}tasks/{self.task.pk}/subtasks/"

    def add(self, title, user=None):
        return self.call("post", self.url_subtasks, user or self.anna, {"title": title})

    def test_add_tick_rename_and_delete(self):
        first = self.add("Dammsuga")
        self.assertEqual(first.status_code, 201)
        body = self.add("  Torka golv  ", self.bo).json()  # any member may
        self.assertEqual(titles(body), [("Dammsuga", False), ("Torka golv", False)])

        sub_id = body["subtasks"][0]["id"]
        url = f"{self.url_subtasks}{sub_id}/"
        res = self.call("patch", url, self.anna, {"done": True, "title": "Dammsuga allt"})
        self.assertEqual(titles(res.json()), [("Dammsuga allt", True), ("Torka golv", False)])
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "todo")  # the task itself is ticked off separately

        res = self.call("delete", url, self.anna)
        self.assertEqual((res.status_code, titles(res.json())), (200, [("Torka golv", False)]))

    def test_listed_with_the_task(self):
        self.add("Dammsuga")
        res = self.call("get", f"{self.url}tasks/", self.anna)
        self.assertEqual([titles(t) for t in res.json()["tasks"]], [[("Dammsuga", False)]])

    def test_bad_requests(self):
        self.assertEqual(self.add("").status_code, 400)
        self.assertEqual(self.add("x" * 201).status_code, 400)
        self.assertEqual(self.call("post", self.url_subtasks, self.anna, {}).status_code, 400)
        sub_id = self.add("Dammsuga").json()["subtasks"][0]["id"]
        url = f"{self.url_subtasks}{sub_id}/"
        self.assertEqual(self.call("patch", url, self.anna, {}).status_code, 400)
        self.assertEqual(self.call("patch", url, self.anna, {"done": "yes"}).status_code, 400)

    def test_outsiders_and_other_tasks_are_refused(self):
        sub_id = self.add("Dammsuga").json()["subtasks"][0]["id"]
        self.assertEqual(self.add("Hack", self.cleo).status_code, 404)
        self.assertEqual(self.call("patch", f"{self.url_subtasks}{sub_id}/", self.cleo, {"done": True}).status_code, 404)
        # The subtask through another task, or another group's task, is not found
        other = Task.objects.create(title="Annat", group=self.group)
        res = self.call("delete", f"{self.url}tasks/{other.pk}/subtasks/{sub_id}/", self.anna)
        self.assertEqual((res.status_code, res.json()), (404, {"detail": "Not found."}))  # services.NotFound
        elsewhere = TaskGroup.objects.create(name="Work")
        elsewhere.members.add(self.cleo)
        foreign = Task.objects.create(title="Jobb", group=elsewhere)
        self.assertEqual(self.call("post", f"{self.url}tasks/{foreign.pk}/subtasks/", self.anna,
                                   {"title": "x"}).status_code, 404)
        self.assertTrue(Subtask.objects.filter(pk=sub_id).exists())

    def test_limit(self):
        Subtask.objects.bulk_create(
            [Subtask(task=self.task, title=str(n), position=n) for n in range(Subtask.MAX_PER_TASK)])
        self.assertEqual(self.add("En till").status_code, 400)

    def test_kept_when_the_task_becomes_recurring(self):
        self.task.due_date = timezone.now().replace(microsecond=0) + timedelta(days=1)
        self.task.save()
        self.add("Dammsuga")
        res = self.call("post", f"{self.url}tasks/{self.task.pk}/repeat/", self.anna, {"interval": 7, "unit": "days"})
        self.assertEqual(res.status_code, 201)
        self.assertEqual(titles(res.json()["task"]), [("Dammsuga", False)])


class OccurrenceSubtaskTests(Base):
    def setUp(self):
        super().setUp()
        self.start = timezone.now().replace(microsecond=0) + timedelta(days=1)
        self.series = TaskSeries.objects.create(
            title="Veckostäd", rrule="FREQ=WEEKLY", group=self.group, starts_at=self.start)
        self.times = services.occurrence_times(self.series, self.start, self.start + timedelta(days=15))

    def slot(self, at):
        return {"seriesId": str(self.series.pk), "occurrenceAt": at.isoformat()}

    def task_url(self, at):
        return f"{self.url}tasks/{services.occurrence_id(self.series.pk, at)}/"

    def add(self, at, title):
        return self.call("post", f"{self.task_url(at)}subtasks/", self.anna, {"title": title, **self.slot(at)})

    def listing(self):
        query = urlencode({"start": self.start.isoformat(), "end": (self.start + timedelta(days=30)).isoformat()})
        return self.call("get", f"{self.url}tasks/?{query}", self.anna).json()["tasks"]

    def test_added_to_one_occurrence_only(self):
        second = self.times[1]
        res = self.add(second, "Byt lakan")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["id"], str(services.occurrence_id(self.series.pk, second)))  # same id when stored
        self.assertEqual([titles(t) for t in self.listing()],
                         [[], [("Byt lakan", False)], [], [], []])

    def test_needs_a_real_slot_and_not_cancelled(self):
        wrong = self.times[0] + timedelta(hours=1)
        self.assertEqual(self.add(wrong, "x").status_code, 404)
        services.materialize(self.series, self.times[0], is_cancelled=True)
        self.assertEqual(self.add(self.times[0], "x").status_code, 404)

    def test_kept_when_the_whole_series_moves(self):
        at = self.times[1]
        self.add(at, "Byt lakan")
        moved = at + timedelta(hours=2)
        res = self.call("patch", self.task_url(at), self.anna,
                        {**self.slot(at), "dueDate": moved.isoformat(), "scope": "all"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(titles(res.json()), [("Byt lakan", False)])
        self.assertEqual(Subtask.objects.count(), 1)

    def test_kept_when_the_series_is_split(self):
        at = self.times[2]
        self.add(at, "Byt lakan")
        moved = at + timedelta(hours=2)
        res = self.call("patch", self.task_url(at), self.anna,
                        {**self.slot(at), "dueDate": moved.isoformat(), "scope": "future"})
        self.assertEqual(res.status_code, 200)
        self.assertNotEqual(res.json()["seriesId"], str(self.series.pk))
        self.assertEqual(titles(res.json()), [("Byt lakan", False)])
        self.assertEqual(Subtask.objects.count(), 1)


class SubtaskAssigneeTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)  # anna and bo; cleo is outside
        self.task = Task.objects.create(title="Städa", group=self.group, due_date=timezone.now() + timedelta(days=1))
        self.url_subtasks = f"{self.url}tasks/{self.task.pk}/subtasks/"

    def add(self, title):
        return self.call("post", self.url_subtasks, self.anna, {"title": title}).json()["subtasks"][-1]["id"]

    def assign(self, sub_id, username):
        return self.call("patch", f"{self.url_subtasks}{sub_id}/", self.anna, {"assignee": username})

    def own_titles(self, user):
        now = timezone.now()
        return [t["title"] for t in services.list_tasks(user, now, now + timedelta(days=7))]

    def test_assign_and_unassign(self):
        sub_id = self.add("Dammsuga")
        res = self.assign(sub_id, "bo")
        self.assertEqual((res.status_code, res.json()["subtasks"][0]["assignee"]), (200, "bo"))
        self.assertEqual(self.assign(sub_id, None).json()["subtasks"][0]["assignee"], None)
        self.assertEqual(self.assign(sub_id, "cleo").status_code, 400)
        self.assertEqual(self.assign(sub_id, 5).status_code, 400)

    def test_the_task_shows_up_in_the_assignees_own_list(self):
        self.assertEqual(self.own_titles(self.bo), [])
        first, second = self.add("Dammsuga"), self.add("Torka")
        self.assign(first, "bo")
        self.assign(second, "bo")
        self.assertEqual(self.own_titles(self.bo), ["Städa"])  # once, though two subtasks are bo's
        self.assertTrue(services.can_view(self.bo, self.task.pk))
        self.assign(first, None)
        self.assign(second, None)
        self.assertEqual(self.own_titles(self.bo), [])
        self.assertFalse(services.can_view(self.bo, self.task.pk))

    def test_an_occurrence_shows_up_too(self):
        start = timezone.now().replace(microsecond=0) + timedelta(days=1)
        series = TaskSeries.objects.create(title="Veckostäd", rrule="FREQ=WEEKLY", group=self.group, starts_at=start)
        at = services.occurrence_times(series, start, start + timedelta(days=1))[0]
        url = f"{self.url}tasks/{services.occurrence_id(series.pk, at)}/subtasks/"
        slot = {"seriesId": str(series.pk), "occurrenceAt": at.isoformat()}
        sub_id = self.call("post", url, self.anna, {"title": "Byt lakan", **slot}).json()["subtasks"][0]["id"]
        self.call("patch", f"{url}{sub_id}/", self.anna, {"assignee": "bo"})
        self.assertIn("Veckostäd", self.own_titles(self.bo))
        self.assertTrue(services.can_view_occurrence(self.bo, series, at))

        # Still bo's after the series is split there
        moved = at + timedelta(hours=1)
        res = self.call("patch", f"{self.url}tasks/{services.occurrence_id(series.pk, at)}/", self.anna,
                        {**slot, "dueDate": moved.isoformat(), "scope": "future"})
        self.assertEqual(res.json()["subtasks"][0]["assignee"], "bo")

    def test_leaving_the_group_unassigns(self):
        sub_id = self.add("Dammsuga")
        self.assign(sub_id, "bo")
        self.assertEqual(self.call("delete", f"{self.url}members/me/", self.bo).status_code, 204)
        self.assertIsNone(Subtask.objects.get(pk=sub_id).assignee)
