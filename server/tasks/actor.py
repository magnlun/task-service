"""Who is making a change, so that the events it causes can say so.

Signals do not know about requests. The view sets the actor here, and signals.py reads it
while the change is being saved.
"""
from contextlib import contextmanager
from contextvars import ContextVar

_actor = ContextVar("actor", default=None)


def current_actor():
    """The username of whoever is making the change, or None (the admin, a shell, a script)."""
    return _actor.get()


@contextmanager
def acting_as(user):
    token = _actor.set(user.username)
    try:
        yield
    finally:
        _actor.reset(token)


class ActorMixin:
    """For DRF views: changes made while handling the request are made by request.user."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)  # authenticates
        self._actor_token = _actor.set(request.user.username)

    def finalize_response(self, request, response, *args, **kwargs):
        token = getattr(self, "_actor_token", None)
        if token is not None:
            _actor.reset(token)
            self._actor_token = None
        return super().finalize_response(request, response, *args, **kwargs)
