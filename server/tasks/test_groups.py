from datetime import timedelta

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.utils import timezone
from knox.models import AuthToken

from config.asgi import application
from . import services
from .models import Task, TaskGroup, TaskSeries


class GroupTests(TransactionTestCase):
    async def test_notifications(self):
        user = await sync_to_async(get_user_model().objects.create_user)("anna")
        _, token = await sync_to_async(AuthToken.objects.create)(user)
        group = await TaskGroup.objects.acreate(name="Home")
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()

        async def request(type_, payload):
            await ws.send_json_to({"type": type_, "id": "1", "payload": payload})
            return await ws.receive_json_from()

        async def expect(type_):
            self.assertEqual((await ws.receive_json_from())["type"], type_)

        await request("auth", {"token": token})
        key = {"groupId": str(group.pk)}
        res = await request("group.subscribe", key)
        self.assertEqual(res["payload"]["code"], "not_found")
        await group.members.aadd(user)
        self.assertEqual((await request("group.subscribe", key))["type"], "group.subscribe.ok")

        task = await Task.objects.acreate(title="a", group=group, due_date=timezone.now())
        await expect("group.task.created")
        task.title = "b"
        await task.asave()
        await expect("group.task.updated")
        task.group = None
        await task.asave()
        await expect("group.task.deleted")
        task.group = group
        await task.asave()
        await expect("group.task.created")
        task_id = str(task.pk)
        await task.adelete()
        res = await ws.receive_json_from()
        self.assertEqual((res["type"], res["payload"]["data"]["id"]), ("group.task.deleted", task_id))

        series = await TaskSeries.objects.acreate(
            title="w", rrule="FREQ=WEEKLY", group=group,
            starts_at=timezone.now() + timedelta(days=1),
        )
        await expect("group.series.created")
        now = timezone.now()
        listing = {"start": now.isoformat(), "end": (now + timedelta(days=15)).isoformat(), **key}
        tasks = (await request("task.list", listing))["payload"]["tasks"]
        self.assertEqual(len(tasks), 3)

        occurrence = await sync_to_async(services.materialize)(
            series, services.parse_time(tasks[0]["occurrenceAt"]), is_cancelled=True
        )
        await expect("group.task.deleted")
        await occurrence.adelete()
        await expect("group.task.updated")
        await series.adelete()
        await expect("group.series.deleted")
        await group.adelete()
        await expect("group.deleted")
        await ws.disconnect()


class GroupApiTests(TransactionTestCase):
    def test_create_and_list(self):
        anna = get_user_model().objects.create_user("anna")
        bo = get_user_model().objects.create_user("bo")
        auth = {u: {"authorization": f"Token {AuthToken.objects.create(u)[1]}"} for u in (anna, bo)}
        self.assertEqual(self.client.get("/api/groups/").status_code, 401)
        res = self.client.post("/api/groups/", {"name": "Home"}, headers=auth[anna])
        self.assertEqual(res.status_code, 201)
        self.assertEqual(len(self.client.get("/api/groups/", headers=auth[anna]).json()), 1)
        self.assertEqual(self.client.get("/api/groups/", headers=auth[bo]).json(), [])

    def test_group_tasks(self):
        anna = get_user_model().objects.create_user("anna")
        bo = get_user_model().objects.create_user("bo")
        group = TaskGroup.objects.create(name="Home")
        group.members.add(anna)
        header = lambda u: {"authorization": f"Token {AuthToken.objects.create(u)[1]}"}
        now = timezone.now().replace(microsecond=0)
        Task.objects.create(title="undated", group=group)
        Task.objects.create(title="dated", group=group, due_date=now + timedelta(days=2))
        Task.objects.create(title="elsewhere", due_date=now + timedelta(days=2))
        TaskSeries.objects.create(
            title="weekly", rrule="FREQ=WEEKLY", group=group, starts_at=now + timedelta(days=1)
        )
        url = f"/api/groups/{group.pk}/tasks/"
        window = {"start": now.isoformat(), "end": (now + timedelta(days=15)).isoformat()}

        res = self.client.get(url, window, headers=header(anna))
        self.assertEqual(res.status_code, 200)
        tasks = res.json()["tasks"]
        self.assertEqual(sorted(t["title"] for t in tasks), ["dated", "undated"] + ["weekly"] * 3)
        self.assertEqual(tasks[-1]["title"], "undated")  # undated last
        self.assertEqual(sum(t["seriesId"] is not None for t in tasks), 3)  # camelCase keys

        # A later window has no one-off dated task but still the undated one and the series
        later = {"start": (now + timedelta(days=60)).isoformat(), "end": (now + timedelta(days=74)).isoformat()}
        titles = [t["title"] for t in self.client.get(url, later, headers=header(anna)).json()["tasks"]]
        self.assertEqual(sorted(titles), ["undated", "weekly", "weekly"])

        self.assertEqual(self.client.get(url, headers=header(anna)).status_code, 200)  # default window
        self.assertEqual(self.client.get(url, headers=header(bo)).status_code, 404)
        self.assertEqual(self.client.get(url).status_code, 401)
        backwards = {"start": window["end"], "end": window["start"]}
        self.assertEqual(self.client.get(url, backwards, headers=header(anna)).status_code, 400)
        too_long = {"start": now.isoformat(), "end": (now + timedelta(days=400)).isoformat()}
        self.assertEqual(self.client.get(url, too_long, headers=header(anna)).status_code, 400)
        self.assertEqual(self.client.get(url, {"start": "nonsense"}, headers=header(anna)).status_code, 400)


