"""Feedback button, admin triage, and the public "You said, we did" log.

Who sees what:
  * POST /feedback            — any signed-in member (USER/ADMIN/SUPER_ADMIN).
  * GET  /feedback/mine       — the caller's own submissions and their status.
  * GET  /feedback/changelog  — every member: CHANGED items only, with the
                                public note — never the sender or raw message.
  * GET  /feedback            — admins: super admin all, cluster admin only
                                feedback sent from their own cluster.
  * PATCH /feedback/{id}      — same scope; out of scope is a 404 (not revealed).
"""
import re
from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.api_access.auth import check_rate_limit
from app.audit.models import AuditAction
from app.audit.recorder import audit
from app.authentication.enums import UserRole
from app.authentication.models import User
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.core.pagination import DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, Page
from app.core.security.permissions import managed_cluster_ids, manages_cluster, require_admin, require_roles
from app.feedback.models import (
    MESSAGE_MAX, MESSAGE_MIN, NOTE_MAX, NOTE_MIN, PAGE_MAX, VERSION_MAX,
    Feedback, FeedbackStatus, FeedbackType,
)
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


class FeedbackStatusUpdate(BaseModel):
    # NEW is only ever the initial state.
    status: Literal["ACKNOWLEDGED", "CHANGED", "WONT_CHANGE", "DUPLICATE"]
    change_note: Optional[str] = Field(default=None, max_length=NOTE_MAX)
    change_version: Optional[str] = Field(default=None, max_length=VERSION_MAX)

    _trim = field_validator("change_note", "change_version", mode="before")(_strip)


class FeedbackMine(BaseModel):
    """What the sender sees about their own submission."""
    id: int
    created_at: datetime
    type: str
    message: str
    page: Optional[str] = None
    status: str
    status_updated_at: Optional[datetime] = None
    change_note: Optional[str] = None
    change_version: Optional[str] = None
    changed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class FeedbackAdmin(FeedbackMine):
    sender_user_id: Optional[int] = None
    sender_name: Optional[str] = None   # None = the sender's account was deleted
    sender_email: Optional[str] = None
    cluster_id: Optional[int] = None


class ChangeLogEntry(BaseModel):
    """Public: no sender, no raw message (it may hold personal details), and
    no sequential id (it would reveal how much feedback exists)."""
    type: str
    change_note: str
    change_version: Optional[str] = None
    changed_at: datetime

    model_config = ConfigDict(from_attributes=True)


def _admin_view(row: Feedback, sender: Optional[User]) -> FeedbackAdmin:
    out = FeedbackAdmin.model_validate(row)
    if sender is not None:
        out.sender_name = sender.full_name
        out.sender_email = sender.email
    return out


# ── Routes ───────────────────────────────────────────────────────────────────

@router.post("", status_code=status.HTTP_201_CREATED, response_model=FeedbackMine)
def submit_feedback(
    payload: FeedbackCreate,
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_member),
):
    check_rate_limit(current_user.id, "feedback", SUBMIT_RATE_LIMIT_PER_MIN)
    row = Feedback(sender_user_id=current_user.id, cluster_id=current_user.cluster_id,
                   type=payload.type, message=payload.message, page=payload.page,
                   status=FeedbackStatus.NEW)
    session.add(row)
    session.commit()
    session.refresh(row)
    emit(session, NotificationEvent.FEEDBACK_SUBMITTED, feedback=row,
         sender=session.get(User, current_user.id))
    return row


@router.get("/mine", response_model=list[FeedbackMine])
def my_feedback(
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_member),
):
    # ponytail: unpaginated — one person's own submissions; page it if anyone ever sends hundreds.
    return (session.query(Feedback).filter(Feedback.sender_user_id == current_user.id)
            .order_by(Feedback.created_at.desc(), Feedback.id.desc()).all())


