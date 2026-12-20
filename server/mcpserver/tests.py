import json
from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from knox.models import AuthToken

from tasks.models import Subtask, Task, TaskGroup, TaskSeries
from tasks.test_members import Base

from .tools import TOOLS


class McpBase(Base):
    def setUp(self):
        super().setUp()
        self.token = AuthToken.objects.create(self.anna)[1]
        self.ids = 0

    def rpc(self, method, params=None, token=None, headers=None, notification=False):
        message = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        if not notification:
            self.ids += 1
            message["id"] = self.ids
        return self.client.post(
            "/mcp/", json.dumps(message), content_type="application/json",
            headers={"authorization": f"Bearer {token or self.token}",
                     "accept": "application/json, text/event-stream", **(headers or {})},
        )

    def tool(self, tool_name, /, **arguments):
        """The tool's result. Fails the test on a JSON-RPC error."""
        body = self.rpc("tools/call", {"name": tool_name, "arguments": arguments}).json()
        self.assertNotIn("error", body, body)
        return body["result"]

    def ok(self, tool_name, /, **arguments):
        """The parsed answer of a tool that must succeed."""
        result = self.tool(tool_name, **arguments)
        self.assertFalse(result.get("isError"), result)
        text = result["content"][0]["text"]
        return None if text == "Done." else json.loads(text)


class ProtocolTests(McpBase):
    def test_initialize_and_list_tools(self):
        body = self.rpc("initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"},
        }).json()
        self.assertEqual(body["result"]["protocolVersion"], "2025-06-18")
        self.assertIn("tools", body["result"]["capabilities"])
        self.assertEqual(self.rpc("notifications/initialized", notification=True).status_code, 202)

        tools = self.rpc("tools/list").json()["result"]["tools"]
        self.assertEqual({t["name"] for t in tools}, {t.name for t in TOOLS})
        delete = next(t for t in tools if t["name"] == "delete_task")
        self.assertTrue(delete["annotations"]["destructiveHint"])
        self.assertEqual(delete["inputSchema"]["required"], ["groupId", "taskId"])

    def test_unknown_protocol_version_gets_the_newest(self):
        body = self.rpc("initialize", {"protocolVersion": "1999-01-01"}).json()
        self.assertEqual(body["result"]["protocolVersion"], "2025-11-25")

    def test_needs_a_valid_token(self):
        res = self.client.post("/mcp/", "{}", content_type="application/json")
        self.assertEqual(res.status_code, 401)
        self.assertIn("Bearer", res["WWW-Authenticate"])
        self.assertEqual(self.rpc("ping", token="not-a-token").status_code, 401)
        self.assertEqual(self.rpc("ping").json()["result"], {})

    def test_app_token_header_works_too(self):
        res = self.client.post("/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping"}),
                               content_type="application/json", headers={"authorization": f"Token {self.token}"})
        self.assertEqual(res.json()["result"], {})

    def test_rejects_other_origins(self):
        self.assertEqual(self.rpc("ping", headers={"origin": "https://evil.example"}).status_code, 403)
        self.assertEqual(self.rpc("ping", headers={"origin": "http://localhost"}).status_code, 200)

    def test_errors(self):
        self.assertEqual(self.rpc("nope").json()["error"]["code"], -32601)
        body = self.rpc("tools/call", {"name": "nope", "arguments": {}}).json()
        self.assertEqual(body["error"]["code"], -32602)
        bad = self.client.post("/mcp/", "{not json", content_type="application/json",
                               headers={"authorization": f"Bearer {self.token}"})
        self.assertEqual((bad.status_code, bad.json()["error"]["code"]), (400, -32700))
        self.assertEqual(self.rpc("ping", headers={"mcp-protocol-version": "1999-01-01"}).status_code, 400)
        get = self.client.get("/mcp/", headers={"authorization": f"Bearer {self.token}"})
        self.assertEqual(get.status_code, 405)


