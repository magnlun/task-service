"""Message envelope: {"type", "id", "reply_to", "payload"}"""
import uuid


def user_group(user_id):
    return f"user_{user_id}"


def envelope(type_, payload=None, reply_to=None):
    return {"type": type_, "id": str(uuid.uuid4()), "reply_to": reply_to, "payload": payload or {}}
