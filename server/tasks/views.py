import logging
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, permissions, serializers
from rest_framework.exceptions import APIException, NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from realtime.casing import from_wire, to_wire
from realtime.push import send_to_user

from . import services
from .actor import ActorMixin
from .events import serialize_series, serialize_task
from .models import Task, TaskGroup, TaskSeries

User = get_user_model()
logger = logging.getLogger(__name__)

REPEAT_RULES = {
    "daily": "FREQ=DAILY",
    "weekly": "FREQ=WEEKLY",
    "monthly": "FREQ=MONTHLY",
    "yearly": "FREQ=YEARLY",
}


class Conflict(APIException):
    status_code = 409
    default_detail = "Conflict"
    default_code = "conflict"


def member_group(user, group_id, lock=False):
    """The group, if the user is a member. Otherwise 404, so groups stay invisible."""
    groups = TaskGroup.objects.filter(pk=group_id, members=user)
    if lock:  # call inside transaction.atomic()
        groups = groups.select_for_update(of=("self",))
    group = groups.first()
    if group is None:
        raise NotFound()
    return group


def json_object(request):
    if not isinstance(request.data, dict):
        raise ValidationError("Expected a JSON object")
    return from_wire(dict(request.data.items()))


class TaskGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = TaskGroup
        fields = ["id", "name"]


class TaskGroupList(ActorMixin, generics.ListCreateAPIView):
    """GET: your groups. POST {"name"}: create a group with you as member."""

    serializer_class = TaskGroupSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return TaskGroup.objects.filter(members=self.request.user).order_by("name")

    def perform_create(self, serializer):
        serializer.save().members.add(self.request.user)


class GroupDetail(ActorMixin, APIView):
    """DELETE /api/groups/<id>/ - only the last remaining member can delete a group."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, group_id):
        with transaction.atomic():
            group = member_group(request.user, group_id, lock=True)
            if group.members.count() > 1:
                raise Conflict("The group has other members. Leave it instead of deleting it.")
            # Occurrences protect their series from deletion, so tasks go first
            Task.objects.filter(Q(group=group) | Q(series__group=group)).delete()
            group.series.all().delete()
            group.delete()
        return Response(status=204)


class AddMemberThrottle(UserRateThrottle):
    scope = "add_member"  # limits adding people at random, and probing which usernames exist


class GroupMembers(ActorMixin, APIView):
    """GET: the members. POST {"username"}: add a member right away. The username is not case sensitive."""

    permission_classes = [permissions.IsAuthenticated]

    def get_throttles(self):
        return [AddMemberThrottle()] if self.request.method == "POST" else []

    def get(self, request, group_id):
        group = member_group(request.user, group_id)
        usernames = group.members.order_by("username").values_list("username", flat=True)
        return Response({"members": [{"username": name} for name in usernames]})

    def post(self, request, group_id):
        group = member_group(request.user, group_id)
        username = json_object(request).get("username")
        if not isinstance(username, str) or not username.strip():
            raise ValidationError({"username": ["This field is required."]})
        # Not an account that has not been confirmed: it can not log in, and may be someone else's address
        user = User.objects.filter(username__iexact=username.strip(), is_active=True, email_confirmed=True).first()
        if user is None:
            raise NotFound("No such user.")
        if group.members.filter(pk=user.pk).exists():
            return Response({"username": user.username, "alreadyMember": True})
        group.members.add(user)
        try:  # tell the invited user's open apps
            send_to_user(user.pk, "group.invited", {
                "group_id": str(group.pk), "name": group.name, "invited_by": request.user.username,
            })
        except Exception:
            logger.exception("Could not push the invitation")
        return Response({"username": user.username, "alreadyMember": False}, status=201)


class LeaveGroup(ActorMixin, APIView):
    """DELETE /api/groups/<id>/members/me/ - the last member cannot leave."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, group_id):
        with transaction.atomic():
            group = member_group(request.user, group_id, lock=True)
            if group.members.count() <= 1:
                raise Conflict("You are the last member. Delete the group instead.")
            group.members.remove(request.user)  # tasks they were responsible for are unassigned (signals.py)
        return Response(status=204)


