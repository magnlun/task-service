"""Recurring tasks are calculated on demand. A Task row is stored only when changed."""
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Max, Prefetch, Q

from .actor import acting_as
from .events import serialize_task
from .models import Subtask, Task, TaskGroup, TaskSeries

MAX_RANGE = timedelta(days=366)
MAX_INTERVAL_DAYS = 365
MAX_INTERVAL_MONTHS = 24


class NeedsScope(ValueError):
    """Changing or deleting an occurrence of a series needs to know how far it reaches."""


EDIT_SCOPES = ("this", "all", "future")
DELETE_SCOPES = ("this", "future", "all")


def _locked_slot(group, task_id, series_id, occurrence_at):
    """The locked series and the time of the occurrence, which must be in the group and have this id."""
    series, at = find_slot(series_id, occurrence_at)
    if series.group_id != group.pk or occurrence_id(series.pk, at) != task_id:
        raise NotFound
    series = TaskSeries.objects.select_for_update().get(pk=series.pk)
    stored = series.occurrences.filter(occurrence_at=at).first()
    if stored and stored.is_cancelled:
        raise NotFound
    return series, at, stored


def _end_before(series, at):
    """Nothing from `at` on: the series ends just before it. Stored occurrences from then on go, unless done."""
    series.ends_at = at - timedelta(seconds=1)
    series.save()
    series.occurrences.filter(occurrence_at__gte=at, status=Task.Status.TODO).delete()


def _delete_series(series):
    series.occurrences.all().delete()  # they are protected: the series can not go while they exist
    series.delete()


def delete_task(group, task_id, series_id=None, occurrence_at=None, scope=None):
    """Delete a task of the group.

    A one-off task is deleted. For an occurrence of a series, scope says how far it reaches:
    "this" only that one (it is cancelled), "future" it and all after it (the series ends before it),
    "all" the whole series. Raises NotFound, NeedsScope.
    """
    if not series_id:
        task = Task.objects.filter(group=group, series__isnull=True, pk=task_id).first()
        if task is None:
            raise NotFound
        task.delete()
        return
    if scope not in DELETE_SCOPES:
        raise NeedsScope(f"Use one of: {', '.join(DELETE_SCOPES)}.")
    with transaction.atomic():
        series, at, _ = _locked_slot(group, task_id, series_id, occurrence_at)
        if scope == "this":
            materialize(series, at, is_cancelled=True)
        elif scope == "all" or at <= series.starts_at:  # nothing is left before the first one
            _delete_series(series)
        else:
            _end_before(series, at)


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
        series, at, stored = _locked_slot(group, task_id, series_id, occurrence_at)
        moved_to = changes.get("due_date", at)
        if scope == "all" or at <= series.starts_at:
            return _edit_whole_series(series, at, changes, moved_to)
        return _split_series(series, at, stored, changes, moved_to - at)


def _wall(series, at):
    """The series' local clock time of `at`, without a time zone."""
    return at.astimezone(ZoneInfo(series.timezone)).replace(tzinfo=None)


def _shift(series, at, delta):
    """`at` moved by delta on the series' local clock, as the rule counts, back in UTC.
    So 09:00 stays 09:00 on both sides of a daylight saving change."""
    return (_wall(series, at) + delta).replace(tzinfo=ZoneInfo(series.timezone)).astimezone(timezone.utc)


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


def _subtask_rows(task):
    """What is needed to give another task the same subtasks, for when a task is stored again under a new id."""
    return list(task.subtasks.values("title", "done", "position", "assignee_id"))


def _restore_subtasks(task, rows):
    Subtask.objects.bulk_create([Subtask(task=task, **row) for row in rows])


class NotFound(Exception):
    pass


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


def assigned_to(user):
    """Tasks that are the user's own: they are responsible for the task, or for one of its subtasks."""
    return Q(assignee=user) | Q(subtasks__assignee=user)


def can_view(user, task_id):
    return Task.objects.filter(assigned_to(user), pk=task_id).exists()


def can_view_occurrence(user, series, at):
    stored = series.occurrences.filter(occurrence_at=at).first()
    if stored and stored.subtasks.filter(assignee=user).exists():
        return True
    assignee_id = stored.assignee_id if stored else series.default_assignee_id
    return assignee_id == user.pk


def is_member(user, group_id):
    return TaskGroup.objects.filter(pk=group_id, members=user).exists()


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


