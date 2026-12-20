"""The MCP tools: everything a signed-in user can do in the app, one tool per action.

A tool does not reimplement anything. It names a REST call (method, path, query, body), and views.py makes that
call through the same DRF view the app uses, as the same user. So permissions, validation, throttles, live
updates to other members and the actor on events are exactly as when the action is taken in the app.

Arguments use the same camelCase keys as the REST API, and the results are the REST answers as they are.
Signing in, registration, passwords, email confirmation and linking Microsoft or Google are not here: they need a
person at a browser, and an MCP client is already signed in with its token.
"""
import uuid
from dataclasses import dataclass, field
from typing import Callable


class ToolArgumentError(ValueError):
    """The arguments do not fit the tool. Shown to the model, so it can try again."""


@dataclass
class Call:
    method: str
    path: str
    query: dict = field(default_factory=dict)
    body: dict | None = None


@dataclass
class Tool:
    name: str
    title: str
    description: str
    properties: dict
    required: list
    to_call: Callable[[dict], Call]
    read_only: bool = False
    destructive: bool = False
    idempotent: bool = False

    def definition(self):
        return {
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "inputSchema": {
                "type": "object",
                "properties": self.properties,
                "required": self.required,
                "additionalProperties": False,
            },
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.read_only,
                "destructiveHint": self.destructive,
                "idempotentHint": self.idempotent,
                "openWorldHint": False,
            },
        }


def ident(args, key):
    """An id from the arguments, checked to be a UUID: ids are put into paths."""
    value = args.get(key)
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        raise ToolArgumentError(f"{key} must be an id (a UUID), as the other tools return them.")


def pick(args, *keys):
    """The keys that were given, null included: null means "none" (no assignee, no date)."""
    return {key: args[key] for key in keys if key in args}


# Schemas used by several tools
GROUP_ID = {"type": "string", "format": "uuid", "description": "The group's id, from list_groups."}
TASK_ID = {"type": "string", "format": "uuid", "description": "The task's id, from list_tasks."}
SUBTASK_ID = {"type": "string", "format": "uuid", "description": "The subtask's id, from the task's subtasks."}
TIME = {"type": "string", "format": "date-time", "description": "ISO 8601 with a time zone, e.g. 2026-12-24T18:00:00+01:00."}
NULLABLE_TIME = {"type": ["string", "null"], "format": "date-time", "description": TIME["description"]}
ASSIGNEE = {"type": ["string", "null"], "description": "A member's username (see list_members), or null for nobody."}
SERIES_ID = {
    "type": "string", "format": "uuid",
    "description": "For an occurrence of a recurring task: its seriesId, from list_tasks. Send occurrenceAt with it.",
}
OCCURRENCE_AT = {
    "type": "string",
    "description": "For an occurrence of a recurring task: its occurrenceAt, exactly as list_tasks gave it.",
}


def slot(args):
    """seriesId and occurrenceAt, which identify an occurrence of a recurring task."""
    given = pick(args, "seriesId", "occurrenceAt")
    if len(given) == 1:
        raise ToolArgumentError("Send seriesId and occurrenceAt together, or neither.")
    if given:
        given["seriesId"] = ident(args, "seriesId")
    return given


def group_path(args, rest=""):
    return f"/api/groups/{ident(args, 'groupId')}/{rest}"


def task_path(args, rest=""):
    return group_path(args, f"tasks/{ident(args, 'taskId')}/{rest}")


def list_tasks(args):
    query = pick(args, "start", "end")
    if args.get("includeOverdue"):
        query["overdue"] = "1"
    return Call("GET", group_path(args, "tasks/"), query=query)


def update_task(args):
    changes = pick(args, "status", "assignee", "dueDate")
    if not changes:
        raise ToolArgumentError("Send at least one of status, assignee and dueDate.")
    return Call("PATCH", task_path(args), body={**changes, **slot(args), **pick(args, "scope")})


def delete_task(args):
    return Call("DELETE", task_path(args), query={**slot(args), **pick(args, "scope")})


def update_subtask(args):
    changes = pick(args, "title", "done", "assignee")
    if not changes:
        raise ToolArgumentError("Send at least one of title, done and assignee.")
    return Call("PATCH", task_path(args, f"subtasks/{ident(args, 'subtaskId')}/"), body=changes)


