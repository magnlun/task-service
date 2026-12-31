"""For testing on PythonAnywhere: as prod, but with SQLite, since Postgres is a paid add-on there.
Setup: see "Testa på PythonAnywhere" in README.md."""
from .prod import *  # noqa: F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.environ.get("SQLITE_PATH", BASE_DIR / "pythonanywhere.sqlite3"),  # noqa: F405
        # Take the write lock when a transaction starts, and wait for it. Otherwise two simultaneous
        # requests that read and then write can fail with "database is locked".
        "OPTIONS": {"transaction_mode": "IMMEDIATE", "timeout": 20},
    }
}
