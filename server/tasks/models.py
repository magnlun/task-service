import re
import uuid
from datetime import timedelta
from zoneinfo import ZoneInfo

from dateutil.rrule import DAILY, MONTHLY, WEEKLY, YEARLY, rrule, rrulestr
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class TaskGroup(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="task_groups"
    )

    def __str__(self):
        return self.name


# The rules the app makes itself. Only these can be counted from a later start (see TaskSeries.rule).
SIMPLE_RULE = re.compile(r"^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=([1-9][0-9]*))?$")


class TaskSeries(models.Model):
    """Template and rule for a recurring task."""

    ALLOWED_PREFIXES = ("FREQ=DAILY", "FREQ=WEEKLY", "FREQ=MONTHLY", "FREQ=YEARLY")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.TextField()
    default_assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    group = models.ForeignKey(
        TaskGroup, on_delete=models.SET_NULL, null=True, blank=True, related_name="series"
    )
    rrule = models.CharField(max_length=200, help_text="e.g. FREQ=WEEKLY;BYDAY=MO")
    starts_at = models.DateTimeField(help_text="First due date; sets the time of day")
    ends_at = models.DateTimeField(null=True, blank=True, help_text="Empty = forever")
    timezone = models.CharField(max_length=50, default="Europe/Stockholm")

    class Meta:
        verbose_name_plural = "task series"

    def __str__(self):
        return self.title

    def rule(self, after=None):
        """The rule, expanded in local time so the clock time survives daylight saving changes.

        after: an aware time. The occurrences from then on are the same, but for a simple rule (one the app makes)
        counting starts a period or more before it instead of at the first date, so an old series stays fast.
        """
        first = self.starts_at.astimezone(ZoneInfo(self.timezone))
        match = SIMPLE_RULE.match(self.rrule) if after is not None else None
        if not match:
            return rrulestr(self.rrule, dtstart=first)
        freq, interval = match.group(1), int(match.group(2) or 1)
        local_after, wall, tz = after.astimezone(first.tzinfo), first.replace(tzinfo=None), first.tzinfo
        if freq in ("DAILY", "WEEKLY"):
            step = interval * (7 if freq == "WEEKLY" else 1)
            periods = (local_after.date() - first.date()).days // step - 1
            if periods > 0:
                start = wall + timedelta(days=periods * step)
                return rrule(DAILY if freq == "DAILY" else WEEKLY, interval=interval, dtstart=start.replace(tzinfo=tz))
        elif freq == "MONTHLY":
            periods = ((local_after.year - first.year) * 12 + local_after.month - first.month) // interval - 1
            if periods > 0:
                month = first.month - 1 + periods * interval
                start = wall.replace(year=first.year + month // 12, month=month % 12 + 1, day=1)
                # The day is given, since the new start is the 1st: a 31st still skips the shorter months
                return rrule(MONTHLY, interval=interval, dtstart=start.replace(tzinfo=tz), bymonthday=first.day)
        else:
            periods = (local_after.year - first.year) // interval - 1
            if periods > 0:
                start = wall.replace(year=first.year + periods * interval, month=1, day=1)
                return rrule(YEARLY, interval=interval, dtstart=start.replace(tzinfo=tz),
                             bymonth=first.month, bymonthday=first.day)
        return rrulestr(self.rrule, dtstart=first)

    def clean(self):
        if self.group_id and self.default_assignee_id and not self.group.members.filter(
                pk=self.default_assignee_id
        ).exists():
            raise ValidationError({"default_assignee": "Must be a member of the group."})
        try:
            ZoneInfo(self.timezone)
        except (KeyError, ValueError):
            raise ValidationError({"timezone": "Unknown time zone"})
        if not self.rrule.startswith(self.ALLOWED_PREFIXES) or "\n" in self.rrule:
            raise ValidationError({"rrule": "Must start with FREQ=DAILY/WEEKLY/MONTHLY/YEARLY"})
        if self.starts_at:
            try:
                self.rule()
            except ValueError as error:
                raise ValidationError({"rrule": str(error)})


class Task(models.Model):
    class Status(models.TextChoices):
        TODO = "todo", "To do"
        DONE = "done", "Done"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.TextField()
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    status = models.CharField(max_length=20, choices=Status, default=Status.TODO)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    due_date = models.DateTimeField(null=True, blank=True)
    series = models.ForeignKey(
        TaskSeries, on_delete=models.PROTECT, null=True, blank=True,
        related_name="occurrences", editable=False,
    )
    # The slot in the series. Never changes, even if due_date is moved.
    occurrence_at = models.DateTimeField(null=True, blank=True, editable=False)
    # Only for one-off tasks. Occurrences belong to their series' group.
    group = models.ForeignKey(
        TaskGroup, on_delete=models.SET_NULL, null=True, blank=True, related_name="tasks"
    )
    is_cancelled = models.BooleanField(default=False)  # cancel instead of delete

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["series", "occurrence_at"], name="one_task_per_occurrence"
            )
        ]

    @property
    def effective_group_id(self):
        return self.series.group_id if self.series_id else self.group_id

    def clean(self):
        if self.series_id and self.group_id:
            raise ValidationError({"group": "Set the group on the series instead"})
        group_id = self.effective_group_id
        if group_id and self.assignee_id and not TaskGroup.objects.filter(
                pk=group_id, members=self.assignee_id
        ).exists():
            raise ValidationError({"assignee": "Must be a member of the group."})

    def __str__(self):
        return self.title


class Subtask(models.Model):
    """A step of a task, ticked off by itself. An occurrence of a series is stored when it gets its first one."""

    MAX_PER_TASK = 100

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="subtasks")
    title = models.CharField(max_length=200)
    done = models.BooleanField(default=False)
    # Who does this step. A member of the task's group. The task then shows up in their own list too.
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="assigned_subtasks"
    )
    position = models.PositiveIntegerField(default=0)  # the order in the task, lowest first
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "created_at"]

    def __str__(self):
        return self.title


class ExternalIdentity(models.Model):
    """A sign-in with another service (Microsoft, Google, ...) that signs in as this user."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="identities")
    provider = models.CharField(max_length=20)  # the id of a provider in providers.py
    subject = models.CharField(max_length=128)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["provider", "subject"], name="one_user_per_external_account"),
            models.UniqueConstraint(fields=["user", "provider"], name="one_account_per_provider_and_user"),
        ]


def email_in_use(email, exclude_pk=None):
    """Does another account have this address? Case does not matter."""
    if not email:
        return False
    from django.contrib.auth import get_user_model
    return get_user_model().objects.filter(email__iexact=email).exclude(pk=exclude_pk).exists()
