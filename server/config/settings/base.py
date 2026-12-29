import os
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
INSTALLED_APPS = [
    "daphne",  # must be first: makes runserver use ASGI
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "knox",
    "channels",
    "realtime.apps.RealtimeConfig",
    "tasks.apps.TasksConfig",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
]
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "django.contrib.messages.context_processors.messages",
    ]},
}]
ROOT_URLCONF = "config.urls"
# Comma separated, e.g. "https://tasks.example.com". Needed by the admin (session + CSRF) behind HTTPS.
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "tasks"),
        "USER": os.environ.get("POSTGRES_USER", "postgres"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", "postgres"),
        "HOST": os.environ.get("POSTGRES_HOST", "postgres"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
    }
}

# In-memory works for ONE process only. Use channels_redis in production.
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["realtime.auth.PushingTokenAuthentication"],
    "DEFAULT_THROTTLE_RATES": {"anon": "10/min", "register": "10/min", "password": "5/min", "reset": "5/hour", "reset_confirm": "20/hour",
                               "add_member": "30/hour", "confirm": "20/hour", "confirm_resend": "5/hour", "push_test": "10/min"},
}
REST_KNOX = {
    "TOKEN_TTL": timedelta(hours=12),
    "AUTO_REFRESH": True,
    'TOKEN_LIMIT_PER_USER': None,
    'MIN_REFRESH_INTERVAL': 60
}
# WebSocket JSON key style: "camel" (taskId), "pascal" (TaskId) or "snake"
WS_KEY_CASE = "camel"
# Anyone can create an account. Set to False to switch the register endpoint off.
ALLOW_REGISTRATION = True
USE_TZ = True
TIME_ZONE = "Europe/Stockholm"
STATIC_URL = "static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
MICROSOFT_CLIENT_ID = os.environ.get("MICROSOFT_CLIENT_ID", "bc039f9b-a385-42d1-8204-370c106a59cd")
MICROSOFT_ALLOWED_TENANTS = [t.strip() for t in os.environ.get("MICROSOFT_ALLOWED_TENANTS", "").split(",") if t.strip()]
# The OAuth client id of a "Web application" in Google Cloud. Empty = no Google sign-in.
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
# Comma separated Google Workspace domains (example.com). Empty = any Google account, personal ones too.
GOOGLE_ALLOWED_DOMAINS = [d.strip() for d in os.environ.get("GOOGLE_ALLOWED_DOMAINS", "").split(",") if d.strip()]
# Forgot password. The link in the email starts with SITE_URL, the address people use to open the app.
SITE_URL = os.environ.get("SITE_URL", "http://localhost").rstrip("/")
PASSWORD_RESET_TIMEOUT = 60 * 60  # how long a link works, in seconds
# A new account can not log in before the link mailed to its address is opened, and a changed address is used only
# when the link mailed to the new one is. Needs working email. Off: accounts and addresses are used at once.
REQUIRE_EMAIL_CONFIRMATION = os.environ.get("REQUIRE_EMAIL_CONFIRMATION", "true").lower() == "true"
EMAIL_CONFIRMATION_TIMEOUT = 24 * 60 * 60  # how long a confirmation link works, in seconds
# Without EMAIL_HOST the mail is printed in the server's terminal instead of sent
EMAIL_BACKEND = (
    "django.core.mail.backends.smtp.EmailBackend" if os.environ.get("EMAIL_HOST")
    else "django.core.mail.backends.console.EmailBackend"
)
EMAIL_HOST = os.environ.get("EMAIL_HOST", "")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.environ.get("EMAIL_USE_TLS", "true").lower() == "true"
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "Uppgifter <noreply@localhost>")
# Notifications to installed apps (web push). Make a key with "python manage.py vapid_key". Empty = off.
# With another key, everyone has to turn their notifications on again.
VAPID_PRIVATE_KEY = os.environ.get("VAPID_PRIVATE_KEY", "")
# Who the push services can contact about the messages: an https address or "mailto:someone@example.com".
# Empty = SITE_URL, or DEFAULT_FROM_EMAIL if that is not a public https address (see webpush.subject).
VAPID_SUBJECT = os.environ.get("VAPID_SUBJECT", "")
APP_NAME = os.environ.get("APP_NAME", "Uppgifter")
AUTH_USER_MODEL = "realtime.User"