import re
from datetime import datetime, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from knox.models import AuthToken

from realtime import confirmation
from realtime.providers import Identity, get_provider
from tasks.models import ExternalIdentity, TaskGroup

User = get_user_model()
PASSWORD = "a-long-pass-123"


def link_in(message):
    """(uid, token) of the confirmation link in a mail."""
    return re.search(r"/confirm-email/([^/\s]+)/([^/\s\"]+)", message.body).groups()


class Base(TransactionTestCase):
    def setUp(self):
        cache.clear()  # the throttles count in the cache

    def post(self, path, data, headers=None):
        return self.client.post(path, data, content_type="application/json", headers=headers or {})

    def register(self, username="dan", email="dan@example.com"):
        return self.post("/api/register/", {"username": username, "password": PASSWORD, "email": email})

    def login(self, username="dan"):
        return self.post("/api/login/", {"username": username, "password": PASSWORD})

    def confirm(self, message):
        uid, token = link_in(message)
        return self.post("/api/confirm-email/", {"uid": uid, "token": token})


class SignupTests(Base):
    def test_login_only_after_the_link_is_opened(self):
        res = self.register()
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json(), {"username": "dan", "needsConfirmation": True, "email": "dan@example.com"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["dan@example.com"])

        refused = self.login()
        self.assertEqual((refused.status_code, refused.json()["code"]), (403, "email_unconfirmed"))
        self.assertEqual(AuthToken.objects.count(), 0)
        self.assertEqual(self.post("/api/login/", {"username": "dan", "password": "wrong"}).status_code, 400)

        confirmed = self.confirm(mail.outbox[0])
        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual((confirmed.json()["kind"], confirmed.json()["username"]), ("signup", "dan"))
        self.assertIn("token", confirmed.json())  # signed in by the link
        self.assertEqual(self.login().status_code, 200)

    def test_a_link_works_once(self):
        self.register()
        self.assertEqual(self.confirm(mail.outbox[0]).status_code, 200)
        again = self.confirm(mail.outbox[0])
        self.assertEqual(again.status_code, 400)
        self.assertEqual(AuthToken.objects.count(), 1)

    def test_bad_and_old_links(self):
        self.register()
        uid, token = link_in(mail.outbox[0])
        for data in ({"uid": uid, "token": token[:-1] + "x"}, {"uid": "MQ", "token": token}, {"uid": "!!", "token": "a-b"},
                     {"uid": uid}, {}):
            self.assertEqual(self.post("/api/confirm-email/", data).status_code, 400, data)
        later = datetime.now() + timedelta(hours=25)  # the token generator counts in naive local time
        with mock.patch.object(confirmation.tokens, "_now", return_value=later):
            self.assertEqual(self.confirm(mail.outbox[0]).status_code, 400)
        self.assertFalse(User.objects.get(username="dan").email_confirmed)
        # A password reset link is not a confirmation link
        user = User.objects.get(username="dan")
        reset = {"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": default_token_generator.make_token(user)}
        self.assertEqual(self.post("/api/confirm-email/", reset).status_code, 400)

    def test_resend_needs_the_password(self):
        self.register()
        self.assertEqual(self.post("/api/confirm-email/resend/", {"username": "dan", "password": "wrong"}).status_code, 400)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.post("/api/confirm-email/resend/", {"username": "dan", "password": PASSWORD}).status_code, 204)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(self.confirm(mail.outbox[1]).status_code, 200)
        # Nothing is sent once confirmed
        self.assertEqual(self.post("/api/confirm-email/resend/", {"username": "dan", "password": PASSWORD}).status_code, 204)
        self.assertEqual(len(mail.outbox), 2)

    def test_password_reset_confirms_the_address(self):
        self.register()
        self.post("/api/password-reset/", {"email": "dan@example.com"})
        user = User.objects.get(username="dan")
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        res = self.post("/api/password-reset/confirm/",
                        {"uid": uid, "token": default_token_generator.make_token(user), "password": PASSWORD})
        self.assertEqual(res.status_code, 204)
        self.assertEqual(self.login().status_code, 200)

    def test_unconfirmed_accounts_can_not_be_added_to_groups(self):
        self.register()
        anna = User.objects.create_user("anna")
        group = TaskGroup.objects.create(name="Home")
        group.members.add(anna)
        headers = {"authorization": f"Token {AuthToken.objects.create(anna)[1]}"}
        self.assertEqual(self.post(f"/api/groups/{group.pk}/members/", {"username": "dan"}, headers).status_code, 404)

    @override_settings(REQUIRE_EMAIL_CONFIRMATION=False)
    def test_switched_off(self):
        res = self.register()
        self.assertEqual(res.json()["needsConfirmation"], False)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.login().status_code, 200)

    def test_users_made_elsewhere_are_confirmed(self):
        User.objects.create_user("eve", password=PASSWORD)  # admin, shell, createsuperuser, the migration
        self.assertEqual(self.login("eve").status_code, 200)


