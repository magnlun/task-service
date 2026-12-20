"""The MCP endpoint: Model Context Protocol over Streamable HTTP, at /mcp/.

Stateless: every POST carries one JSON-RPC message and is answered with plain JSON (no SSE stream and no
session id; the server never sends anything on its own). The client signs in with the same token as the app,
sent as "Authorization: Bearer <token>" (or "Token <token>", like the REST API). A client without one is
pointed to the OAuth sign-in (oauth.py), where the user signs in on the app's own page.

A tool call is made by calling the app's own REST view, as the signed-in user (see tools.py).
"""
import json
import logging
from urllib.parse import urlencode

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.test.client import RequestFactory
from django.urls import resolve
from django.views.decorators.csrf import csrf_exempt
from rest_framework.exceptions import AuthenticationFailed

from realtime.auth import PushingTokenAuthentication

from .oauth import resource_metadata_url
from .tools import BY_NAME, TOOLS, ToolArgumentError

logger = logging.getLogger(__name__)

# Newest first. The newest is offered to a client that asks for one this server does not know.
PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
SERVER_INFO = {"name": "task-service", "title": "Uppgifter", "version": "1.0.0"}
INSTRUCTIONS = (
    "Tasks app: tasks belong to groups. Start with list_groups, then list_tasks for a group. Recurring tasks are "
    "listed as occurrences with seriesId and occurrenceAt; pass both when changing or deleting one. Times are "
    "ISO 8601 with a time zone. Assignees are usernames of the group's members (list_members)."
)

# JSON-RPC error codes
PARSE_ERROR, INVALID_REQUEST, METHOD_NOT_FOUND, INVALID_PARAMS = -32700, -32600, -32601, -32602

factory = RequestFactory()


def rpc_error(message_id, code, message, status=200):
    body = {"jsonrpc": "2.0", "id": message_id, "error": {"code": code, "message": message}}
    return JsonResponse(body, status=status)


def rpc_result(message_id, result):
    return JsonResponse({"jsonrpc": "2.0", "id": message_id, "result": result})


def bearer_token(request):
    """The token from "Authorization: Bearer <token>" or "Token <token>", or None."""
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    return token.strip() if scheme.lower() in ("bearer", "token") and token.strip() else None


def allowed_origin(request):
    """A browser page may only call this from the app's own address (the MCP spec asks for this check, against
    DNS rebinding). MCP clients outside a browser send no Origin."""
    origin = request.headers.get("Origin")
    return origin is None or origin.rstrip("/") in {settings.SITE_URL, *settings.CSRF_TRUSTED_ORIGINS}


def unauthorized(request, message):
    """401, with where the client finds out how to sign in (RFC 9728)."""
    response = JsonResponse({"error": message}, status=401)
    response["WWW-Authenticate"] = f'Bearer resource_metadata="{resource_metadata_url(request.path)}"'
    return response


def call_rest(request, token, call):
    """Make the REST call through the app's own view, as the user of the token. Returns (status, JSON or None)."""
    match = resolve(call.path)
    url = f"{call.path}?{urlencode(call.query)}" if call.query else call.path
    meta = {
        "HTTP_AUTHORIZATION": f"Token {token}",
        # Throttles and logs see the real client, and host checks the real host
        **{key: request.META[key] for key in ("REMOTE_ADDR", "HTTP_X_FORWARDED_FOR", "HTTP_HOST", "SERVER_NAME",
                                               "SERVER_PORT") if key in request.META},
    }
    if call.body is None:
        inner = factory.generic(call.method, url, secure=request.is_secure(), **meta)
    else:
        inner = factory.generic(call.method, url, json.dumps(call.body), content_type="application/json",
                                secure=request.is_secure(), **meta)
    response = match.func(inner, *match.args, **match.kwargs)
    if hasattr(response, "render"):
        response.render()
    return response.status_code, json.loads(response.content) if response.content else None


def call_tool(request, token, params):
    """The result of tools/call. Failures the model can act on are results with isError, not JSON-RPC errors."""
    tool = BY_NAME.get(params.get("name"))
    arguments = params.get("arguments") or {}
    if tool is None or not isinstance(arguments, dict):
        return None
    try:
        status, data = call_rest(request, token, tool.to_call(arguments))
    except ToolArgumentError as error:
        return {"content": [{"type": "text", "text": str(error)}], "isError": True}
    if status >= 400:
        text = f"Failed ({status}): {json.dumps(data, ensure_ascii=False) if data is not None else 'no details'}"
        return {"content": [{"type": "text", "text": text}], "isError": True}
    if data is None:
        return {"content": [{"type": "text", "text": "Done."}]}
    result = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]}
    if isinstance(data, dict):
        result["structuredContent"] = data
    return result


@csrf_exempt
def mcp(request):
    if not allowed_origin(request):
        return JsonResponse({"error": "Origin not allowed"}, status=403)
    if request.method != "POST":
        # No server-to-client stream (GET) and no sessions to end (DELETE)
        response = HttpResponse(status=405)
        response["Allow"] = "POST"
        return response

    token = bearer_token(request)
    if token is None:
        return unauthorized(request, "Send Authorization: Bearer <token>.")
    try:
        PushingTokenAuthentication().authenticate_credentials(token.encode())
    except AuthenticationFailed as error:
        return unauthorized(request, str(error.detail))

    version = request.headers.get("MCP-Protocol-Version")
    if version is not None and version not in PROTOCOL_VERSIONS:
        return rpc_error(None, INVALID_REQUEST, f"Unsupported MCP-Protocol-Version {version}", status=400)

    try:
        message = json.loads(request.body)
    except ValueError:
        return rpc_error(None, PARSE_ERROR, "Parse error", status=400)
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
        return rpc_error(None, INVALID_REQUEST, "Send one JSON-RPC 2.0 message", status=400)
    if "method" not in message or "id" not in message:
        return HttpResponse(status=202)  # a notification (e.g. notifications/initialized) or a response

    message_id, method = message["id"], message["method"]
    params = message.get("params") or {}
    if not isinstance(params, dict):
        return rpc_error(message_id, INVALID_PARAMS, "params must be an object")

    if method == "initialize":
        asked = params.get("protocolVersion")
        return rpc_result(message_id, {
            "protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": SERVER_INFO,
            "instructions": INSTRUCTIONS,
        })
    if method == "ping":
        return rpc_result(message_id, {})
    if method == "tools/list":
        return rpc_result(message_id, {"tools": [tool.definition() for tool in TOOLS]})
    if method == "tools/call":
        result = call_tool(request, token, params)
        if result is None:
            return rpc_error(message_id, INVALID_PARAMS, f"Unknown tool: {params.get('name')}")
        return rpc_result(message_id, result)
    return rpc_error(message_id, METHOD_NOT_FOUND, f"Method not found: {method}")