TOOLS = [
    # Groups
    Tool(
        "list_groups", "List groups",
        "The groups you are a member of, with their ids. Every task belongs to a group.",
        {}, [], lambda a: Call("GET", "/api/groups/"), read_only=True,
    ),
    Tool(
        "create_group", "Create group",
        "Create a group with you as its only member.",
        {"name": {"type": "string", "description": "The group's name."}}, ["name"],
        lambda a: Call("POST", "/api/groups/", body=pick(a, "name")),
    ),
    Tool(
        "delete_group", "Delete group",
        "Delete a group with all its tasks. Only possible when you are its only member; otherwise leave it.",
        {"groupId": GROUP_ID}, ["groupId"],
        lambda a: Call("DELETE", group_path(a)), destructive=True,
    ),
    Tool(
        "leave_group", "Leave group",
        "Leave a group. Tasks you were responsible for in it get no assignee. The last member can not leave.",
        {"groupId": GROUP_ID}, ["groupId"],
        lambda a: Call("DELETE", group_path(a, "members/me/")), destructive=True,
    ),
    Tool(
        "list_members", "List members",
        "The usernames of a group's members. Only members can be assignees.",
        {"groupId": GROUP_ID}, ["groupId"],
        lambda a: Call("GET", group_path(a, "members/")), read_only=True,
    ),
    Tool(
        "add_member", "Add member",
        "Add a user to a group by username (not case sensitive). They are added at once, without accepting.",
        {"groupId": GROUP_ID, "username": {"type": "string"}}, ["groupId", "username"],
        lambda a: Call("POST", group_path(a, "members/"), body=pick(a, "username")), idempotent=True,
    ),
    # Tasks
    Tool(
        "list_tasks", "List tasks",
        "A group's tasks due between start and end (default: now and 30 days on; at most 366 days), recurring "
        "tasks expanded into occurrences, then the tasks without a due date. An occurrence has seriesId and "
        "occurrenceAt: pass both when changing it. Times are ISO 8601 with a time zone.",
        {
            "groupId": GROUP_ID, "start": TIME, "end": TIME,
            "includeOverdue": {
                "type": "boolean",
                "description": "Also one-off tasks that are not done and were due before start.",
            },
        },
        ["groupId"], list_tasks, read_only=True,
    ),
    Tool(
        "create_task", "Create task",
        "Create a task in a group. With repeat other than none it becomes a recurring task, and dueDate is the "
        "first occurrence (required then).",
        {
            "groupId": GROUP_ID,
            "title": {"type": "string", "maxLength": 200},
            "dueDate": TIME,
            "repeat": {"type": "string", "enum": ["none", "daily", "weekly", "monthly", "yearly"]},
            "assignee": ASSIGNEE,
        },
        ["groupId", "title"],
        lambda a: Call("POST", group_path(a, "tasks/"), body=pick(a, "title", "dueDate", "repeat", "assignee")),
    ),
    Tool(
        "update_task", "Update task",
        "Tick a task off or back (status), change who is responsible (assignee) or move its due date. Any member "
        "may change any task. For an occurrence of a recurring task send seriesId and occurrenceAt; its dueDate "
        "can be moved but not removed. scope says how far a change of an occurrence reaches: this (the default, "
        "only this one), future (this and later ones) or all.",
        {
            "groupId": GROUP_ID, "taskId": TASK_ID,
            "status": {"type": "string", "enum": ["todo", "done"]},
            "assignee": ASSIGNEE,
            "dueDate": {**NULLABLE_TIME, "description": TIME["description"] + " null removes the date."},
            "seriesId": SERIES_ID, "occurrenceAt": OCCURRENCE_AT,
            "scope": {"type": "string", "enum": ["this", "future", "all"]},
        },
        ["groupId", "taskId"], update_task,
    ),
    Tool(
        "delete_task", "Delete task",
        "Delete a task. For an occurrence of a recurring task send seriesId, occurrenceAt and scope: this, future "
        "(this and later ones) or all.",
        {
            "groupId": GROUP_ID, "taskId": TASK_ID, "seriesId": SERIES_ID, "occurrenceAt": OCCURRENCE_AT,
            "scope": {"type": "string", "enum": ["this", "future", "all"]},
        },
        ["groupId", "taskId"], delete_task, destructive=True,
    ),
    Tool(
        "make_task_recurring", "Make task recurring",
        "Make a one-off task that has a due date repeat every interval days or months. Its due date becomes the "
        "first occurrence, and it gets a new id (in the answer).",
        {
            "groupId": GROUP_ID, "taskId": TASK_ID,
            "interval": {"type": "integer", "minimum": 1},
            "unit": {"type": "string", "enum": ["days", "months"]},
            "endsAt": {**NULLABLE_TIME, "description": "No occurrence after this time. Omit or null: forever."},
        },
        ["groupId", "taskId", "interval", "unit"],
        lambda a: Call("POST", task_path(a, "repeat/"), body=pick(a, "interval", "unit", "endsAt")),
    ),
    Tool(
        "set_series_end", "Set end of recurring task",
        "Set when a recurring task ends (no occurrence after it), or null for never.",
        {"groupId": GROUP_ID, "seriesId": {**SERIES_ID, "description": "The seriesId, from list_tasks."},
         "endsAt": NULLABLE_TIME},
        ["groupId", "seriesId", "endsAt"],
        lambda a: Call("PATCH", group_path(a, f"series/{ident(a, 'seriesId')}/"), body=pick(a, "endsAt")),
        idempotent=True,
    ),
    # Subtasks
    Tool(
        "add_subtask", "Add subtask",
        "Add a step to a task, last. For an occurrence of a recurring task send seriesId and occurrenceAt: the "
        "subtask belongs to that occurrence only. Answers with the whole task.",
        {"groupId": GROUP_ID, "taskId": TASK_ID, "title": {"type": "string", "maxLength": 200},
         "seriesId": SERIES_ID, "occurrenceAt": OCCURRENCE_AT},
        ["groupId", "taskId", "title"],
        lambda a: Call("POST", task_path(a, "subtasks/"), body={**pick(a, "title"), **slot(a)}),
    ),
    Tool(
        "update_subtask", "Update subtask",
        "Rename a subtask, tick it off or back (done), or change who does it. Answers with the whole task.",
        {"groupId": GROUP_ID, "taskId": TASK_ID, "subtaskId": SUBTASK_ID,
         "title": {"type": "string", "maxLength": 200}, "done": {"type": "boolean"}, "assignee": ASSIGNEE},
        ["groupId", "taskId", "subtaskId"], update_subtask,
    ),
    Tool(
        "delete_subtask", "Delete subtask",
        "Delete a subtask. Answers with the whole task.",
        {"groupId": GROUP_ID, "taskId": TASK_ID, "subtaskId": SUBTASK_ID},
        ["groupId", "taskId", "subtaskId"],
        lambda a: Call("DELETE", task_path(a, f"subtasks/{ident(a, 'subtaskId')}/")), destructive=True,
    ),
    # Settings and account
    Tool(
        "get_settings", "Get settings",
        "Your settings: sessionLength, defaultView (month or flow), showDone and notifyByDefault.",
        {}, [], lambda a: Call("GET", "/api/settings/"), read_only=True,
    ),
    Tool(
        "update_settings", "Update settings",
        "Change your settings. sessionLength applies to all your sessions at once, this connection's too.",
        {
            "sessionLength": {"type": "string", "enum": ["12h", "1d", "7d", "30d"]},
            "defaultView": {"type": "string", "enum": ["month", "flow"]},
            "showDone": {"type": "boolean", "description": "Show done tasks in the flow view."},
            "notifyByDefault": {"type": "boolean"},
        },
        [],
        lambda a: Call("PATCH", "/api/settings/",
                       body=pick(a, "sessionLength", "defaultView", "showDone", "notifyByDefault")),
        idempotent=True,
    ),
    Tool(
        "get_account", "Get account",
        "Your username, email, an email change waiting for confirmation, and linked sign-in providers.",
        {}, [], lambda a: Call("GET", "/api/account/"), read_only=True,
    ),
    Tool(
        "update_account", "Update account",
        "Change your username or email. A new email is used only once the link mailed to it has been opened.",
        {"username": {"type": "string", "maxLength": 150}, "email": {"type": "string", "format": "email"}},
        [], lambda a: Call("PATCH", "/api/account/", body=pick(a, "username", "email")), idempotent=True,
    ),
]

BY_NAME = {tool.name: tool for tool in TOOLS}
