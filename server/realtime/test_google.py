import time
from types import SimpleNamespace
from unittest import mock

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.core import mail
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings

from realtime import google
from realtime.providers import SignInError, get_provider
from tasks.models import ExternalIdentity

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
CLIENT = "client-1.apps.googleusercontent.com"


def token(key=KEY, **claims):
    now = int(time.time())
    payload = {"iss": "https://accounts.google.com", "aud": CLIENT, "sub": "1234567890", "iat": now, "exp": now + 3600,
               "email": "dan@gmail.com", "email_verified": True, "name": "Dan", **claims}
    return jwt.encode({k: v for k, v in payload.items() if v is not None}, key, algorithm="RS256")


@override_settings(GOOGLE_CLIENT_ID=CLIENT, GOOGLE_ALLOWED_DOMAINS=[])
class GoogleTokenTests(TransactionTestCase):
    def setUp(self):
        # Google's keys, without the network
        patcher = mock.patch.object(google._jwks, "get_signing_key_from_jwt",
                                    return_value=SimpleNamespace(key=KEY.public_key()))
        patcher.start()
        self.addCleanup(patcher.stop)

    def verify(self, credential):
        return get_provider("google").verify(credential)

    def test_a_good_token(self):
        identity = self.verify(token())
        self.assertEqual((identity.subject, identity.email, identity.name), ("1234567890", "dan@gmail.com", "dan@gmail.com"))
        self.assertEqual(self.verify(token(iss="accounts.google.com")).subject, "1234567890")  # Google uses both

    def test_an_unverified_address_is_not_used(self):
        self.assertEqual(self.verify(token(email_verified=False)).email, "")
        self.assertEqual(self.verify(token(email_verified=None)).email, "")

    def test_bad_tokens(self):
        now = int(time.time())
        for bad in (token(aud="someone-else"), token(iss="https://evil.example"), token(exp=now - 120),
                    token(iat=now - 3600), token(sub=None), token(key=OTHER_KEY), "not-a-token"):
            with self.subTest(bad=bad[:20]), self.assertRaises(SignInError):
                self.verify(bad)

    @override_settings(GOOGLE_ALLOWED_DOMAINS=["corp.example"])
    def test_allowed_domains(self):
        self.assertEqual(self.verify(token(hd="corp.example")).subject, "1234567890")
        for bad in (token(hd="other.example"), token()):  # a personal account has no hd
            with self.assertRaises(SignInError):
                self.verify(bad)

    @override_settings(GOOGLE_CLIENT_ID="")
    def test_off_without_a_client_id(self):
        with self.assertRaises(SignInError):
            get_provider("google")
        res = self.client.post("/api/login/google/", {"credential": token()}, content_type="application/json")
        self.assertEqual(res.status_code, 400)

    def test_sign_in_makes_an_account_that_confirms_its_address(self):
        cache.clear()
        post = lambda: self.client.post("/api/login/google/", {"credential": token()}, content_type="application/json")
        self.assertEqual(post().json(), {"needsConfirmation": True, "email": "dan@gmail.com"})
        self.assertEqual(mail.outbox[0].to, ["dan@gmail.com"])
        self.assertEqual(ExternalIdentity.objects.get().provider, "google")
        self.assertEqual(ExternalIdentity.objects.get().user.username, "dan")