class StaleSignupTests(Base):
    def age(self, username, hours):
        User.objects.filter(username=username).update(date_joined=timezone.now() - timedelta(hours=hours))

    def test_an_old_unconfirmed_account_gives_its_name_and_address_back(self):
        self.register()
        self.age("dan", 23)
        self.assertEqual(self.register().status_code, 400)  # still taken
        self.age("dan", 25)
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(User.objects.filter(username="dan").count(), 1)

    def test_confirmed_and_staff_accounts_stay(self):
        User.objects.create_user("old", email="old@example.com")
        User.objects.create_user("boss", email="boss@example.com", email_confirmed=False, is_staff=True)
        User.objects.update(date_joined=timezone.now() - timedelta(days=30))
        confirmation.forget_stale_signups()
        self.assertEqual(User.objects.count(), 2)


class EmailChangeTests(Base):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user("anna", email="anna@example.com", password=PASSWORD)
        self.headers = {"authorization": f"Token {AuthToken.objects.create(self.user)[1]}"}

    def patch(self, data):
        return self.client.patch("/api/account/", data, content_type="application/json", headers=self.headers)

    def test_new_address_is_used_once_confirmed(self):
        res = self.patch({"email": "new@example.com"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual((res.json()["email"], res.json()["pendingEmail"]), ("anna@example.com", "new@example.com"))
        self.assertEqual(mail.outbox[0].to, ["new@example.com"])

        confirmed = self.confirm(mail.outbox[0])
        self.assertEqual(confirmed.json(), {"kind": "change", "email": "new@example.com"})
        self.assertNotIn("token", confirmed.json())  # a changed address does not sign anybody in
        self.user.refresh_from_db()
        self.assertEqual((self.user.email, self.user.pending_email), ("new@example.com", ""))

    def test_going_back_cancels_and_the_last_request_wins(self):
        self.patch({"email": "first@example.com"})
        self.patch({"email": "second@example.com"})
        self.assertEqual(self.confirm(mail.outbox[0]).status_code, 400)  # replaced by the second
        res = self.patch({"email": "ANNA@example.com"})
        self.assertEqual(res.json()["pendingEmail"], "")
        self.assertEqual(self.confirm(mail.outbox[1]).status_code, 400)  # cancelled
        self.assertEqual(len(mail.outbox), 2)

    def test_taken_addresses(self):
        User.objects.create_user("bo", email="bo@example.com")
        self.assertEqual(self.patch({"email": "BO@example.com"}).status_code, 400)
        self.patch({"email": "free@example.com"})
        User.objects.create_user("cleo", email="free@example.com")  # taken before the link is opened
        self.assertEqual(self.confirm(mail.outbox[0]).status_code, 400)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "anna@example.com")

    def test_username_alone_needs_no_link(self):
        self.assertEqual(self.patch({"username": "anna2"}).json()["username"], "anna2")
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(REQUIRE_EMAIL_CONFIRMATION=False)
    def test_switched_off(self):
        res = self.patch({"email": "new@example.com"})
        self.assertEqual((res.json()["email"], res.json()["pendingEmail"]), ("new@example.com", ""))
        self.assertEqual(len(mail.outbox), 0)


@override_settings(MICROSOFT_CLIENT_ID="test-client")
class ExternalTests(Base):
    """A new account made by signing in with another service confirms its address too."""

    def sign_in(self, email):
        identity = Identity(subject="tenant:oid-1", name="dan@corp.example", email=email)
        with mock.patch("realtime.views.verified_identity", return_value=(get_provider("microsoft"), identity)):
            return self.post("/api/login/microsoft/", {"credential": "x"})

    def test_address_from_the_provider(self):
        res = self.sign_in("dan@corp.example")
        self.assertEqual(res.json(), {"needsConfirmation": True, "email": "dan@corp.example"})
        self.assertEqual(mail.outbox[0].to, ["dan@corp.example"])
        self.assertEqual(AuthToken.objects.count(), 0)
        self.assertEqual(self.sign_in("dan@corp.example").json()["needsConfirmation"], True)  # still not
        self.assertEqual(len(mail.outbox), 2)  # mailed again

        self.assertEqual(self.confirm(mail.outbox[1]).json()["kind"], "signup")
        self.assertIn("token", self.sign_in("dan@corp.example").json())

    def test_address_typed_in(self):
        pending = self.sign_in("").json()["pending"]
        res = self.post("/api/login/external/email/", {"pending": pending, "email": "dan@example.com"})
        self.assertEqual(res.json(), {"needsConfirmation": True, "email": "dan@example.com"})
        self.assertEqual(ExternalIdentity.objects.count(), 1)
        self.assertEqual(self.confirm(mail.outbox[0]).status_code, 200)
