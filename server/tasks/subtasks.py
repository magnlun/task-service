"""Subtasks: the steps of a task, in a group. Only a stored task has them, so a calculated occurrence is stored
when it gets its first one. Every change is published as a change of the task, which carries its subtasks."""
from django.db import transaction
from django.db.models import Max, Q

from .models import Subtask, Task
from .services import NotFound, find_group_slot, materialize, one_off_tasks


class TooManySubtasks(ValueError):
    """A task has as many subtasks as it may have."""


def add_subtask(group, task_id, title, series_id=None, occurrence_at=None):
    """Add a subtask last in a task of the group. Returns the task. Raises NotFound, TooManySubtasks."""
    with transaction.atomic():
        if series_id:
            series, at, stored = find_group_slot(group, task_id, series_id, occurrence_at, lock=True)
            task_id = (stored or materialize(series, at)).pk
        elif not one_off_tasks(group).filter(pk=task_id, is_cancelled=False).exists():
            raise NotFound
        task = _locked_task(task_id)
        if task.subtasks.count() >= Subtask.MAX_PER_TASK:
            raise TooManySubtasks(f"A task can have at most {Subtask.MAX_PER_TASK} subtasks.")
        last = task.subtasks.aggregate(last=Max("position"))["last"]
        Subtask.objects.create(task=task, title=title, position=0 if last is None else last + 1)
        _publish(task)
    return task


def update_subtask(group, task_id, subtask_id, changes):
    """changes: title, done and/or assignee_id (a member of the group, or None). Returns the task."""
    with transaction.atomic():
        subtask = _group_subtask(group, task_id, subtask_id)
        for name, value in changes.items():
            setattr(subtask, name, value)
        subtask.save()
        task = _locked_task(task_id)
        _publish(task)
    return task


def delete_subtask(group, task_id, subtask_id):
    """Returns the task."""
    with transaction.atomic():
        _group_subtask(group, task_id, subtask_id).delete()
        task = _locked_task(task_id)
        _publish(task)
    return task


def _group_subtask(group, task_id, subtask_id):
    """A subtask of a task of the group that is not cancelled."""
    subtask = Subtask.objects.filter(
        Q(task__group=group, task__series__isnull=True) | Q(task__series__group=group),
        pk=subtask_id, task_id=task_id, task__is_cancelled=False,
    ).first()
    if subtask is None:
        raise NotFound
    return subtask


def _locked_task(task_id):
    """Call inside transaction.atomic(). Locks the task only: Postgres can not lock the optional series and assignee."""
    return Task.objects.select_for_update(of=("self",)).select_related("series", "assignee").get(pk=task_id)


def _publish(task):
    """Tell everyone the task changed: post_save publishes it, subtasks included."""
    task.save(update_fields=["updated_at"])
