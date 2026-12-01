"""Is the CURRENT request an anonymous guest?

device_uuid is the de facto shared secret that protects MQTT ingestion
(topic `mosquito_dashboard/<device_uuid>/sensor_data`, anonymous publishes
accepted), so it must never reach an unauthenticated caller — while the
authenticated dashboard legitimately shows it to staff.

Rather than remember a redaction branch on every present and future public
read endpoint, the flag is set ONCE, by get_current_user_or_guest (the only
thing in the codebase that mints a guest principal), and read by the two
places that can leak the uuid:

  * app/device/schema.py — the response models drop the field for guests.
  * app/device/repository/device_repository.py — the `search=` ilike over
    Device.device_uuid is dropped for guests (it is an enumeration oracle:
    `search=a` plus paging walks uuid prefixes).

A new endpoint therefore inherits the redaction from its response model and
needs no code of its own. Default False, so MQTT ingestion, imports, CLI
scripts and unit tests that never touch an HTTP dependency keep the full
staff behaviour.

ContextVars are per-task, and Starlette handles each request in its own
task, so a set here cannot bleed into another request. Verified under
interleaved guest/staff load in both directions (no leaked uuid, no redacted
staff response): anyio copies the context per call before handing work to a
pooled worker thread, so thread reuse does not carry the flag over.

Two load-bearing details, both easy to undo by accident:
  * get_current_user_or_guest must stay `async def`. A sync dependency runs in
    a worker thread on a COPIED context, so the .set() would be discarded on
    return and every guest would see uuids again.
  * get_current_user marks too, so every HTTP route sets the flag explicitly.
    The default below is "not a guest" — fail-open — and that line is what
    keeps the default unreachable over HTTP.

This module cannot import app.core.security.permissions (that module imports
utils.protected_route, which imports this one), hence is_guest living here.
"""
from contextvars import ContextVar

from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse

_IS_GUEST_REQUEST: ContextVar[bool] = ContextVar("is_guest_request", default=False)


def is_guest(user: UserResponse) -> bool:
    """True for the synthetic anonymous principal.

    Branches on the ROLE, not on id == GUEST_USER_ID: UserRole.GUEST is never
    stored on a user row (see app/authentication/enums.py) and `role` is the
    same field every other gate already keys off — require_roles(),
    visible_cluster_ids(). The id-0 sentinel is equally true today but is a
    convention about a DB sequence, so a future fixture or seed script could
    plausibly break it in a way a role check survives.
    """
    return user.role == UserRole.GUEST


def mark_guest_request(user: UserResponse) -> None:
    """Record, for the rest of this request, whether the caller is a guest."""
    _IS_GUEST_REQUEST.set(is_guest(user))


def guest_request() -> bool:
    return _IS_GUEST_REQUEST.get()