class RenameTests(TransactionTestCase):
    def setUp(self):
        self.anna = get_user_model().objects.create_user("anna")
        self.bo = get_user_model().objects.create_user("bo")
        self.group = TaskGroup.objects.create(name="Home")
        self.group.members.add(self.anna)
        self.url = f"/api/groups/{self.group.pk}/"

    def rename(self, name, user=None):
        token = AuthToken.objects.create(user or self.anna)[1]
        return self.client.patch(self.url, {"name": name}, content_type="application/json",
                                 headers={"authorization": f"Token {token}"})

    def test_member_renames(self):
        res = self.rename("  Sommarstugan  ")
        self.assertEqual(res.json(), {"id": str(self.group.pk), "name": "Sommarstugan"})
        self.group.refresh_from_db()
        self.assertEqual(self.group.name, "Sommarstugan")

    def test_refused(self):
        for name in ("", "   ", None, "x" * 201):
            self.assertEqual(self.rename(name).status_code, 400, name)
        self.assertEqual(self.rename("Mitt", self.bo).status_code, 404)  # not a member: the group is invisible
        self.group.refresh_from_db()
        self.assertEqual(self.group.name, "Home")

    async def test_members_are_told(self):
        """Every member once, subscribed to the group or not. Nobody else."""
        await self.group.members.aadd(self.bo)
        outsider = await sync_to_async(get_user_model().objects.create_user)("cilla")
        sockets = {}
        for user in (self.anna, self.bo, outsider):
            _, token = await sync_to_async(AuthToken.objects.create)(user)
            ws = sockets[user.username] = WebsocketCommunicator(application, "/ws/")
            await ws.connect()
            await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
            await ws.receive_json_from()
        await sockets["anna"].send_json_to(
            {"type": "group.subscribe", "id": "2", "payload": {"groupId": str(self.group.pk)}}
        )
        await sockets["anna"].receive_json_from()

        await sync_to_async(self.rename)("Stugan", self.anna)
        for name in ("anna", "bo"):
            msg = await sockets[name].receive_json_from()
            self.assertEqual(msg["type"], "group.updated")
            self.assertEqual((msg["payload"]["data"]["name"], msg["payload"]["actor"]), ("Stugan", "anna"))
        for ws in sockets.values():
            self.assertTrue(await ws.receive_nothing())
            await ws.disconnect()


class OpenAppsTests(TransactionTestCase):
    """A group comes and goes in every open app of the user, not only the one where it happened."""

    def setUp(self):
        self.anna = get_user_model().objects.create_user("anna")
        self.bo = get_user_model().objects.create_user("bo")
        self.group = TaskGroup.objects.create(name="Home")
        self.group.members.add(self.anna)
        self.url = f"/api/groups/{self.group.pk}/"

    async def open_app(self, user):
        _, token = await sync_to_async(AuthToken.objects.create)(user)
        ws = WebsocketCommunicator(application, "/ws/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "id": "1", "payload": {"token": token}})
        await ws.receive_json_from()
        return ws

    async def call(self, method, url, user, data=None):
        _, token = await sync_to_async(AuthToken.objects.create)(user)
        return await sync_to_async(getattr(self.client, method))(
            url, data, content_type="application/json", headers={"authorization": f"Token {token}"}
        )

    async def expect(self, sockets, type_, payload, others=()):
        """Each of sockets gets this once, and nothing more. The others get nothing."""
        for ws in sockets:
            msg = await ws.receive_json_from()
            self.assertEqual((msg["type"], msg["payload"]), (type_, payload))
        for ws in (*sockets, *others):
            self.assertTrue(await ws.receive_nothing())
            await ws.disconnect()

    async def test_created(self):
        windows = [await self.open_app(self.anna), await self.open_app(self.anna)]
        other = await self.open_app(self.bo)
        res = await self.call("post", "/api/groups/", self.anna, {"name": "Stugan"})
        self.assertEqual(res.status_code, 201)
        await self.expect(windows, "group.created", {"groupId": res.json()["id"], "name": "Stugan"}, [other])

    async def test_deleted(self):
        windows = [await self.open_app(self.anna), await self.open_app(self.anna)]
        other = await self.open_app(self.bo)
        key = {"groupId": str(self.group.pk)}
        await windows[0].send_json_to({"type": "group.subscribe", "id": "2", "payload": key})  # must not get it twice
        await windows[0].receive_json_from()
        self.assertEqual((await self.call("delete", self.url, self.anna)).status_code, 204)
        payload = {**key, "data": {"id": str(self.group.pk)}, "actor": "anna"}
        await self.expect(windows, "group.deleted", payload, [other])

    async def test_left(self):
        await self.group.members.aadd(self.bo)
        windows = [await self.open_app(self.bo), await self.open_app(self.bo)]
        other = await self.open_app(self.anna)
        self.assertEqual((await self.call("delete", self.url + "members/me/", self.bo)).status_code, 204)
        await self.expect(windows, "group.left", {"groupId": str(self.group.pk)}, [other])

    async def test_removed_however_it_is_done(self):
        for remove in (
            lambda: self.group.members.set([self.anna]),  # what the admin does
            lambda: self.bo.task_groups.remove(self.group),
            lambda: self.bo.task_groups.clear(),
            lambda: self.group.members.clear(),
        ):
            await sync_to_async(self.group.members.set)([self.bo])
            ws = await self.open_app(self.bo)
            await sync_to_async(remove)()
            await self.expect([ws], "group.left", {"groupId": str(self.group.pk)})
