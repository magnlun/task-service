from django.db import transaction
from django.db.models import Q
from django.db.models.signals import m2m_changed, post_delete, post_save, pre_delete, pre_save
from django.dispatch import receiver

from realtime.push import send_to_user
from realtime.webpush import push_group_event

from .actor import current_actor
from .events import publish_task, publish_to_group, publish_to_members, serialize_series, serialize_task
from .models import Subtask, Task, TaskGroup, TaskSeries


def notify(group_id, event, data):
    # data is built now: after a delete the instance loses its primary key
    actor = current_actor()  # read now: the commit may happen after the request is over
    if group_id:
        transaction.on_commit(lambda: publish_to_group(group_id, event, data, actor))
        transaction.on_commit(lambda: push_group_event(group_id, event, data, actor))


@receiver(pre_save, sender=Task)
def remember_task_group(sender, instance, **kwargs):
    old = sender.objects.filter(pk=instance.pk).select_related("series").first()
    instance._old_group_id = old.effective_group_id if old else None


@receiver(post_save, sender=Task)
def task_saved(sender, instance, created, **kwargs):
    transaction.on_commit(lambda: publish_task(instance))

    data = serialize_task(instance)
    new, old = instance.effective_group_id, instance._old_group_id
    # Storing an occurrence is an update: it already existed as a calculated task
    is_new = created and not instance.series_id
    if old and old != new:
        notify(old, "task.deleted", data)
    if instance.is_cancelled:
        notify(new, "task.deleted", data)
    elif is_new or (not created and old != new):
        notify(new, "task.created", data)
    else:
        notify(new, "task.updated", data)


@receiver(post_delete, sender=Task)
def task_deleted(sender, instance, **kwargs):
    # Deleting a stored occurrence reverts it to the series defaults
    event = "task.updated" if instance.series_id else "task.deleted"
    data = serialize_task(instance)
    if instance.series_id:
        data["reverted"] = True  # refetch to get the defaults
    notify(instance.effective_group_id, event, data)


@receiver(pre_save, sender=TaskSeries)
def remember_series_group(sender, instance, **kwargs):
    old = sender.objects.filter(pk=instance.pk).first()
    instance._old_group_id = old.group_id if old else None


@receiver(post_save, sender=TaskSeries)
def series_saved(sender, instance, created, **kwargs):
    data = serialize_series(instance)
    new, old = instance.group_id, instance._old_group_id
    if old and old != new:
        notify(old, "series.deleted", data)
    notify(new, "series.created" if created or old != new else "series.updated", data)


@receiver(post_delete, sender=TaskSeries)
def series_deleted(sender, instance, **kwargs):
    notify(instance.group_id, "series.deleted", serialize_series(instance))


@receiver(post_save, sender=TaskGroup)
def group_saved(sender, instance, created, **kwargs):
    """A rename, in the app or the admin. All members are told, not only subscribers: the name is in their group lists."""
    if created:  # a new group has no members yet
        return
    event, data, actor = "group.updated", {"id": str(instance.pk), "name": instance.name}, current_actor()

    def publish():
        publish_to_members(instance.pk, list(instance.members.values_list("pk", flat=True)), event, data, actor)
        push_group_event(instance.pk, event, data, actor)

    transaction.on_commit(publish)


@receiver(pre_delete, sender=TaskGroup)
def group_deleted(sender, instance, **kwargs):
    """All members are told, not only subscribers: the group is in their lists. Before the delete, while it has members."""
    group_id, member_ids = instance.pk, list(instance.members.values_list("pk", flat=True))
    data, actor = {"id": str(group_id)}, current_actor()
    transaction.on_commit(lambda: publish_to_members(group_id, member_ids, "group.deleted", data, actor))


def unassign_non_members(group):
    """Nobody can be responsible for a task, series or subtask in a group they do not belong to."""
    members = group.members.all()
    for task in Task.objects.filter(Q(group=group) | Q(series__group=group), assignee__isnull=False).exclude(
        assignee__in=members
    ):
        task.assignee = None
        task.save()
    for series in group.series.filter(default_assignee__isnull=False).exclude(default_assignee__in=members):
        series.default_assignee = None
        series.save()
    subtasks = Subtask.objects.filter(
        Q(task__group=group) | Q(task__series__group=group), assignee__isnull=False
    ).exclude(assignee__in=members)
    for task in Task.objects.filter(pk__in=subtasks.values("task_id")):
        task.subtasks.exclude(assignee__in=members).update(assignee=None)
        task.save(update_fields=["updated_at"])  # tells the group


@receiver(m2m_changed, sender=TaskGroup.members.through)
def members_removed(sender, instance, action, reverse, pk_set, **kwargs):
    """Covers leaving, the admin, and user.task_groups.remove(group)."""
    if action not in ("post_remove", "post_clear"):
        return
    if reverse:  # instance is a user, pk_set holds group ids
        for group in TaskGroup.objects.filter(pk__in=pk_set or []):
            unassign_non_members(group)
    else:
        unassign_non_members(instance)


@receiver(m2m_changed, sender=TaskGroup.members.through)
def tell_leavers(sender, instance, action, reverse, pk_set, **kwargs):
    """Whoever left a group, or was removed from it, gets group.left in every open app, so it goes from their lists."""
    if action == "post_remove":
        pks = pk_set
    elif action == "pre_clear":  # nothing is given for a clear, so look before it happens
        pks = list((instance.task_groups if reverse else instance.members).values_list("pk", flat=True))
    else:
        return
    for pk in pks:
        user_id, group_id = (instance.pk, pk) if reverse else (pk, instance.pk)
        transaction.on_commit(
            lambda user_id=user_id, group_id=group_id: send_to_user(user_id, "group.left", {"group_id": str(group_id)})
        )
