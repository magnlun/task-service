from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models.signals import post_delete, m2m_changed
from django.dispatch import receiver
from django.utils import timezone
from knox.models import AuthToken

from realtime.models import GroupNotification, PushSubscription, UserSettings
from realtime.protocol import user_group
from realtime.push import send_to_user
from tasks.models import TaskGroup


@receiver(post_delete, sender=AuthToken)
def close_revoked_sessions(sender, instance, **kwargs):
    """Logout or revocation closes the matching socket."""
    group, digest = user_group(instance.user_id), instance.digest
    transaction.on_commit(lambda: async_to_sync(get_channel_layer().group_send)(
        group, {"type": "session.revoked", "digest": digest}
    ))


@receiver(post_delete, sender=AuthToken)
def forget_push_of_revoked_sessions(sender, instance, **kwargs):
    """Logging out also ends the notifications to that device. Knox deletes expired sessions too: those keep them,
    or a phone would go silent when the app has not been opened for a while."""
    if instance.expiry is None or instance.expiry > timezone.now():
        PushSubscription.objects.filter(session_digest=instance.digest).delete()


@receiver(m2m_changed, sender=TaskGroup.members.through)
def forget_notifications_of_leavers(sender, instance, action, reverse, pk_set, **kwargs):
    """Leaving a group (or being removed from it) turns its bell off, and the user's devices are told.

    reverse is True when it was done from the user's side (user.task_groups.remove(group)).
    """
    if action == "post_remove":
        rows = (
            GroupNotification.objects.filter(user=instance, group_id__in=pk_set)
            if reverse
            else GroupNotification.objects.filter(group=instance, user_id__in=pk_set)
        )
    elif action == "pre_clear":  # nothing is given for a clear, so look before it happens
        rows = GroupNotification.objects.filter(user=instance) if reverse else GroupNotification.objects.filter(group=instance)
    else:
        return
    gone = list(rows.values_list("user_id", "group_id"))
    rows.delete()
    for user_id, group_id in gone:
        transaction.on_commit(
            lambda user_id=user_id, group_id=group_id: send_to_user(
                user_id, "notify.changed", {"group_id": str(group_id), "on": False}
            )
        )


@receiver(m2m_changed, sender=TaskGroup.members.through)
def turn_the_bell_on_for_new_members(sender, instance, action, reverse, pk_set, **kwargs):
    """Users who want notifications by default get the bell on for a group when they join (or create) it."""
    if action != "post_add" or not pk_set:
        return
    pairs = [(instance.pk, group_id) for group_id in pk_set] if reverse else [(user_id, instance.pk) for user_id in pk_set]
    wanting = set(
        UserSettings.objects.filter(user_id__in={u for u, _ in pairs}, notify_by_default=True).values_list("user_id", flat=True)
    )
    for user_id, group_id in pairs:
        if user_id not in wanting:
            continue
        _, created = GroupNotification.objects.get_or_create(user_id=user_id, group_id=group_id)
        if created:
            transaction.on_commit(
                lambda user_id=user_id, group_id=group_id: send_to_user(
                    user_id, "notify.changed", {"group_id": str(group_id), "on": True}
                )
            )
