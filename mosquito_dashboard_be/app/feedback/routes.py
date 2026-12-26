"""Feedback: members send it, admins read it.

  * POST /feedback — any signed-in member (USER/ADMIN/SUPER_ADMIN).
  * GET  /feedback — admins: super admin all, cluster admin only feedback
                     sent from their own cluster.
"""
import re
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api_access.auth import check_rate_limit
from app.authentication.enums import UserRole
from app.authentication.models import User
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.core.pagination import DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, Page
from app.core.security.permissions import managed_cluster_ids, require_admin, require_roles
from app.feedback.models import MESSAGE_MAX, MESSAGE_MIN, PAGE_MAX, Feedback, FeedbackType
from app.notification.events import NotificationEvent, emit

router = APIRouter()

require_member = require_roles(UserRole.USER, UserRole.ADMIN, UserRole.SUPER_ADMIN)

# Per user per minute — enough for a real person, stops a stuck client or script.
SUBMIT_RATE_LIMIT_PER_MIN = 5


# A dashboard route, optionally with a query string — not free text.
PAGE_PATTERN = re.compile(r"/[A-Za-z0-9/_\-.\[\]?=&]*")


def _strip(value):
    return value.strip() if isinstance(value, str) else value


# ── Schemas ──────────────────────────────────────────────────────────────────

class FeedbackCreate(BaseModel):
    type: FeedbackType
    message: str = Field(min_length=MESSAGE_MIN, max_length=MESSAGE_MAX)
    page: Optional[str] = Field(default=None, max_length=PAGE_MAX)

    _trim = field_validator("message", "page", mode="before")(_strip)

    @field_validator("page")
    @classmethod
    def _page_is_a_path(cls, value):
        if not value:
            return None
        if not PAGE_PATTERN.fullmatch(value):
            raise ValueError("page must be a dashboard path such as /map")
        return value


class FeedbackOut(BaseModel):
    id: int
    created_at: datetime
    type: str
    message: str
    page: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class FeedbackAdmin(FeedbackOut):
    sender_user_id: Optional[int] = None
    sender_name: Optional[str] = None   # None = the sender's account was deleted
    sender_email: Optional[str] = None
    cluster_id: Optional[int] = None


def _admin_view(row: Feedback, sender: Optional[User]) -> FeedbackAdmin:
    out = FeedbackAdmin.model_validate(row)
    if sender is not None:
        out.sender_name = sender.full_name
        out.sender_email = sender.email
    return out


# ── Routes ───────────────────────────────────────────────────────────────────

@router.post("", status_code=status.HTTP_201_CREATED, response_model=FeedbackOut)
def submit_feedback(
    payload: FeedbackCreate,
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_member),
):
    check_rate_limit(current_user.id, "feedback", SUBMIT_RATE_LIMIT_PER_MIN)
    row = Feedback(sender_user_id=current_user.id, cluster_id=current_user.cluster_id,
                   type=payload.type, message=payload.message, page=payload.page)
    session.add(row)
    session.commit()
    session.refresh(row)
    emit(session, NotificationEvent.FEEDBACK_SUBMITTED, feedback=row,
         sender=session.get(User, current_user.id))
    return row


@router.get("", response_model=Page[FeedbackAdmin])
def list_feedback(
    page: int = Query(default=DEFAULT_PAGE, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    type_filter: Optional[FeedbackType] = Query(default=None, alias="type"),
    search: Optional[str] = Query(default=None, max_length=100,
                                  description="Matches sender first name, last name, email or the message"),
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_admin),
):
    q = session.query(Feedback, User).outerjoin(User, User.id == Feedback.sender_user_id)
    scope = managed_cluster_ids(current_user)
    if scope is not None:
        q = q.filter(Feedback.cluster_id.in_(scope))
    if type_filter:
        q = q.filter(Feedback.type == type_filter)
    if search and search.strip():
        term = search.strip()
        q = q.filter(or_(*(col.icontains(term, autoescape=True) for col in
                           (User.first_name, User.last_name, User.email, Feedback.message))))
    total = q.count()
    rows = (q.order_by(Feedback.created_at.desc(), Feedback.id.desc())
            .offset((page - 1) * page_size).limit(page_size).all())
    return Page(items=[_admin_view(r, u) for r, u in rows], total=total,
                page=page, page_size=page_size, total_pages=(total + page_size - 1) // page_size)
