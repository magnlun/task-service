"""Recurring tasks are calculated on demand. A Task row is stored only when changed.

An occurrence of a series is identified by the series and its time (occurrence_at). Its id is made from those,
so it is the same before and after it is stored.
"""
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Prefetch, Q
from django.http import Http404

from .actor import acting_as
from .events import serialize_task
from .models import Subtask, Task, TaskGroup, TaskSeries

MAX_RANGE = timedelta(days=366)
MAX_INTERVAL_DAYS = 365
MAX_INTERVAL_MONTHS = 24

EDIT_SCOPES = ("this", "all", "future")
DELETE_SCOPES = ("this", "future", "all")


# --- Errors ---

class NotFound(Http404):
    """No such task or series, or not one the user may see. REST views answer 404 without catching it."""


class NeedsScope(ValueError):
    """Changing or deleting an occurrence of a series needs to know how far it reaches."""


class NeedsDate(ValueError):
    """A task needs a due date to become recurring."""


class EndsBeforeStart(ValueError):
    """The end of a series is before its first date."""


# --- Times and occurrences ---

def parse_time(value):
    parsed = value if isinstance(value, datetime) else datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("time zone required")
    return parsed.astimezone(timezone.utc)


def occurrence_id(series_id, at):
    """Same ID before and after the occurrence is stored."""
    return uuid.uuid5(series_id, at.astimezone(timezone.utc).isoformat())


def occurrence_times(series, start, end):
    if series.ends_at:
        end = min(end, series.ends_at)
    if end < start:
        return []
    return [at.astimezone(timezone.utc) for at in series.rule(after=start).between(start, end, inc=True)]


def virtual_task(series, at):
    """An unsaved Task with the series defaults."""
    return Task(
        id=occurrence_id(series.pk, at), series=series, occurrence_at=at, due_date=at,
        title=series.title, assignee=series.default_assignee,
    )


def find_slot(series_id, occurrence_at):
    series = TaskSeries.objects.filter(pk=uuid.UUID(series_id)).first()
    at = parse_time(occurrence_at)
    if series is None:
        raise NotFound
    # A stored occurrence stays valid even if the series rule has changed since
    if not series.occurrences.filter(occurrence_at=at).exists():
        if at not in occurrence_times(series, at, at):
            raise NotFound
    return series, at


def live_occurrence(series, at):
    """The stored occurrence at `at`, or None if it is only calculated. A cancelled one is not found."""
    stored = series.occurrences.filter(occurrence_at=at).first()
    if stored and stored.is_cancelled:
        raise NotFound
    return stored


def find_group_slot(group, task_id, series_id, occurrence_at, lock=False):
    """(series, time, stored occurrence or None) of an occurrence in the group, which must have this id.

    lock: lock the series first. Call inside transaction.atomic() then.
    """
    series, at = find_slot(series_id, occurrence_at)
    if series.group_id != group.pk or occurrence_id(series.pk, at) != task_id:
        raise NotFound
    if lock:
        series = TaskSeries.objects.select_for_update().get(pk=series.pk)
    return series, at, live_occurrence(series, at)


def one_off_tasks(group):
    """The group's tasks that are not occurrences. An occurrence is found through its series and time instead."""
    return Task.objects.filter(group=group, series__isnull=True)


def materialize(series, at, **changes):
    """Store a slot (if needed) with the changes applied. Saves and publishes once."""
    defaults = virtual_task(series, at)
    task, created = Task.objects.get_or_create(
        series=series,
        occurrence_at=at,
        defaults={
            "id": defaults.id, "title": defaults.title,
            "assignee_id": defaults.assignee_id, "due_date": at, **changes,
        },
    )
    if changes and not created:
        for name, value in changes.items():
            setattr(task, name, value)
        task.save()
    return task


def repeat_rule(interval: object, unit: object) -> str:
    """The rrule for "every <interval> days" or "every <interval> months". Raises ValueError if it makes no sense."""
    if isinstance(interval, bool) or not isinstance(interval, int):
        raise ValueError("interval must be a whole number")
    if unit == "days" and 1 <= interval <= MAX_INTERVAL_DAYS:
        if interval % 7 == 0:  # "every 7 days" is "every week", and is described like that
            return "FREQ=WEEKLY" if interval == 7 else f"FREQ=WEEKLY;INTERVAL={interval // 7}"
        return "FREQ=DAILY" if interval == 1 else f"FREQ=DAILY;INTERVAL={interval}"
    if unit == "months" and 1 <= interval <= MAX_INTERVAL_MONTHS:
        return "FREQ=MONTHLY" if interval == 1 else f"FREQ=MONTHLY;INTERVAL={interval}"
    raise ValueError(f"every {MAX_INTERVAL_DAYS} days or {MAX_INTERVAL_MONTHS} months at the most")