def update_group_task(group, task_id, changes, series_id=None, occurrence_at=None):
    """Any member can change a task in the group. Returns the saved task.

    changes: field names and values of the Task, such as {"status": "done", "assignee_id": 3, "due_date": at}.

    An occurrence of a series is identified by series and time; task_id must match it.
    """
    if series_id:
        series, at = find_slot(series_id, occurrence_at)
        if series.group_id != group.pk or occurrence_id(series.pk, at) != task_id:
            raise NotFound
        existing = series.occurrences.filter(occurrence_at=at).first()
        if existing and existing.is_cancelled:
            raise NotFound
        return materialize(series, at, **changes)

    # Only one-off tasks here: an occurrence is changed through its series and time (above)
    task = Task.objects.filter(group=group, series__isnull=True, pk=task_id, is_cancelled=False).first()
    if task is None:
        raise NotFound
    for name, value in changes.items():
        setattr(task, name, value)
    task.save()  # post_save publishes the change
    return task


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


def set_status(user, payload):
    """Payload: {"status"} plus {"task_id"} or {"series_id", "occurrence_at"}."""
    with acting_as(user):
        return _set_status(user, payload)


def _set_status(user, payload):
    status = payload.get("status")
    if status not in Task.Status.values:
        raise ValueError("unknown status")

    if "series_id" in payload:
        series, at = find_slot(payload["series_id"], payload.get("occurrence_at"))
        if not can_view_occurrence(user, series, at):
            raise NotFound
        existing = series.occurrences.filter(occurrence_at=at).first()
        if existing and existing.is_cancelled:
            raise NotFound
        return serialize_task(materialize(series, at, status=status))
    else:
        task = Task.objects.filter(pk=uuid.UUID(payload.get("task_id")), assignee=user).first()
        if task is None:
            raise NotFound
    if task.is_cancelled:
        raise NotFound

    task.status = status
    task.save()  # post_save publishes task.updated
    return serialize_task(task)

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


def make_recurring(group, task_id, rrule, ends_at=None):
    """Turn a one-off task of the group into the first occurrence of a new recurring series.

    The task needs a due date, which is the first date. It keeps its title, assignee and status. Its row is
    replaced by the stored first occurrence, because an occurrence has an id that comes from its series and time.
    ends_at: the last moment an occurrence may be at, or None for no end.
    Returns (series, first occurrence). Raises NotFound, NeedsDate (a task without a date) or EndsBeforeStart.
    """
    with transaction.atomic():
        task = Task.objects.select_for_update().filter(
            pk=task_id, group=group, series__isnull=True, is_cancelled=False
        ).first()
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

class NeedsDate(ValueError):
    """A task needs a due date to become recurring."""


class EndsBeforeStart(ValueError):
    """The end of a series is before its first date."""


class TooManySubtasks(ValueError):
    """A task has as many subtasks as it may have."""


def _stored_group_task(group, task_id, series_id=None, occurrence_at=None):
    """The task of the group, locked. A calculated occurrence is stored first. Call inside transaction.atomic()."""
    if series_id:
        series, at, stored = _locked_slot(group, task_id, series_id, occurrence_at)
        task = stored or materialize(series, at)
    else:
        task = Task.objects.filter(group=group, series__isnull=True, pk=task_id, is_cancelled=False).first()
        if task is None:
            raise NotFound
    return Task.objects.select_for_update().select_related("series", "assignee").get(pk=task.pk)


def _touch(task):
    """Tell everyone the task changed: post_save publishes it, subtasks included."""
    task.save(update_fields=["updated_at"])


def add_subtask(group, task_id, title, series_id=None, occurrence_at=None):
    """Add a subtask last in a task of the group. Returns the task. Raises NotFound, TooManySubtasks."""
    with transaction.atomic():
        task = _stored_group_task(group, task_id, series_id, occurrence_at)
        if task.subtasks.count() >= Subtask.MAX_PER_TASK:
            raise TooManySubtasks(f"A task can have at most {Subtask.MAX_PER_TASK} subtasks.")
        last = task.subtasks.aggregate(last=Max("position"))["last"]
        Subtask.objects.create(task=task, title=title, position=0 if last is None else last + 1)
        _touch(task)
    return task


def _group_subtask(group, task_id, subtask_id):
    """A subtask of a task of the group that is not cancelled. Only stored tasks have subtasks."""
    subtask = Subtask.objects.filter(
        Q(task__group=group, task__series__isnull=True) | Q(task__series__group=group),
        pk=subtask_id, task_id=task_id, task__is_cancelled=False,
    ).first()
    if subtask is None:
        raise NotFound
    return subtask


def update_subtask(group, task_id, subtask_id, changes):
    """changes: title, done and/or assignee_id (a member of the group, or None). Returns the task."""
    with transaction.atomic():
        subtask = _group_subtask(group, task_id, subtask_id)
        for name, value in changes.items():
            setattr(subtask, name, value)
        subtask.save()
        task = Task.objects.select_for_update().select_related("series", "assignee").get(pk=task_id)
        _touch(task)
    return task


def delete_subtask(group, task_id, subtask_id):
    """Returns the task."""
    with transaction.atomic():
        _group_subtask(group, task_id, subtask_id).delete()
        task = Task.objects.select_for_update().select_related("series", "assignee").get(pk=task_id)
        _touch(task)
    return task
