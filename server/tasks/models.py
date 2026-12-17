import uuid
from zoneinfo import ZoneInfo

from dateutil.rrule import rrulestr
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

    def rule(self):
        # Expand in local time so the clock time survives daylight saving changes
        first = self.starts_at.astimezone(ZoneInfo(self.timezone))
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