# --- Who sees what ---

def assigned_to(user):
    """Tasks that are the user's own: they are responsible for the task, or for one of its subtasks."""
    return Q(assignee=user) | Q(subtasks__assignee=user)


def is_member(user, group_id):
    return TaskGroup.objects.filter(pk=group_id, members=user).exists()


def can_view(user, task_id):
    return Task.objects.filter(assigned_to(user), pk=task_id).exists()


def can_view_occurrence(user, series, at):
    stored = series.occurrences.filter(occurrence_at=at).first()
    if stored and stored.subtasks.filter(assignee=user).exists():
        return True
    assignee_id = stored.assignee_id if stored else series.default_assignee_id
    return assignee_id == user.pk


# --- Listing ---

def list_tasks(user, start, end, group_id=None, include_overdue=False):
    """Tasks with due_date in [start, end], plus undated one-off tasks: the user's own, or all in a group.

    include_overdue (for a group): also the one-off tasks of the group that are not done and were due before start.
    """
    start, end = parse_time(start), parse_time(end)
    if not timedelta(0) <= end - start <= MAX_RANGE:
        raise ValueError("invalid range")

    if group_id is None:
        wanted = assigned_to(user)  # an occurrence with subtasks is stored, so this finds those too
        series_list = TaskSeries.objects.filter(default_assignee=user).select_related("default_assignee")
    else:
        group_id = uuid.UUID(group_id)
        if not is_member(user, group_id):
            raise NotFound
        wanted = Q(series__isnull=True, group=group_id) | Q(series__group=group_id)
        series_list = TaskSeries.objects.filter(group=group_id).select_related("default_assignee")

    # One-off tasks without a due date have no place on the calendar: always included
    in_range = Q(due_date__range=(start, end)) | Q(due_date__isnull=True, series__isnull=True)
    if include_overdue and group_id is not None:
        # A stored occurrence (one that has been changed, or was a one-off task) counts too, a calculated one does not
        in_range |= Q(due_date__lt=start, status=Task.Status.TODO)
    subtasks = Prefetch("subtasks", queryset=Subtask.objects.select_related("assignee"))
    tasks = list(Task.objects.select_related("series", "assignee").prefetch_related(subtasks).filter(
        wanted, in_range, is_cancelled=False
    ).distinct())  # a task with several of the user's subtasks is joined once for each

    # Every stored slot hides the calculated one, whoever it is assigned to now
    stored = set(Task.objects.filter(
        series__in=series_list, occurrence_at__range=(start, end)
    ).values_list("series_id", "occurrence_at"))

    for series in series_list:
        tasks += [
            virtual_task(series, at)
            for at in occurrence_times(series, start, end)
            if (series.pk, at) not in stored
        ]
    # Undated tasks last
    last = datetime.max.replace(tzinfo=timezone.utc)
    return [serialize_task(t) for t in sorted(tasks, key=lambda t: t.due_date or last)]


# --- Changing and deleting tasks ---

def update_group_task(group, task_id, changes, series_id=None, occurrence_at=None):
    """Any member can change a task in the group. Returns the saved task.

    changes: field names and values of the Task, such as {"status": "done", "assignee_id": 3, "due_date": at}.

    An occurrence of a series is identified by series and time; task_id must match it.
    """
    if series_id:
        series, at, _ = find_group_slot(group, task_id, series_id, occurrence_at)
        return materialize(series, at, **changes)

    task = one_off_tasks(group).filter(pk=task_id, is_cancelled=False).first()
    if task is None:
        raise NotFound
    for name, value in changes.items():
        setattr(task, name, value)
    task.save()  # post_save publishes the change
    return task


def update_occurrence(group, task_id, changes, series_id, occurrence_at, scope="this"):
    """Change assignee and/or due date of an occurrence, for "this" one, "all" in the series or "future" ones.

    Returns the occurrence as it is afterwards. Its id changes if the date moved for "all" or "future".
    "future" splits the series: the old one ends before the occurrence, a new one starts at it.
    Status is always for one occurrence, so it can not be combined with "all" or "future".
    """
    if scope not in EDIT_SCOPES:
        raise NeedsScope(f"Use one of: {', '.join(EDIT_SCOPES)}.")
    if scope == "this":
        return update_group_task(group, task_id, changes, series_id, occurrence_at)
    if "status" in changes:
        raise NeedsScope("Status is changed for one task at a time.")

    with transaction.atomic():
        series, at, stored = find_group_slot(group, task_id, series_id, occurrence_at, lock=True)
        moved_to = changes.get("due_date", at)
        if scope == "all" or at <= series.starts_at:
            return _edit_whole_series(series, at, changes, moved_to)
        return _split_series(series, at, stored, changes, moved_to - at)


