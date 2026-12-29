from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models.functions import Lower

class User(AbstractUser):
    email = models.EmailField(blank=True)
    # False for an account made by signing up, until the link mailed to its address is opened. It can not log in
    # before that. True by default, so users made in the admin, a shell or by createsuperuser can log in.
    email_confirmed = models.BooleanField(default=True)
    # A new address the user has asked for. It replaces email when the link mailed to it is opened.
    pending_email = models.EmailField(blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                Lower("email"),
                condition=~models.Q(email=""),
                name="unique_email_ci",
            )
        ]


class UserSettings(models.Model):
    """One row per user, made the first time it is needed."""

    class SessionLength(models.TextChoices):
        HOURS_12 = "12h", "12 hours"
        DAY_1 = "1d", "1 day"
        DAYS_7 = "7d", "7 days"
        DAYS_30 = "30d", "30 days"

    class View(models.TextChoices):
        MONTH = "month", "Month"
        FLOW = "flow", "Flow"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="app_settings")
    session_length = models.CharField(max_length=3, choices=SessionLength, default=SessionLength.HOURS_12)
    default_view = models.CharField(max_length=5, choices=View, default=View.MONTH)
    show_done = models.BooleanField(default=False)
    notify_by_default = models.BooleanField(default=False)

    def __str__(self):
        return f"Settings of {self.user}"


SESSION_TTL = {
    UserSettings.SessionLength.HOURS_12: timedelta(hours=12),
    UserSettings.SessionLength.DAY_1: timedelta(days=1),
    UserSettings.SessionLength.DAYS_7: timedelta(days=7),
    UserSettings.SessionLength.DAYS_30: timedelta(days=30),
}


def get_settings(user):
    return UserSettings.objects.get_or_create(user=user)[0]


def session_ttl(user):
    """How long a session lasts for this user, counted from their last activity."""
    length = UserSettings.objects.filter(user=user).values_list("session_length", flat=True).first()
    return SESSION_TTL[length or UserSettings.SessionLength.HOURS_12]


class GroupNotification(models.Model):
    """The user wants OS notifications for this group (the bell). Shared by all their devices."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="group_notifications")
    group = models.ForeignKey("tasks.TaskGroup", on_delete=models.CASCADE, related_name="notifications")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "group"], name="one_notification_per_user_and_group")]


def notify_group_ids(user):
    """The groups the user has the bell on for. A group they are no longer a member of does not count."""
    ids = GroupNotification.objects.filter(user=user, group__members=user).values_list("group_id", flat=True)
    return sorted(str(group_id) for group_id in ids)


def set_notify(user, group_id, on):
    if on:
        GroupNotification.objects.get_or_create(user=user, group_id=group_id)
    else:
        GroupNotification.objects.filter(user=user, group_id=group_id).delete()


class PushSubscription(models.Model):
    """An installed app that gets web push notifications: one row per device. See webpush.py."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.CharField(max_length=1000, unique=True)  # the device's address at the push service
    p256dh = models.CharField(max_length=200)
    auth = models.CharField(max_length=100)
    # The session that saved it. Logging that out ends the notifications, but they go on if it just expires.
    session_digest = models.CharField(max_length=128, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