@router.get("/changelog", response_model=Page[ChangeLogEntry])
def change_log(
    page: int = Query(default=DEFAULT_PAGE, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    session: Session = Depends(get_db),
    _: UserResponse = Depends(require_member),
):
    q = session.query(Feedback).filter(Feedback.status == FeedbackStatus.CHANGED)
    total = q.count()
    rows = (q.order_by(Feedback.changed_at.desc(), Feedback.id.desc())
            .offset((page - 1) * page_size).limit(page_size).all())
    return Page(items=[ChangeLogEntry.model_validate(r) for r in rows], total=total,
                page=page, page_size=page_size, total_pages=(total + page_size - 1) // page_size)


@router.get("", response_model=Page[FeedbackAdmin])
def list_feedback(
    page: int = Query(default=DEFAULT_PAGE, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    status_filter: Optional[FeedbackStatus] = Query(default=None, alias="status"),
    type_filter: Optional[FeedbackType] = Query(default=None, alias="type"),
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_admin),
):
    q = session.query(Feedback, User).outerjoin(User, User.id == Feedback.sender_user_id)
    scope = managed_cluster_ids(current_user)
    if scope is not None:
        q = q.filter(Feedback.cluster_id.in_(scope))
    if status_filter:
        q = q.filter(Feedback.status == status_filter)
    if type_filter:
        q = q.filter(Feedback.type == type_filter)
    total = q.count()
    rows = (q.order_by(Feedback.created_at.desc(), Feedback.id.desc())
            .offset((page - 1) * page_size).limit(page_size).all())
    return Page(items=[_admin_view(r, u) for r, u in rows], total=total,
                page=page, page_size=page_size, total_pages=(total + page_size - 1) // page_size)


@router.patch("/{feedback_id}", response_model=FeedbackAdmin)
def update_feedback_status(
    feedback_id: int,
    payload: FeedbackStatusUpdate,
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_admin),
):
    row = session.get(Feedback, feedback_id)
    if row is None or not manages_cluster(current_user, row.cluster_id):
        raise HTTPException(status_code=404, detail="Feedback not found")
    if payload.status == FeedbackStatus.CHANGED and len(payload.change_note or "") < NOTE_MIN:
        raise HTTPException(status_code=422, detail=(
            f"Marking feedback as changed needs a short public note of what changed "
            f"(at least {NOTE_MIN} characters)"))

    before = row.status
    note_changed = (payload.status == FeedbackStatus.CHANGED
                    and (payload.change_note, payload.change_version or None)
                    != (row.change_note, row.change_version))
    if before == payload.status and not note_changed:
        sender = session.get(User, row.sender_user_id) if row.sender_user_id else None
        return _admin_view(row, sender)  # nothing changed: no write, no audit

    now = datetime.utcnow()
    row.status = payload.status
    row.status_updated_at = now
    row.status_updated_by_user_id = current_user.id
    if payload.status == FeedbackStatus.CHANGED:
        row.change_note = payload.change_note
        row.change_version = payload.change_version or None
        # An edited note keeps its place in the change log.
        if before != FeedbackStatus.CHANGED:
            row.changed_at = now
    else:
        # Off CHANGED: the public note goes with it, never served stale.
        row.change_note = row.change_version = row.changed_at = None
    session.commit()
    session.refresh(row)
    detail = {"before": before, "after": row.status}
    if note_changed and before == FeedbackStatus.CHANGED:
        detail["note_changed"] = True
    audit(session, AuditAction.FEEDBACK_STATUS_CHANGED, actor_user_id=current_user.id,
          actor_email=current_user.email, target_type="feedback", target_id=row.id,
          detail=detail)
    if before != row.status and row.status in (FeedbackStatus.CHANGED, FeedbackStatus.WONT_CHANGE):
        emit(session, NotificationEvent.FEEDBACK_UPDATED, feedback=row)
    sender = session.get(User, row.sender_user_id) if row.sender_user_id else None
    return _admin_view(row, sender)