def delete_group(group):
    """The group with its tasks and series. Call inside transaction.atomic()."""
    # Occurrences protect their series from deletion, so tasks go first
    Task.objects.filter(Q(group=group) | Q(series__group=group)).delete()
    group.series.all().delete()
    group.delete()


def leave_all_groups(user):
    """Before the account is deleted: groups with other members are left, and the user's own are deleted.
    Call inside transaction.atomic()."""
    groups = TaskGroup.objects.filter(members=user).order_by("pk").select_for_update(of=("self",))
    for group in groups:
        if group.members.exclude(pk=user.pk).exists():
            group.members.remove(user)  # tasks they were responsible for are unassigned (signals.py)
        else:
            delete_group(group)


def set_status(user, payload):
    """The user's own task (WebSocket). Payload: {"status"} plus {"task_id"} or {"series_id", "occurrence_at"}."""
    with acting_as(user):
        status = payload.get("status")
        if status not in Task.Status.values:
            raise ValueError("unknown status")

        if "series_id" in payload:
            series, at = find_slot(payload["series_id"], payload.get("occurrence_at"))
            if not can_view_occurrence(user, series, at):
                raise NotFound
            live_occurrence(series, at)
            return serialize_task(materialize(series, at, status=status))

        task = Task.objects.filter(pk=uuid.UUID(payload.get("task_id")), assignee=user, is_cancelled=False).first()
        if task is None:
            raise NotFound
        task.status = status
        task.save()  # post_save publishes task.updated
        return serialize_task(task)


def delete_task(group, task_id, series_id=None, occurrence_at=None, scope=None):
    """Delete a task of the group.

    A one-off task is deleted. For an occurrence of a series, scope says how far it reaches:
    "this" only that one (it is cancelled), "future" it and all after it (the series ends before it),
    "all" the whole series. Raises NotFound, NeedsScope.
    """
    if not series_id:
        task = one_off_tasks(group).filter(pk=task_id).first()
        if task is None:
            raise NotFound
        task.delete()
        return
    if scope not in DELETE_SCOPES:
        raise NeedsScope(f"Use one of: {', '.join(DELETE_SCOPES)}.")
    with transaction.atomic():
        series, at, _ = find_group_slot(group, task_id, series_id, occurrence_at, lock=True)
        if scope == "this":
            materialize(series, at, is_cancelled=True)
        elif scope == "all" or at <= series.starts_at:  # nothing is left before the first one
            _delete_series(series)
        else:
            _end_before(series, at)


# --- Series ---

def set_series_end(group, series_id, ends_at):
    """Set (or, with None, remove) the end of a recurring series of the group. Returns the series.

    Occurrences after the end disappear by themselves. The ones that were stored because somebody changed them,
    and are not done, are removed. Done ones stay, as history. Raises NotFound or EndsBeforeStart.
    """
    with transaction.atomic():
        series = TaskSeries.objects.select_for_update().filter(pk=series_id, group=group).first()
        if series is None:
            raise NotFound
        if ends_at is not None and ends_at < series.starts_at:
            raise EndsBeforeStart("The end is before the first date.")
        series.ends_at = ends_at
        series.save()
        if ends_at is not None:
            series.occurrences.filter(occurrence_at__gt=ends_at, status=Task.Status.TODO).delete()
    return series


def make_recurring(group, task_id, rrule, ends_at=None):
    """Turn a one-off task of the group into the first occurrence of a new recurring series.

    The task needs a due date, which is the first date. It keeps its title, assignee and status. Its row is
    replaced by the stored first occurrence, because an occurrence has an id that comes from its series and time.
    ends_at: the last moment an occurrence may be at, or None for no end.
    Returns (series, first occurrence). Raises NotFound, NeedsDate (a task without a date) or EndsBeforeStart.
    """
    with transaction.atomic():
        task = one_off_tasks(group).select_for_update().filter(pk=task_id, is_cancelled=False).first()
        if task is None:
            raise NotFound
        if task.due_date is None:
            raise NeedsDate("needs a date")
        first_at = task.due_date.replace(microsecond=0)  # a rule has whole seconds
        if ends_at is not None and ends_at < first_at:
            raise EndsBeforeStart("The end is before the first date.")
        series = TaskSeries(
            title=task.title, group=group, default_assignee=task.assignee, rrule=rrule, starts_at=first_at,
            ends_at=ends_at,
        )
        try:
            series.full_clean()
        except DjangoValidationError as error:
            raise ValueError("; ".join(error.messages))
        series.save()
        first = materialize(series, first_at, status=task.status)
        task.subtasks.update(task=first)  # before the delete, which would take them along
        task.delete()
    return series, first


