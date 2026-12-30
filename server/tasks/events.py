from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from realtime.protocol import user_group


def task_group(task_id):
    return f"task_{task_id}"


def serialize_task(task):
    return {
        "id": str(task.pk),
        "title": task.title,
        "status": task.status,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "series_id": str(task.series_id) if task.series_id else None,
        "occurrence_at": task.occurrence_at.isoformat() if task.occurrence_at else None,
        "is_cancelled": task.is_cancelled,
        "group_id": str(task.effective_group_id) if task.effective_group_id else None,
        "assignee": task.assignee.username if task.assignee_id else None,
        "rrule": task.series.rrule if task.series_id else None,
        "series_ends_at": task.series.ends_at.isoformat() if task.series_id and task.series.ends_at else None,
        "subtasks": serialize_subtasks(task),
    }


def serialize_subtasks(task):
    # A calculated occurrence is not stored, so it has none. all() uses a prefetch if there is one.
    if task._state.adding:
        return []
    prefetched = "subtasks" in getattr(task, "_prefetched_objects_cache", {})
    subtasks = task.subtasks.all() if prefetched else task.subtasks.select_related("assignee")
    return [{
        "id": str(s.pk), "title": s.title, "done": s.done,
        "assignee": s.assignee.username if s.assignee_id else None,
    } for s in subtasks]


def publish_task(task):
    async_to_sync(get_channel_layer().group_send)(task_group(task.pk), {
        "type": "task.updated",  # calls task_updated() on the consumer
        "task": serialize_task(task),
    })


def group_channel(group_id):
    return f"taskgroup_{group_id}"


def serialize_series(series):
    return {
        "id": str(series.pk),
        "title": series.title,
        "rrule": series.rrule,
        "starts_at": series.starts_at.isoformat(),
        "ends_at": series.ends_at.isoformat() if series.ends_at else None,
        "group_id": str(series.group_id) if series.group_id else None,
    }


def publish_to_group(group_id, event, data, actor=None):
    """Event such as "task.created", sent to the group's subscribers. actor: the username that caused it, if known."""
    async_to_sync(get_channel_layer().group_send)(group_channel(group_id), _group_event(group_id, event, data, actor))


def publish_to_members(group_id, user_ids, event, data, actor=None):
    """Like publish_to_group, but to every open app of these members, subscribed to the group or not."""
    message = _group_event(group_id, event, data, actor)
    for user_id in user_ids:
        async_to_sync(get_channel_layer().group_send)(user_group(user_id), message)


def _group_event(group_id, event, data, actor):
    return {
        "type": "group.event",  # calls group_event() on the consumer
        "event": event,
        "group_id": str(group_id),
        "data": data,
        "actor": actor,
    }
