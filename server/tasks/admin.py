from django.contrib import admin

from .models import Task, TaskGroup, TaskSeries


@admin.register(TaskGroup)
class TaskGroupAdmin(admin.ModelAdmin):
    list_display = ("name", "id")
    filter_horizontal = ("members",)


@admin.register(Task)
class TaskAdmin(admin.ModelAdmin):
    list_display = ("title", "status", "assignee", "due_date", "group", "series", "is_cancelled", "id")
    list_filter = ("status", "is_cancelled", "series")


@admin.register(TaskSeries)
class TaskSeriesAdmin(admin.ModelAdmin):
    list_display = ("title", "rrule", "starts_at", "ends_at", "default_assignee", "group")
