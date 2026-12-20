import base64
import hashlib
import json
import secrets
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

from django.utils import timezone
from knox.models import AuthToken

from tasks.test_members import Base

from .models import AuthorizationCode, OAuthClient

REDIRECT = "http://localhost:33418/callback"


def pkce():
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


class OAuthBase(Base):
    def setUp(self):
        super().setUp()
        self.verifier, self.challenge = pkce()
        self.client_id = self.register()["client_id"]

    def register(self, uris=(REDIRECT,), name="Claude Code"):
        res = self.client.post("/api/oauth/register/", {"client_name": name, "redirect_uris": list(uris)},
                               content_type="application/json")
        return res.json()

    def params(self, **changes):
        return {"response_type": "code", "client_id": self.client_id, "redirect_uri": REDIRECT,
                "code_challenge": self.challenge, "code_challenge_method": "S256", "state": "xyz",
                "resource": "http://localhost/mcp", **changes}

    def approve(self, user=None, approve=True, **changes):
        """What the app's /authorize page sends once the user has signed in and answered."""
        res = self.call("post", "/api/oauth/authorize/", user or self.anna, {**self.params(**changes), "approve": approve})
        return res

    def code(self, **changes):
        redirect = self.approve(**changes).json()["redirectTo"]
        return parse_qs(urlsplit(redirect).query)["code"][0]

    def exchange(self, code, **changes):
        data = {"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT,
                "client_id": self.client_id, "code_verifier": self.verifier, **changes}
        return self.client.post("/api/oauth/token/", data)  # form encoded, as OAuth says


class DiscoveryTests(Base):
    def test_from_401_to_endpoints(self):
        res = self.client.post("/mcp", "{}", content_type="application/json")
        self.assertEqual(res.status_code, 401)
        self.assertEqual(res["WWW-Authenticate"],
                         'Bearer resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"')

        resource = self.client.get("/.well-known/oauth-protected-resource/mcp").json()
        self.assertEqual(resource["resource"], "http://localhost/mcp")
        self.assertEqual(self.client.get("/.well-known/oauth-protected-resource/mcp/").json()["resource"],
                         "http://localhost/mcp/")

        server = self.client.get("/.well-known/oauth-authorization-server").json()
        self.assertEqual(resource["authorization_servers"], [server["issuer"]])
        self.assertEqual(server["authorization_endpoint"], "http://localhost/authorize")  # the app's page
        self.assertEqual(server["code_challenge_methods_supported"], ["S256"])


class RegisterTests(OAuthBase):
    def test_registers_public_clients(self):
        body = self.register(["https://claude.ai/api/mcp/auth_callback"])
        self.assertEqual(body["token_endpoint_auth_method"], "none")
        self.assertTrue(OAuthClient.objects.filter(client_id=body["client_id"], name="Claude Code").exists())
        self.assertIn("client_id", self.register(["cursor://anysphere.cursor-retrieval/oauth/callback"]))

    def test_refuses_unsafe_redirects(self):
        for uri in ("http://evil.example/cb", "javascript:alert(1)", "https://x.example/cb#frag", "not a uri", ""):
            self.assertEqual(self.register([uri]).get("error"), "invalid_redirect_uri", uri)
        self.assertEqual(self.register([]).get("error"), "invalid_redirect_uri")


class AuthorizeTests(OAuthBase):
    def test_check_tells_the_page_what_to_show(self):
        res = self.call("get", "/api/oauth/authorize/?" + "&".join(f"{k}={v}" for k, v in self.params().items()),
                        self.anna)
        self.assertEqual(res.json(), {"clientName": "Claude Code", "redirectHost": "localhost:33418"})

    def test_needs_the_app_session(self):
        res = self.client.post("/api/oauth/authorize/", {**self.params(), "approve": True},
                               content_type="application/json")
        self.assertEqual(res.status_code, 401)
        self.assertFalse(AuthorizationCode.objects.exists())

    def test_untrusted_requests_stay_on_the_page(self):
        self.assertEqual(self.approve(client_id="nope").status_code, 400)
        self.assertEqual(self.approve(redirect_uri="https://evil.example/cb").status_code, 400)
        self.assertFalse(AuthorizationCode.objects.exists())

    def test_loopback_port_may_differ(self):
        redirect = self.approve(redirect_uri="http://localhost:50000/callback").json()["redirectTo"]
        self.assertTrue(redirect.startswith("http://localhost:50000/callback?code="))

    def test_other_errors_go_back_to_the_client(self):
        for changes, error in (({"code_challenge_method": "plain"}, "invalid_request"),
                               ({"response_type": "token"}, "unsupported_response_type"),
                               ({"resource": "https://other.example/mcp"}, "invalid_target")):
            query = parse_qs(urlsplit(self.approve(**changes).json()["redirectTo"]).query)
            self.assertEqual((query["error"], query["state"]), ([error], ["xyz"]))

    def test_deny(self):
        query = parse_qs(urlsplit(self.approve(approve=False).json()["redirectTo"]).query)
        self.assertEqual(query["error"], ["access_denied"])
        self.assertEqual(query["iss"], ["http://localhost"])
        self.assertFalse(AuthorizationCode.objects.exists())


class TokenTests(OAuthBase):
    def test_code_gives_a_token_that_works_on_mcp(self):
        res = self.exchange(self.code())
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertEqual((body["token_type"], res["Cache-Control"]), ("Bearer", "no-store"))
        self.assertAlmostEqual(body["expires_in"], 12 * 3600, delta=5)  # the user's session length

        mcp = self.client.post("/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                                   "params": {"name": "get_account", "arguments": {}}}),
                               content_type="application/json",
                               headers={"authorization": f"Bearer {body['access_token']}"})
        self.assertIn("anna", mcp.json()["result"]["content"][0]["text"])

    def test_code_works_once(self):
        code = self.code()
        self.assertEqual(self.exchange(code).status_code, 200)
        self.assertEqual(self.exchange(code).json()["error"], "invalid_grant")

    def test_wrong_verifier_burns_the_code(self):
        code = self.code()
        self.assertEqual(self.exchange(code, code_verifier=pkce()[0]).json()["error"], "invalid_grant")
        self.assertEqual(self.exchange(code).json()["error"], "invalid_grant")  # no second guess

    def test_refusals(self):
        self.assertEqual(self.exchange(self.code(), redirect_uri="http://localhost:1/other").json()["error"],
                         "invalid_grant")
        self.assertEqual(self.exchange(self.code(), client_id=self.register()["client_id"]).json()["error"],
                         "invalid_grant")  # the code is another client's
        self.assertEqual(self.exchange(self.code(), client_id="nope").status_code, 401)
        self.assertEqual(self.exchange(self.code(), grant_type="password").json()["error"], "unsupported_grant_type")

        code = self.code()
        AuthorizationCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        before = AuthToken.objects.count()
        self.assertEqual(self.exchange(code).json()["error"], "invalid_grant")
        self.assertEqual(AuthToken.objects.count(), before)  # no token was made

    def test_ends_with_log_out_everywhere(self):
        token = self.exchange(self.code()).json()["access_token"]
        self.client.post("/api/logout-all/", headers={"authorization": f"Token {token}"})
        res = self.client.post("/mcp", "{}", content_type="application/json",
                               headers={"authorization": f"Bearer {token}"})
        self.assertEqual(res.status_code, 401)
