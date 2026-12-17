from datetime import timedelta

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from knox.models import AuthToken

from config.asgi import application
from . import services
from .models import Task, TaskGroup, TaskSeries


class Base(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.anna = get_user_model().objects.create_user("anna")
        self.bo = get_user_model().objects.create_user("bo")
        self.cleo = get_user_model().objects.create_user("cleo")
        self.group = TaskGroup.objects.create(name="Home")
        self.group.members.add(self.anna)
        self.url = f"/api/groups/{self.group.pk}/"

    def header(self, user):
        return {"authorization": f"Token {AuthToken.objects.create(user)[1]}"}

    def call(self, method, path, user=None, data=None):
        headers = self.header(user) if user else {}
        return getattr(self.client, method)(path, data, content_type="application/json", headers=headers)


class RegisterTests(Base):
    def test_register(self):
        ok = self.client.post("/api/register/",
                              {"username": "dan", "password": "a-long-pass-123", "email": "dan@example.com"},
                              content_type="application/json")
        self.assertEqual(ok.status_code, 201)
        login = lambda: self.client.post("/api/login/", {"username": "dan", "password": "a-long-pass-123"},
                                         content_type="application/json")
        self.assertEqual(login().status_code, 403)  # the address is confirmed first (realtime/test_confirmation.py)
        get_user_model().objects.filter(username="dan").update(email_confirmed=True)
        self.assertEqual(login().status_code, 200)

    def test_rejected(self):
        post = lambda **d: self.client.post("/api/register/", d, content_type="application/json")
        mail = "eve@example.com"
        self.assertEqual(post(username="ANNA", password="a-long-pass-123", email=mail).status_code, 400)  # taken
        weak = post(username="eve", password="123", email=mail)
        self.assertEqual(weak.status_code, 400)
        self.assertIn("password", weak.json())
        self.assertEqual(post(username="bad name!", password="a-long-pass-123", email=mail).status_code, 400)
        self.assertEqual(post(username="eve", email=mail).status_code, 400)
        self.assertEqual(post(username="eve", password="a-long-pass-123").status_code, 400)  # no email
        self.assertFalse(get_user_model().objects.filter(username="eve").exists())

    @override_settings(ALLOW_REGISTRATION=False)
    def test_switched_off(self):
        res = self.client.post("/api/register/", {"username": "dan", "password": "a-long-pass-123"},
                               content_type="application/json")
        self.assertEqual(res.status_code, 404)


class MemberTests(Base):
    def test_invite(self):
        members = self.url + "members/"
        res = self.call("post", members, self.anna, {"username": "bo"})
        self.assertEqual((res.status_code, res.json()["alreadyMember"]), (201, False))
        self.assertEqual(self.call("get", "/api/groups/", self.bo).json()[0]["name"], "Home")
        again = self.call("post", members, self.anna, {"username": "bo"})
        self.assertEqual((again.status_code, again.json()["alreadyMember"]), (200, True))
        names = [m["username"] for m in self.call("get", members, self.bo).json()["members"]]
        self.assertEqual(names, ["anna", "bo"])

    def test_invite_rejected(self):
        members = self.url + "members/"
        self.assertEqual(self.call("post", members, self.anna, {"username": "nobody"}).status_code, 404)
        self.assertEqual(self.call("post", members, self.anna, {}).status_code, 400)
        self.assertEqual(self.call("post", members, self.bo, {"username": "cleo"}).status_code, 404)  # not a member
        self.assertEqual(self.call("get", members, self.bo).status_code, 404)
        self.assertEqual(self.call("post", members, None, {"username": "bo"}).status_code, 401)

    def test_invite_ignores_case(self):
        res = self.call("post", self.url + "members/", self.anna, {"username": "BO"})
        self.assertEqual((res.status_code, res.json()["username"]), (201, "bo"))

    def test_adding_members_is_rate_limited(self):
        from unittest import mock
        from .views import AddMemberThrottle
        members = self.url + "members/"
        with mock.patch.object(AddMemberThrottle, "THROTTLE_RATES", {"add_member": "2/hour"}):
            codes = [self.call("post", members, self.anna, {"username": name}).status_code
                     for name in ("bo", "nobody", "cleo")]
            self.assertEqual(codes, [201, 404, 429])
            self.assertEqual(self.call("get", members, self.anna).status_code, 200)  # reading is not limited

    def test_last_member_cannot_leave(self):
        leave = self.url + "members/me/"
        self.assertEqual(self.call("delete", leave, self.anna).status_code, 409)
        self.assertEqual(self.group.members.count(), 1)
        self.group.members.add(self.bo)
        self.assertEqual(self.call("delete", leave, self.bo).status_code, 204)
        self.assertEqual(self.call("get", "/api/groups/", self.bo).json(), [])
        self.assertEqual(self.call("delete", leave, self.anna).status_code, 409)  # now the last one
        self.assertEqual(self.call("delete", leave, self.cleo).status_code, 404)  # never a member

    def test_leaving_unassigns(self):
        self.group.members.add(self.bo)
        task = Task.objects.create(title="a", group=self.group, assignee=self.bo)
        series = TaskSeries.objects.create(
            title="s", rrule="FREQ=WEEKLY", group=self.group, default_assignee=self.bo,
            starts_at=timezone.now(),
        )
        self.call("delete", self.url + "members/me/", self.bo)
        task.refresh_from_db(); series.refresh_from_db()
        self.assertIsNone(task.assignee)
        self.assertIsNone(series.default_assignee)

    def test_delete_group(self):
        self.group.members.add(self.bo)
        self.assertEqual(self.call("delete", self.url, self.anna).status_code, 409)  # has other members
        self.call("delete", self.url + "members/me/", self.bo)
        series = TaskSeries.objects.create(
            title="s", rrule="FREQ=WEEKLY", group=self.group, starts_at=timezone.now()
        )
        Task.objects.create(title="stored occurrence", series=series, occurrence_at=series.starts_at)
        Task.objects.create(title="one-off", group=self.group)
        other = Task.objects.create(title="elsewhere")
        self.assertEqual(self.call("delete", self.url, self.bo).status_code, 404)
        self.assertEqual(self.call("delete", self.url, self.anna).status_code, 204)
        self.assertFalse(TaskGroup.objects.exists())
        self.assertFalse(TaskSeries.objects.exists())
        self.assertEqual(list(Task.objects.all()), [other])

    async def test_invite_is_pushed(self):
        _, token = await sync_to_async(AuthToken.objects.create)(self.bo)
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
        await ws.receive_json_from()
        res = await sync_to_async(self.call)("post", self.url + "members/", self.anna, {"username": "bo"})
        self.assertEqual(res.status_code, 201)
        msg = await ws.receive_json_from()
        self.assertEqual(msg["type"], "group.invited")
        self.assertEqual(msg["payload"], {"groupId": str(self.group.pk), "name": "Home", "invitedBy": "anna"})
        await ws.disconnect()


class CreateTaskTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)
        self.tasks = self.url + "tasks/"

    def test_one_off(self):
        due = (timezone.now() + timedelta(days=3)).replace(microsecond=0)
        res = self.call("post", self.tasks, self.anna, {"title": " Shop ", "dueDate": due.isoformat(), "assignee": "bo"})
        self.assertEqual(res.status_code, 201)
        task = Task.objects.get()
        self.assertEqual((task.title, task.assignee, task.group, task.due_date), ("Shop", self.bo, self.group, due))
        self.assertEqual(res.json()["task"]["dueDate"], due.isoformat())

    def test_nobody_is_responsible_by_default(self):
        self.call("post", self.tasks, self.anna, {"title": "omitted"})
        self.call("post", self.tasks, self.anna, {"title": "null", "assignee": None})
        self.call("post", self.tasks, self.anna, {"title": "empty", "assignee": ""})
        self.call("post", self.tasks, self.anna, {"title": "named", "assignee": "bo"})
        assignees = {t.title: t.assignee for t in Task.objects.all()}
        self.assertEqual(assignees, {"omitted": None, "null": None, "empty": None, "named": self.bo})

    def test_recurring(self):
        start = (timezone.now() + timedelta(days=1)).replace(microsecond=0)
        res = self.call("post", self.tasks, self.anna, {"title": "Clean", "dueDate": start.isoformat(), "repeat": "weekly"})
        self.assertEqual(res.status_code, 201)
        self.assertIsNone(res.json()["task"])
        series = TaskSeries.objects.get()
        self.assertEqual((series.rrule, series.group, series.default_assignee), ("FREQ=WEEKLY", self.group, None))
        self.assertEqual(Task.objects.count(), 0)  # occurrences are calculated, not stored
        listing = self.client.get(self.tasks, {"start": start.isoformat(), "end": (start + timedelta(days=15)).isoformat()},
                                  headers=self.header(self.anna)).json()["tasks"]
        self.assertEqual(len(listing), 3)

    def test_rejected(self):
        bad = lambda user=self.anna, **d: self.call("post", self.tasks, user, d).status_code
        self.assertEqual(bad(), 400)
        self.assertEqual(bad(title="  "), 400)
        self.assertEqual(bad(title="x" * 201), 400)
        self.assertEqual(bad(title="x", repeat="weekly"), 400)  # needs a date
        self.assertEqual(bad(title="x", repeat="hourly", dueDate=timezone.now().isoformat()), 400)
        self.assertEqual(bad(title="x", dueDate="tomorrow"), 400)
        self.assertEqual(bad(title="x", assignee="cleo"), 400)  # not a member
        self.assertEqual(bad(user=self.cleo, title="x"), 404)
        self.assertEqual(Task.objects.count() + TaskSeries.objects.count(), 0)


class StatusTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)
        self.tasks = self.url + "tasks/"

    def patch(self, task_id, user=None, **data):
        return self.call("patch", f"{self.tasks}{task_id}/", user or self.anna, data)

    def occurrences(self):
        start = timezone.now().replace(microsecond=0)
        window = {"start": start.isoformat(), "end": (start + timedelta(days=15)).isoformat()}
        res = self.client.get(self.tasks, window, headers=self.header(self.anna))
        return [t for t in res.json()["tasks"] if t["seriesId"]]

    def make_series(self):
        return TaskSeries.objects.create(
            title="Clean", rrule="FREQ=WEEKLY", group=self.group, default_assignee=self.anna,
            starts_at=timezone.now().replace(microsecond=0) + timedelta(days=1),
        )

    def test_any_member_can_tick_a_one_off_task(self):
        task = Task.objects.create(title="a", group=self.group, assignee=self.anna)
        res = self.patch(task.pk, self.bo, status="done")  # bo is not the assignee
        self.assertEqual((res.status_code, res.json()["status"]), (200, "done"))
        task.refresh_from_db()
        self.assertEqual(task.status, "done")
        self.assertEqual(self.patch(task.pk, status="todo").json()["status"], "todo")

    def test_tick_one_occurrence_of_a_series(self):
        self.make_series()
        first, *others = self.occurrences()
        self.assertEqual(Task.objects.count(), 0)
        res = self.patch(first["id"], status="done", seriesId=first["seriesId"], occurrenceAt=first["occurrenceAt"])
        self.assertEqual((res.status_code, res.json()["status"]), (200, "done"))
        self.assertEqual(res.json()["assignee"], "anna")  # keeps the series default
        self.assertEqual(res.json()["rrule"], "FREQ=WEEKLY")
        self.assertEqual(Task.objects.count(), 1)  # stored only now
        statuses = [t["status"] for t in self.occurrences()]
        self.assertEqual(statuses, ["done"] + ["todo"] * len(others))
        res = self.patch(first["id"], status="todo", seriesId=first["seriesId"], occurrenceAt=first["occurrenceAt"])
        self.assertEqual(res.json()["status"], "todo")
        self.assertEqual(Task.objects.count(), 1)

    def test_rejected(self):
        series = self.make_series()
        first = self.occurrences()[0]
        slot = {"seriesId": first["seriesId"], "occurrenceAt": first["occurrenceAt"]}
        task = Task.objects.create(title="a", group=self.group)
        elsewhere = TaskGroup.objects.create(name="Other")
        foreign_series = TaskSeries.objects.create(
            title="x", rrule="FREQ=WEEKLY", group=elsewhere, starts_at=series.starts_at
        )
        foreign = {"seriesId": str(foreign_series.pk), "occurrenceAt": series.starts_at.isoformat()}
        foreign_id = str(services.occurrence_id(foreign_series.pk, series.starts_at))

        self.assertEqual(self.patch(task.pk, status="finished").status_code, 400)
        self.assertEqual(self.patch(task.pk).status_code, 400)
        self.assertEqual(self.patch(first["id"], status="done", seriesId="x", occurrenceAt="y").status_code, 400)
        self.assertEqual(self.patch("11111111-1111-1111-1111-111111111111", status="done").status_code, 404)
        self.assertEqual(self.patch("11111111-1111-1111-1111-111111111111", status="done", **slot).status_code, 404)
        self.assertEqual(self.patch(foreign_id, status="done", **foreign).status_code, 404)  # other group's series
        self.assertEqual(self.patch(task.pk, self.cleo, status="done").status_code, 404)  # not a member
        self.assertEqual(self.call("patch", f"{self.tasks}{task.pk}/", None, {"status": "done"}).status_code, 401)
        other_group_task = Task.objects.create(title="b", group=elsewhere)
        self.assertEqual(self.patch(other_group_task.pk, status="done").status_code, 404)
        task.is_cancelled = True
        task.save()
        self.assertEqual(self.patch(task.pk, status="done").status_code, 404)


