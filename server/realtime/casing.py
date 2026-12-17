"""Key casing at the WebSocket boundary. Python code keeps using snake_case."""
import re

from django.conf import settings


def _convert(value, fn):
    if isinstance(value, dict):
        return {fn(k) if isinstance(k, str) else k: _convert(v, fn) for k, v in value.items()}
    if isinstance(value, list):
        return [_convert(v, fn) for v in value]
    return value


def snake_to_style(key):
    style = getattr(settings, "WS_KEY_CASE", "camel")  # "camel", "pascal" or "snake"
    if style == "snake" or "_" not in key and style == "camel":
        return key
    head, *rest = key.split("_")
    words = [w[:1].upper() + w[1:] for w in rest]
    first = head[:1].upper() + head[1:] if style == "pascal" else head
    return first + "".join(words)


def key_to_snake(key):
    return re.sub(r"(?<!^)(?=[A-Z])", "_", key).lower()


def to_wire(data):
    """Outgoing: snake_case keys -> configured style."""
    return _convert(data, snake_to_style)


def from_wire(data):
    """Incoming: camelCase/PascalCase keys -> snake_case."""
    return _convert(data, key_to_snake)
