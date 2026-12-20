from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from knox.models import AuthToken

from realtime.models import session_ttl


class Command(BaseCommand):
    help = (
        "Print a new token for USERNAME, for an MCP client (Authorization: Bearer <token>). It is a session like "
        "a signed-in device: it follows the user's session length, is renewed each time it is used, and ends "
        "with 'log out everywhere'."
    )

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, *args, username, **options):
        user = get_user_model().objects.filter(username__iexact=username, is_active=True).first()
        if user is None:
            raise CommandError(f"No active user {username!r}.")
        instance, token = AuthToken.objects.create(user, expiry=session_ttl(user))
        self.stderr.write(f"Token for {user.username}, expires {instance.expiry:%Y-%m-%d %H:%M} unless used before:")
        self.stdout.write(token)