class AssigneeTests(Base):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)

    def listing(self):
        now = timezone.now().replace(microsecond=0)
        window = {"start": now.isoformat(), "end": (now + timedelta(days=15)).isoformat()}
        return self.client.get(self.url + "tasks/", window, headers=self.header(self.anna)).json()["tasks"]

    def test_listing_says_who_is_responsible(self):
        Task.objects.create(title="bo's", group=self.group, assignee=self.bo)
        Task.objects.create(title="nobody's", group=self.group)
        TaskSeries.objects.create(
            title="series", rrule="FREQ=WEEKLY", group=self.group, default_assignee=self.anna,
            starts_at=timezone.now() + timedelta(days=1),
        )
        listing = self.listing()
        self.assertEqual({t["title"]: t["rrule"] for t in listing}["series"], "FREQ=WEEKLY")
        self.assertIsNone({t["title"]: t["rrule"] for t in listing}["bo's"])
        who = {(t["title"], t["assignee"]) for t in listing}
        self.assertEqual(who, {("bo's", "bo"), ("nobody's", None), ("series", "anna")})

    def test_only_members_can_be_assigned(self):
        # through the API
        res = self.call("post", self.url + "tasks/", self.anna, {"title": "x", "assignee": "cleo"})
        self.assertEqual(res.status_code, 400)
        # through validation (the admin)
        with self.assertRaises(ValidationError):
            Task(title="x", group=self.group, assignee=self.cleo).clean()
        with self.assertRaises(ValidationError):
            TaskSeries(title="x", group=self.group, default_assignee=self.cleo).clean()
        Task(title="x", group=self.group, assignee=self.bo).clean()
        Task(title="no group, no rule", assignee=self.cleo).clean()

    def test_removed_members_are_unassigned(self):
        task = Task.objects.create(title="a", group=self.group, assignee=self.bo)
        kept = Task.objects.create(title="b", group=self.group, assignee=self.anna)
        series = TaskSeries.objects.create(
            title="s", rrule="FREQ=WEEKLY", group=self.group, default_assignee=self.bo,
            starts_at=timezone.now(),
        )
        self.group.members.remove(self.bo)
        for obj in (task, kept, series):
            obj.refresh_from_db()
        self.assertEqual((task.assignee, kept.assignee, series.default_assignee), (None, self.anna, None))

    def test_unassigned_however_membership_changes(self):
        for change in (
            lambda: self.group.members.set([self.anna]),  # what the admin does
            lambda: self.bo.task_groups.remove(self.group),
            lambda: self.group.members.clear(),
        ):
            self.group.members.set([self.anna, self.bo])
            task = Task.objects.create(title="a", group=self.group, assignee=self.bo)
            change()
            task.refresh_from_db()
            self.assertIsNone(task.assignee)


class NoUserListingTests(Base):
    def test_no_endpoint_lists_all_users(self):
        from config.urls import urlpatterns

        routes = [str(p.pattern) for p in urlpatterns if not str(p.pattern).startswith("admin/")]
        self.assertFalse([r for r in routes if "user" in r], routes)
        for path in ("/api/users/", "/api/users/me/", "/api/members/"):
            self.assertEqual(self.call("get", path, self.anna).status_code, 404)

    def test_group_members_only(self):
        self.group.members.add(self.bo)  # cleo exists but is not in the group
        names = [m["username"] for m in self.call("get", self.url + "members/", self.anna).json()["members"]]
        self.assertEqual(names, ["anna", "bo"])
        self.assertEqual(self.call("get", self.url + "members/", self.cleo).status_code, 404)
