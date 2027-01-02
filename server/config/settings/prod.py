import os
from urllib.parse import urlparse

from .base import *  # noqa: F403

DEBUG = False
SECRET_KEY = os.environ["SECRET_KEY"]
ALLOWED_HOSTS = [urlparse(SITE_URL).hostname]