class GroupTaskDetail(ActorMixin, APIView):
    """PATCH /api/groups/<id>/tasks/<task id>/ with any of:
    {"status": "todo" | "done", "assignee": <username of a member> | null, "dueDate": <ISO 8601 with time zone> | null}

    Any member of the group may change any task in it. For an occurrence of a recurring
    task, also send seriesId and occurrenceAt (both are in the task list). Then the change
    is for that occurrence only, and its dueDate can be moved but not removed.
    """

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, group_id, task_id):
        group = member_group(request.user, group_id)
        data = json_object(request)
        changes = {}
        if "status" in data:
            if data["status"] not in Task.Status.values:
                raise ValidationError({"status": [f"Use one of: {', '.join(Task.Status.values)}."]})
            changes["status"] = data["status"]
        if "assignee" in data:
            username = data["assignee"]
            if username is None:
                changes["assignee_id"] = None
            else:
                member = group.members.filter(username=username).first() if isinstance(username, str) else None
                if member is None:
                    raise ValidationError({"assignee": ["Must be a member of the group."]})
                changes["assignee_id"] = member.pk
        if "due_date" in data:
            if data["due_date"] is None:
                if data.get("series_id"):
                    raise ValidationError({"dueDate": ["An occurrence of a recurring task needs a date."]})
                changes["due_date"] = None
            else:
                try:
                    changes["due_date"] = services.parse_time(data["due_date"])
                except (TypeError, ValueError, OverflowError):
                    raise ValidationError({"dueDate": ["Use an ISO 8601 time with a time zone."]})
        if not changes:
            raise ValidationError("Send at least one of status, assignee and dueDate.")
        scope = data.get("scope", "this")
        if scope != "this" and not data.get("series_id"):
            raise ValidationError({"scope": ["Only for an occurrence of a recurring task."]})
        try:
            task = services.update_occurrence(
                group, task_id, changes, data.get("series_id"), data.get("occurrence_at"), scope
            ) if data.get("series_id") else services.update_group_task(group, task_id, changes)
        except services.NotFound:
            raise NotFound()
        except services.NeedsScope as error:
            raise ValidationError({"scope": [str(error)]})
        except services.EndsBeforeStart:
            raise ValidationError({"dueDate": ["The series would end before it starts."]})
        except (TypeError, ValueError, AttributeError, OverflowError):
            raise ValidationError("seriesId and occurrenceAt must be a series ID and an ISO 8601 time")
        return Response(to_wire(serialize_task(task)))

    def delete(self, request, group_id, task_id):
        group = member_group(request.user, group_id)
        query = request.query_params
        try:
            services.delete_task(
                group, task_id, query.get("seriesId"), query.get("occurrenceAt"), query.get("scope")
            )
        except services.NotFound:
            raise NotFound()
        except services.NeedsScope as error:
            raise ValidationError({"scope": [str(error)]})
        except (TypeError, ValueError, AttributeError, OverflowError):
            raise ValidationError("seriesId and occurrenceAt must be a series ID and an ISO 8601 time")
        return Response(status=204)


class GroupTaskList(ActorMixin, APIView):
    """GET /api/groups/<id>/tasks/?start=&end=

    Recurring tasks are expanded into occurrences inside the window. start and end are
    ISO 8601 with time zone; default: now and 30 days on. At most 366 days.
    One-off tasks without a due date are always included, last in the list.
    overdue=1 also includes one-off tasks that are not done and were due before start.

    POST {"title", "dueDate"?, "repeat"?, "assignee"?} creates a task, or a recurring
    series if repeat is daily, weekly, monthly or yearly (then dueDate is the first one).
    assignee is a member's username. Omitted or null = nobody is responsible.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id):
        params = request.query_params
        try:
            start = services.parse_time(params["start"]) if "start" in params else timezone.now()
            end = services.parse_time(params["end"]) if "end" in params else start + timedelta(days=30)
            overdue = params.get("overdue") in ("1", "true")
            tasks = services.list_tasks(request.user, start, end, str(group_id), include_overdue=overdue)
        except services.NotFound:
            raise NotFound()
        except ValueError:
            raise ValidationError("start and end must be ISO 8601 with time zone, at most 366 days apart")
        return Response(to_wire({"start": start.isoformat(), "end": end.isoformat(), "tasks": tasks}))

    def post(self, request, group_id):
        group = member_group(request.user, group_id)
        data = json_object(request)

        title = data.get("title")
        if not isinstance(title, str) or not title.strip() or len(title.strip()) > 200:
            raise ValidationError({"title": ["Enter a title of at most 200 characters."]})
        title = title.strip()

        repeat = data.get("repeat") or "none"
        if repeat != "none" and repeat not in REPEAT_RULES:
            raise ValidationError({"repeat": ["Use none, daily, weekly, monthly or yearly."]})

        due = None
        if data.get("due_date"):
            try:
                due = services.parse_time(data["due_date"])
            except (TypeError, ValueError):
                raise ValidationError({"dueDate": ["Use ISO 8601 with time zone."]})
        if repeat != "none" and due is None:
            raise ValidationError({"dueDate": ["A recurring task needs a first date."]})

        assignee = None  # nobody, unless a member is named
        username = data.get("assignee")
        if username:
            assignee = group.members.filter(username=username).first()
            if assignee is None:
                raise ValidationError({"assignee": ["Must be a member of the group."]})

        with transaction.atomic():
            if repeat == "none":
                task = Task.objects.create(title=title, group=group, assignee=assignee, due_date=due)
                result = {"task": serialize_task(task), "series": None}
            else:
                series = TaskSeries(
                    title=title, group=group, default_assignee=assignee,
                    rrule=REPEAT_RULES[repeat], starts_at=due,
                )
                try:
                    series.full_clean()
                except DjangoValidationError as error:
                    raise ValidationError(error.messages)
                series.save()
                result = {"task": None, "series": serialize_series(series)}
        return Response(to_wire(result), status=201)


def parse_end(data):
    """endsAt of a request: an aware datetime, or None if it is missing or null."""
    if data.get("ends_at") is None:
        return None
    try:
        return services.parse_time(data["ends_at"])
    except (TypeError, ValueError, OverflowError):
        raise ValidationError({"endsAt": ["Use an ISO 8601 time with a time zone."]})


class GroupSeriesDetail(ActorMixin, APIView):
    """PATCH /api/groups/<id>/series/<series id>/ {"endsAt": <ISO 8601 with time zone> | null}

    Sets or removes the end of a recurring task: no occurrence is after it. Any member of the group may.
    """

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, group_id, series_id):
        group = member_group(request.user, group_id)
        data = json_object(request)
        if "ends_at" not in data:
            raise ValidationError({"endsAt": ["Send endsAt, a time or null."]})
        try:
            series = services.set_series_end(group, series_id, parse_end(data))
        except services.NotFound:
            raise NotFound()
        except services.EndsBeforeStart:
            raise ValidationError({"endsAt": ["The end can not be before the first date."]})
        return Response(to_wire(serialize_series(series)))


class GroupTaskRepeat(ActorMixin, APIView):
    """POST /api/groups/<id>/tasks/<task id>/repeat/ {"interval": 7, "unit": "days" | "months"}

    Makes a one-off task with a due date recurring. The due date is the first one. The answer is
    {"task": <the first occurrence>, "series": ...}. The task gets a new id, since an occurrence's id is
    made from its series and time. Other members are told by task.deleted and series.created.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, group_id, task_id):
        group = member_group(request.user, group_id)
        data = json_object(request)
        try:
            rrule = services.repeat_rule(data.get("interval"), data.get("unit"))
        except ValueError as error:
            raise ValidationError({"interval": [str(error)]})
        ends_at = parse_end(data)
        try:
            series, first = services.make_recurring(group, task_id, rrule, ends_at)
        except services.NotFound:
            raise NotFound()
        except services.NeedsDate:
            raise ValidationError({"dueDate": ["A recurring task needs a first date."]})
        except services.EndsBeforeStart:
            raise ValidationError({"endsAt": ["The end can not be before the first date."]})
        return Response(to_wire({"task": serialize_task(first), "series": serialize_series(series)}), status=201)