class ToolTests(McpBase):
    def setUp(self):
        super().setUp()
        self.group.members.add(self.bo)
        self.gid = str(self.group.pk)

    def test_groups_and_members(self):
        self.assertEqual(self.ok("list_groups"), [{"id": self.gid, "name": "Home"}])
        created = self.ok("create_group", name="Work")
        self.assertTrue(TaskGroup.objects.filter(pk=created["id"], members=self.anna).exists())

        self.assertEqual(self.ok("add_member", groupId=created["id"], username="CLEO"),
                         {"username": "cleo", "alreadyMember": False})
        self.assertEqual(self.ok("list_members", groupId=created["id"])["members"],
                         [{"username": "anna"}, {"username": "cleo"}])
        self.assertTrue(self.tool("delete_group", groupId=created["id"])["isError"])  # cleo is still there
        self.ok("leave_group", groupId=created["id"])
        self.assertFalse(TaskGroup.objects.filter(pk=created["id"], members=self.anna).exists())

    def test_task_lifecycle(self):
        due = (timezone.now() + timedelta(days=2)).replace(microsecond=0).isoformat()
        created = self.ok("create_task", groupId=self.gid, title="Handla", dueDate=due, assignee="bo")
        task_id = created["task"]["id"]

        tasks = self.ok("list_tasks", groupId=self.gid)["tasks"]
        self.assertEqual([(t["title"], t["assignee"]) for t in tasks], [("Handla", "bo")])

        done = self.ok("update_task", groupId=self.gid, taskId=task_id, status="done", assignee=None)
        self.assertEqual((done["status"], done["assignee"]), ("done", None))

        task = self.ok("add_subtask", groupId=self.gid, taskId=task_id, title="Mjölk")
        sub_id = task["subtasks"][0]["id"]
        task = self.ok("update_subtask", groupId=self.gid, taskId=task_id, subtaskId=sub_id, done=True)
        self.assertTrue(task["subtasks"][0]["done"])
        self.ok("delete_subtask", groupId=self.gid, taskId=task_id, subtaskId=sub_id)
        self.assertFalse(Subtask.objects.exists())

        self.assertIsNone(self.ok("delete_task", groupId=self.gid, taskId=task_id))
        self.assertFalse(Task.objects.filter(pk=task_id).exists())

    def test_recurring(self):
        due = (timezone.now() + timedelta(days=1)).replace(microsecond=0).isoformat()
        task_id = self.ok("create_task", groupId=self.gid, title="Disk", dueDate=due)["task"]["id"]
        made = self.ok("make_task_recurring", groupId=self.gid, taskId=task_id, interval=7, unit="days")
        series_id = made["series"]["id"]
        first = made["task"]

        ends = (timezone.now() + timedelta(days=60)).replace(microsecond=0).isoformat()
        self.ok("set_series_end", groupId=self.gid, seriesId=series_id, endsAt=ends)
        self.assertIsNotNone(TaskSeries.objects.get(pk=series_id).ends_at)

        # An occurrence is changed with seriesId and occurrenceAt: only that one, unless a scope says more
        slot = {"seriesId": first["seriesId"], "occurrenceAt": first["occurrenceAt"]}
        moved = (timezone.now() + timedelta(days=3)).replace(microsecond=0).isoformat()
        self.ok("update_task", groupId=self.gid, taskId=first["id"], dueDate=moved, **slot)
        refused = self.tool("update_task", groupId=self.gid, taskId=first["id"], dueDate=None, **slot)
        self.assertTrue(refused["isError"])  # an occurrence keeps a date
        everyone = self.ok("update_task", groupId=self.gid, taskId=first["id"], assignee="bo", scope="all", **slot)
        self.assertEqual(TaskSeries.objects.get(pk=everyone["seriesId"]).default_assignee, self.bo)

    def test_settings_and_account(self):
        self.assertEqual(self.ok("update_settings", defaultView="flow")["defaultView"], "flow")
        self.assertEqual(self.ok("get_settings")["defaultView"], "flow")
        self.assertEqual(self.ok("get_account")["username"], "anna")

    def test_same_rules_as_the_app(self):
        other = TaskGroup.objects.create(name="Not mine")
        refused = self.tool("list_tasks", groupId=str(other.pk))
        self.assertTrue(refused["isError"])
        self.assertIn("404", refused["content"][0]["text"])
        refused = self.tool("create_task", groupId=self.gid, title="X", assignee="cleo")  # not a member
        self.assertTrue(refused["isError"])
        self.assertFalse(Task.objects.exists())

    def test_bad_arguments(self):
        result = self.tool("list_tasks", groupId="../../account")
        self.assertTrue(result["isError"])
        self.assertIn("UUID", result["content"][0]["text"])
        result = self.tool("update_task", groupId=self.gid, taskId=self.gid)
        self.assertIn("at least one", result["content"][0]["text"])
        result = self.tool("delete_task", groupId=self.gid, taskId=self.gid, seriesId=self.gid)
        self.assertIn("together", result["content"][0]["text"])

    def test_changes_are_made_by_the_user(self):
        task = Task.objects.create(title="Städa", group=self.group)
        from tasks import signals  # the events say who made the change
        seen = []
        original = signals.current_actor
        signals.current_actor = lambda: seen.append(original()) or original()
        try:
            self.ok("update_task", groupId=self.gid, taskId=str(task.pk), status="done")
        finally:
            signals.current_actor = original
        self.assertIn("anna", seen)


class TokenCommandTests(Base):
    def test_prints_a_working_token(self):
        out = StringIO()
        call_command("mcp_token", "ANNA", stdout=out, stderr=StringIO())
        token = out.getvalue().strip()
        res = self.client.post("/mcp/", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping"}),
                               content_type="application/json", headers={"authorization": f"Bearer {token}"})
        self.assertEqual(res.status_code, 200)
