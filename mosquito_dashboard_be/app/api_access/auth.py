"""API-key authentication for the public data API (/api/v1).

Completely separate from the JWT path: keys arrive in `X-API-Key`, never in
`Authorization`, so nothing here can interfere with get_current_user.

The principal resolved from a key is its OWNER, and every route then applies
the existing visible_cluster_ids() scoping — a key can never see more than its
owner sees in the app, and owner demotion/deactivation applies on the very
next request.
"""
import logging
import time
from datetime import datetime
from typing import Annotated, Union

from fastapi import Depends, Header, Request, Response
from sqlalchemy.orm import Session

from app.api_access.errors import ApiError
from app.api_access.models import ApiKey, KEY_PREFIX
from app.authentication.enums import ApprovalStatus
from app.authentication.schema import UserResponse
from app.core.database import get_db

logger = logging.getLogger("api_access")

DATA_RATE_LIMIT_PER_MIN = 120
EXPORT_RATE_LIMIT_PER_MIN = 5

# ponytail: in-memory fixed-window limiter, per-process — matches the
# single-process uvicorn deployment; move to Redis if workers > 1.
# Keyed on the OWNER's user id, not the key id: otherwise minting more keys
# multiplies the limit.
_windows: dict[tuple[str, object], tuple[int, int]] = {}


def check_rate_limit(user_id: "int | str", bucket: str, limit: int) -> dict:
    """Fixed one-minute window per (bucket, key). 429 above `limit`.

    The key is normally the owner's user id; the auth endpoints also key on
    the client IP string (unauthenticated callers have no user id yet).
    Returns the X-RateLimit-* headers for the caller to send back."""
    now = time.time()
    minute = int(now // 60)
    reset = max(1, 60 - int(now % 60))
    window_key = (bucket, user_id)
    start, count = _windows.get(window_key, (minute, 0))
    if start != minute:
        start, count = minute, 0
    if count >= limit:
        raise ApiError(
            429, "rate_limited", "Rate limit exceeded",
            f"This account may make {limit} of these requests a minute. "
            f"Wait {reset} s (Retry-After), then retry.",
            headers={"Retry-After": str(reset), "X-RateLimit-Limit": str(limit),
                     "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(reset)},
            anchor="rate-limits",
        )
    _windows[window_key] = (start, count + 1)
    return {"X-RateLimit-Limit": str(limit), "X-RateLimit-Remaining": str(limit - count - 1),
            "X-RateLimit-Reset": str(reset)}


def _resolve_key(request: Request, session: Session, raw_key: str | None) -> tuple[UserResponse, ApiKey]:
    if not raw_key or not raw_key.strip():
        raise ApiError(401, "missing_api_key", "No API key was sent",
                       "Send your key in the X-API-Key header (not in the URL or Authorization).",
                       anchor="auth")
    if not raw_key.strip().startswith(KEY_PREFIX):
        raise ApiError(401, "malformed_api_key", "That is not an API key",
                       f"Keys start with {KEY_PREFIX}. Copy the whole key you were given at creation.",
                       anchor="auth")

    key = (
        session.query(ApiKey)
        .filter(ApiKey.key_hash == ApiKey.hash_key(raw_key.strip()))
        .first()
    )
    if key is None or key.is_revoked or key.is_expired:
        # One message for all three: don't tell a caller with a stolen key
        # whether it ever existed.
        raise ApiError(401, "invalid_api_key", "Invalid, revoked or expired API key",
                       "Check the key was copied whole. If it was revoked or expired, "
                       "create a new one under API Access.", anchor="auth")

    owner = key.user
    if (
        owner is None
        or not owner.is_active
        or owner.approval_status != ApprovalStatus.APPROVED
    ):
        raise ApiError(401, "owner_not_authorized", "API key is no longer authorized",
                       "The account that owns this key is deactivated or not approved. "
                       "Ask an administrator.", anchor="auth")

    # Usage bookkeeping: one indexed UPDATE per request, no read-modify-write.
    session.query(ApiKey).filter(ApiKey.id == key.id).update(
        {
            ApiKey.total_requests: ApiKey.total_requests + 1,
            ApiKey.last_used_at: datetime.utcnow(),
        },
        synchronize_session=False,
    )
    session.commit()

    # Audit line: enough to answer "what did this key touch, from where".
    client = request.client.host if request.client else "-"
    logger.info(
        "api_key_request key_id=%s user_id=%s ip=%s method=%s path=%s query=%s",
        key.id, owner.id, client, request.method, request.url.path, request.url.query,
    )
    return UserResponse.model_validate(owner), key


def _audit_data_read(request: Request, session: Session,
                     principal: tuple[UserResponse, ApiKey]) -> None:
    """One audit row per public-API data pull: who exported what, from where.

    Called from the two key dependencies rather than each route, so a new
    /api/v1 endpoint is covered the day it is added. audit() self-commits and
    never raises, so this cannot fail or affect the response. The key's own
    secret is a header and never appears here; the query string is recorded
    because it IS the request (which cluster, which window, which fields).
    """
    from app.audit.models import AuditAction
    from app.audit.recorder import audit

    user, key = principal
    audit(session, AuditAction.API_DATA_READ,
          actor_user_id=user.id, actor_email=user.email,
          target_type="api_key", target_id=key.id,
          detail={"path": request.url.path, "query": str(request.url.query)[:500],
                  "key_name": getattr(key, "name", None)},
          ip=request.client.host if request.client else None)


async def get_api_key_principal(
    request: Request,
    response: Response,
    session: Session = Depends(get_db),
    x_api_key: Annotated[Union[str, None], Header(alias="X-API-Key")] = None,
) -> tuple[UserResponse, ApiKey]:
    """Auth + rate limit for the query endpoints."""
    principal = _resolve_key(request, session, x_api_key)
    response.headers.update(check_rate_limit(principal[0].id, "data", DATA_RATE_LIMIT_PER_MIN))
    _audit_data_read(request, session, principal)
    return principal


async def get_api_key_principal_export(
    request: Request,
    session: Session = Depends(get_db),
    x_api_key: Annotated[Union[str, None], Header(alias="X-API-Key")] = None,
) -> tuple[UserResponse, ApiKey]:
    """Auth + the much tighter export rate limit. The route copies
    request.state.rate_limit onto its StreamingResponse."""
    principal = _resolve_key(request, session, x_api_key)
    request.state.rate_limit = check_rate_limit(principal[0].id, "export", EXPORT_RATE_LIMIT_PER_MIN)
    _audit_data_read(request, session, principal)
    return principal