def subtask_title(data):
    title = data.get("title")
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 200:
        raise ValidationError({"title": ["Enter a title of at most 200 characters."]})
    return title.strip()


class GroupSubtaskList(ActorMixin, APIView):
    """POST /api/groups/<id>/tasks/<task id>/subtasks/ {"title"} adds a subtask last. The answer is the task.

    For an occurrence of a recurring task, also send seriesId and occurrenceAt. The occurrence is then stored,
    and keeps its id. Subtasks belong to that one occurrence, not to the series. Any member of the group may.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, group_id, task_id):
        group = member_group(request.user, group_id)
        data = json_object(request)
        title = subtask_title(data)
        try:
            task = services.add_subtask(group, task_id, title, data.get("series_id"), data.get("occurrence_at"))
        except services.NotFound:
            raise NotFound()
        except services.TooManySubtasks as error:
            raise ValidationError({"title": [str(error)]})
        except (TypeError, ValueError, AttributeError, OverflowError):
            raise ValidationError("seriesId and occurrenceAt must be a series ID and an ISO 8601 time")
        return Response(to_wire(serialize_task(task)), status=201)


class GroupSubtaskDetail(ActorMixin, APIView):
    """PATCH /api/groups/<id>/tasks/<task id>/subtasks/<subtask id>/ with any of
    {"title", "done": true | false, "assignee": <username of a member> | null}.
    DELETE removes it. Both answer with the task.
    """

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, group_id, task_id, subtask_id):
        group = member_group(request.user, group_id)
        data = json_object(request)
        changes = {}
        if "title" in data:
            changes["title"] = subtask_title(data)
        if "done" in data:
            if not isinstance(data["done"], bool):
                raise ValidationError({"done": ["Use true or false."]})
            changes["done"] = data["done"]
        if "assignee" in data:
            username = data["assignee"]
            if username is None:
                changes["assignee_id"] = None
            else:
                member = group.members.filter(username=username).first() if isinstance(username, str) else None
                if member is None:
                    raise ValidationError({"assignee": ["Must be a member of the group."]})
                changes["assignee_id"] = member.pk
        if not changes:
            raise ValidationError("Send at least one of title, done and assignee.")
        try:
            task = services.update_subtask(group, task_id, subtask_id, changes)
        except services.NotFound:
            raise NotFound()
        return Response(to_wire(serialize_task(task)))

    def delete(self, request, group_id, task_id, subtask_id):
        group = member_group(request.user, group_id)
        try:
            task = services.delete_subtask(group, task_id, subtask_id)
        except services.NotFound:
            raise NotFound()
        return Response(to_wire(serialize_task(task)))
