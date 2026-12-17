import os

from .base import *  # noqa: F403

DEBUG = False
SECRET_KEY = os.environ["SECRET_KEY"]
ALLOWED_HOSTS = os.environ["ALLOWED_HOSTS"].split(",")
SITE_URL="https://tasks.veritate.se"
EMAIL_HOST="smtp.resend.com"
EMAIL_PORT=587
EMAIL_HOST_USER="resend"
EMAIL_HOST_PASSWORD=""
EMAIL_USE_TLS=True
DEFAULT_FROM_EMAIL="Uppgifter <noreply@tasks.veritate.se>"