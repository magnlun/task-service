from django.contrib import admin
from django.urls import path
from knox.views import LogoutAllView, LogoutView

from mcpserver import oauth
from mcpserver.views import mcp

from realtime.views import AccountView, LoginView, PasswordView, RegisterView, SettingsView, \
    PasswordResetRequestView, PasswordResetConfirmView, ExternalEmailView, ExternalLoginView, IdentityView, \
    ConfirmEmailView, ConfirmResendView
from tasks.views import (
    GroupDetail,
    GroupMembers,
    GroupTaskDetail,
    GroupTaskList,
    LeaveGroup,
    TaskGroupList,
    GroupTaskRepeat,
    GroupSeriesDetail,
    GroupSubtaskDetail,
    GroupSubtaskList,
)

urlpatterns = [
    path("admin/", admin.site.urls),
    path("mcp/", mcp),
    path("mcp", mcp),  # clients are often given the address without the slash
    # Signing in an MCP client (mcpserver/oauth.py). The authorization endpoint is the app's page /authorize.
    path(".well-known/oauth-protected-resource", oauth.protected_resource_metadata),
    path(".well-known/oauth-protected-resource/<path:path>", oauth.protected_resource_metadata),
    path(".well-known/oauth-authorization-server", oauth.authorization_server_metadata),
    path("api/oauth/register/", oauth.RegisterView.as_view()),
    path("api/oauth/authorize/", oauth.AuthorizeView.as_view()),
    path("api/oauth/token/", oauth.TokenView.as_view()),
    path("api/groups/", TaskGroupList.as_view()),
    path("api/groups/<uuid:group_id>/", GroupDetail.as_view()),
    path("api/groups/<uuid:group_id>/tasks/", GroupTaskList.as_view()),
    path("api/groups/<uuid:group_id>/tasks/<uuid:task_id>/", GroupTaskDetail.as_view()),
    path("api/groups/<uuid:group_id>/members/", GroupMembers.as_view()),
    path("api/groups/<uuid:group_id>/members/me/", LeaveGroup.as_view()),
    path("api/register/", RegisterView.as_view()),
    path("api/login/", LoginView.as_view()),
    path("api/logout/", LogoutView.as_view()),
    path("api/logout-all/", LogoutAllView.as_view()),
    path("api/settings/", SettingsView.as_view()),
    path("api/account/", AccountView.as_view()),
    path("api/account/password/", PasswordView.as_view()),
    path("api/groups/<uuid:group_id>/tasks/<uuid:task_id>/repeat/", GroupTaskRepeat.as_view()),
    path("api/groups/<uuid:group_id>/series/<uuid:series_id>/", GroupSeriesDetail.as_view()),
    path("api/groups/<uuid:group_id>/tasks/<uuid:task_id>/subtasks/", GroupSubtaskList.as_view()),
    path("api/groups/<uuid:group_id>/tasks/<uuid:task_id>/subtasks/<uuid:subtask_id>/", GroupSubtaskDetail.as_view()),
    path("api/password-reset/", PasswordResetRequestView.as_view()),
    path("api/password-reset/confirm/", PasswordResetConfirmView.as_view()),
    path("api/confirm-email/", ConfirmEmailView.as_view()),
    path("api/confirm-email/resend/", ConfirmResendView.as_view()),
    path("api/login/external/email/", ExternalEmailView.as_view()),
    path("api/login/<str:provider>/", ExternalLoginView.as_view()),
    path("api/account/identities/<str:provider>/", IdentityView.as_view()),
]
