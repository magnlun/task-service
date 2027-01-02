from .base import *  # noqa: F403
from urllib.parse import urlparse

DEBUG = True
SECRET_KEY = "dev-only-not-secret"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", urlparse(SITE_URL).hostname]
