"""Page load timings sent by the browser — the "Page load time" measure.

POST /metrics/page-load: signed-in members only (guests never write). One
row per full page load (opening or refreshing a page), from the browser's
Navigation Timing. No user id is stored: the measure only needs the
page and the time.
"""
from datetime import datetime

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.api_access.auth import check_rate_limit
from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse
from app.core.database import Base, get_db
from app.core.security.permissions import require_roles

PATH_MAX = 200
LOAD_MS_MAX = 600_000  # 10 minutes; anything longer is not a real page load
RATE_LIMIT_PER_MIN = 10

# Every page under mosquito_dashboard_fe/app/(dashboard). UPDATE THIS when a
# page is added (tests/test_page_load.py fails if one is missing). A segment in
# an [id] position is stored as "[id]" whatever it held, so raw ids (device
# uuids included) are never stored.
ROUTES = (
    "/", "/apis", "/approval/research", "/audit-logs", "/data-quality", "/date-range",
    "/device-clusters", "/device-clusters/[id]", "/device-clusters/[id]/edit", "/device-clusters/add",
    "/devices", "/devices/[id]", "/devices/[id]/edit", "/devices/add",
    "/feedback", "/feedback/manage", "/historical-data", "/imports", "/imports/history",
    "/map", "/map/sensor/[id]", "/model-performance", "/notifications", "/profile", "/reports",
    "/sensor-data", "/settings", "/site-comparison", "/system-health", "/trap-counts",
    "/users", "/users/[id]/edit", "/users/add",
)
# Static routes first, so /devices/add wins over /devices/[id].
_TEMPLATES = sorted((r.split("/") for r in ROUTES), key=lambda t: t.count("[id]"))


def route_of(path: str) -> str | None:
    """The route template `path` is a page of, or None (also for a query string)."""
    if not path.startswith("/") or "?" in path or "#" in path:
        return None
    if path == "/":
        return "/"
    parts = path.rstrip("/").split("/")
    for t in _TEMPLATES:
        if len(t) == len(parts) and all(a == b or (a == "[id]" and b) for a, b in zip(t, parts)):
            return "/".join(t)
    return None


class PageLoad(Base):
    __tablename__ = "page_load"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    path: Mapped[str] = mapped_column(String(PATH_MAX))
    load_ms: Mapped[int] = mapped_column(Integer)
    recorded_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)


class PageLoadIn(BaseModel):
    path: str = Field(max_length=PATH_MAX)
    load_ms: int = Field(ge=1, le=LOAD_MS_MAX)

    @field_validator("path")
    @classmethod
    def _dashboard_route(cls, value: str) -> str:
        route = route_of(value)
        if route is None:
            raise ValueError("path must be a dashboard page such as /map, without a query string")
        return route


router = APIRouter()

require_member = require_roles(UserRole.USER, UserRole.ADMIN, UserRole.SUPER_ADMIN)


@router.post("/page-load", status_code=status.HTTP_204_NO_CONTENT)
def record_page_load(
    payload: PageLoadIn,
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_member),
):
    check_rate_limit(current_user.id, "page_load", RATE_LIMIT_PER_MIN)
    session.add(PageLoad(path=payload.path, load_ms=payload.load_ms))
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
