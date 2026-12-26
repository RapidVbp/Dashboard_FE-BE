"""Audit-log read API (FR-27) — SUPER_ADMIN only, SQL-paginated (the table
grows without bound, so no load-all-and-slice here)."""
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.audit.models import AuditAction, AuditLog
from app.core.database import get_db
from app.core.pagination import DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, Page
from app.core.security.permissions import require_super_admin

router = APIRouter(dependencies=[Depends(require_super_admin)])


class AuditLogResponse(BaseModel):
    id: int
    occurred_at: datetime
    actor_user_id: Optional[int] = None
    actor_email: Optional[str] = None
    action: str
    target_type: Optional[str] = None
    target_id: Optional[str] = None
    detail: Optional[dict] = None
    ip: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


@router.get("", response_model=Page[AuditLogResponse])
def list_audit_logs(
    page: int = Query(default=DEFAULT_PAGE, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    action: Optional[AuditAction] = Query(default=None),
    actor_email: Optional[str] = Query(default=None, description="Substring match"),
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
    target_type: Optional[str] = Query(default=None),
    target_id: Optional[str] = Query(default=None, description="Exact match"),
    ip: Optional[str] = Query(default=None, description="Exact match"),
    actor_user_id: Optional[int] = Query(default=None),
    session: Session = Depends(get_db),
):
    q = session.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action == str(action))
    if target_type:
        q = q.filter(AuditLog.target_type == target_type)
    if target_id:
        q = q.filter(AuditLog.target_id == target_id)
    if ip:
        # Exact: "entries from 10.0.0.1" must not also return 10.0.0.15.
        q = q.filter(AuditLog.ip == ip.strip())
    if actor_user_id is not None:
        q = q.filter(AuditLog.actor_user_id == actor_user_id)
    if actor_email:
        # Escape LIKE wildcards so "john_doe" doesn't also match "johnXdoe".
        term = actor_email.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        q = q.filter(AuditLog.actor_email.ilike(f"%{term}%", escape="\\"))
    if start_date:
        q = q.filter(AuditLog.occurred_at >= start_date)
    if end_date:
        q = q.filter(AuditLog.occurred_at <= end_date)

    total = q.count()
    rows = (
        q.order_by(AuditLog.occurred_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    total_pages = (total + page_size - 1) // page_size if page_size else 0
    return Page(
        items=[AuditLogResponse.model_validate(r) for r in rows],
        total=total, page=page, page_size=page_size, total_pages=total_pages,
    )


@router.get("/actions", response_model=list[str])
def list_audit_actions():
    """The filter dropdown's option list — kept server-side so it can't drift."""
    return [a.value for a in AuditAction]


@router.get("/target-types", response_model=list[str])
def list_audit_target_types(session: Session = Depends(get_db)):
    """Target kinds actually present, for the filter dropdown."""
    rows = (session.query(AuditLog.target_type)
            .filter(AuditLog.target_type.isnot(None))
            .distinct().order_by(AuditLog.target_type).all())
    return [t for (t,) in rows]

