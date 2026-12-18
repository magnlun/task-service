from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail, signing
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from knox.models import AuthToken

from realtime.external import PENDING_SALT
from realtime.providers import Identity, get_provider
from tasks.models import ExternalIdentity

User = get_user_model()


@override_settings(MICROSOFT_CLIENT_ID="test-client", GOOGLE_CLIENT_ID="test-client")
class LinkExistingAccountTests(TransactionTestCase):
    """A sign-in with another service whose address an account already has: log in to that account to link it."""

    def setUp(self):
        cache.clear()
        self.anna = User.objects.create_user("anna", email="anna@example.com", password="a-long-pass-123")

    def post(self, path, data, user=None):
        headers = {"authorization": f"Token {AuthToken.objects.create(user)[1]}"} if user else {}
        return self.client.post(path, data, content_type="application/json", headers=headers)

    def sign_in(self, email, provider="google", subject="g-1"):
        identity = Identity(subject=subject, name="anna", email=email)
        with mock.patch("realtime.views.verified_identity", return_value=(get_provider(provider), identity)):
            return self.post(f"/api/login/{provider}/", {"credential": "x"})

    def test_address_of_an_account_asks_to_link(self):
        res = self.sign_in("ANNA@example.com")
        body = res.json()
        self.assertEqual((res.status_code, body["needsLink"], body["provider"], body["email"]),
                         (200, True, "google", "ANNA@example.com"))
        self.assertNotIn("token", body)
        self.assertEqual((User.objects.count(), ExternalIdentity.objects.count(), len(mail.outbox)), (1, 0, 0))

        # Logged in to the account, the pending sign-in is linked
        linked = self.post("/api/account/identities/google/", {"pending": body["pending"]}, self.anna)
        self.assertEqual((linked.status_code, linked.json()["identities"]), (200, ["google"]))
        self.assertIn("token", self.sign_in("anna@example.com").json())  # now it signs in

    def test_typed_address_of_an_account_asks_to_link(self):
        pending = self.sign_in("").json()["pending"]  # no address from the service
        res = self.post("/api/login/external/email/", {"pending": pending, "email": "anna@example.com"})
        self.assertEqual((res.json()["needsLink"], res.json()["provider"]), (True, "google"))
        self.assertEqual(self.post("/api/account/identities/google/", {"pending": res.json()["pending"]},
                                   self.anna).status_code, 200)

    def test_pending_must_be_genuine_fresh_and_for_this_service(self):
        pending = self.sign_in("anna@example.com").json()["pending"]
        link = lambda provider, value: self.post(f"/api/account/identities/{provider}/", {"pending": value}, self.anna)
        forged = signing.dumps({"provider": "google", "subject": "g-1", "name": "x"}, salt="other")
        self.assertEqual(link("google", forged).status_code, 400)
        self.assertEqual(link("microsoft", pending).status_code, 400)
        with mock.patch("realtime.external.PENDING_MAX_AGE", -1):
            self.assertEqual(link("google", pending).status_code, 400)
        self.assertEqual(ExternalIdentity.objects.count(), 0)
        self.assertEqual(self.client.post("/api/account/identities/google/", {"pending": pending},
                                          content_type="application/json").status_code, 401)  # must be logged in

    def test_link_rules_still_hold(self):
        bo = User.objects.create_user("bo", email="bo@example.com")
        ExternalIdentity.objects.create(user=bo, provider="google", subject="g-1")  # that Google account is bo's
        pending = signing.dumps({"provider": "google", "subject": "g-1", "name": "x"}, salt=PENDING_SALT)
        self.assertEqual(self.post("/api/account/identities/google/", {"pending": pending}, self.anna).status_code, 400)

    def test_a_new_address_still_makes_an_account(self):
        self.assertEqual(self.sign_in("new@example.com", subject="g-2").json()["needsConfirmation"], True)
        self.assertEqual(User.objects.count(), 2)