def _edit_whole_series(series, at, changes, moved_to):
    if "assignee_id" in changes:
        series.default_assignee_id = changes["assignee_id"]
        series.occurrences.filter(status=Task.Status.TODO).update(assignee_id=changes["assignee_id"])
    # Measured on the local clock, not in UTC: a move across a daylight saving change is otherwise an hour off
    # for the occurrences on the other side of it. A rule has whole seconds.
    delta = _wall(series, moved_to) - _wall(series, at)
    delta -= timedelta(microseconds=delta.microseconds)
    if delta:
        series.starts_at = _shift(series, series.starts_at, delta)
        if series.ends_at and series.ends_at < series.starts_at:
            raise EndsBeforeStart("The series would end before it starts.")
        # An occurrence's id and slot come from its time, so stored ones are stored again at the new time
        rows = list(series.occurrences.all().values(
            "title", "assignee_id", "status", "is_cancelled", "occurrence_at", "due_date"))
        steps = {task.occurrence_at: _subtask_rows(task) for task in series.occurrences.all()}
        series.occurrences.all().delete()
        series.save()
        for row in rows:
            new_at = _shift(series, row["occurrence_at"], delta)
            task = Task.objects.create(
                id=occurrence_id(series.pk, new_at), series=series, occurrence_at=new_at,
                title=row["title"], assignee_id=row["assignee_id"], status=row["status"],
                is_cancelled=row["is_cancelled"],
                due_date=_shift(series, row["due_date"], delta) if row["due_date"] else new_at,
            )
            _restore_subtasks(task, steps[row["occurrence_at"]])
    else:
        series.save()
    now_at = _shift(series, at, delta)
    return series.occurrences.filter(occurrence_at=now_at).first() or virtual_task(series, now_at)


def _split_series(series, at, stored, changes, delta):
    new_at = at + delta
    new_series = TaskSeries(
        title=series.title, group=series.group, rrule=series.rrule, timezone=series.timezone,
        default_assignee_id=changes.get("assignee_id", series.default_assignee_id),
        starts_at=new_at, ends_at=series.ends_at,
    )
    if new_series.ends_at and new_series.ends_at < new_at:
        raise EndsBeforeStart("The series would end before it starts.")
    carried = {"assignee_id": changes["assignee_id"] if "assignee_id" in changes else (
        stored.assignee_id if stored else series.default_assignee_id)}
    steps = []
    if stored:
        carried["status"] = stored.status
        carried["title"] = stored.title
        steps = _subtask_rows(stored)
        stored.delete()  # the edited occurrence moves to the new series
    _end_before(series, at)
    new_series.save()
    task = materialize(new_series, new_at, **carried)
    _restore_subtasks(task, steps)
    return task


def _end_before(series, at):
    """Nothing from `at` on: the series ends just before it. Stored occurrences from then on go, unless done."""
    series.ends_at = at - timedelta(seconds=1)
    series.save()
    series.occurrences.filter(occurrence_at__gte=at, status=Task.Status.TODO).delete()


def _delete_series(series):
    series.occurrences.all().delete()  # they are protected: the series can not go while they exist
    series.delete()


def _wall(series, at):
    """The series' local clock time of `at`, without a time zone."""
    return at.astimezone(ZoneInfo(series.timezone)).replace(tzinfo=None)


def _shift(series, at, delta):
    """`at` moved by delta on the series' local clock, as the rule counts, back in UTC.
    So 09:00 stays 09:00 on both sides of a daylight saving change."""
    return (_wall(series, at) + delta).replace(tzinfo=ZoneInfo(series.timezone)).astimezone(timezone.utc)


def _subtask_rows(task):
    """What is needed to give another task the same subtasks, for when a task is stored again under a new id."""
    return list(task.subtasks.values("title", "done", "position", "assignee_id"))


def _restore_subtasks(task, rows):
    Subtask.objects.bulk_create([Subtask(task=task, **row) for row in rows])
