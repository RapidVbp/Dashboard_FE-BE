"""Member feedback and the public "You said, we did" change log.

One row per submission. The sender and cluster FKs are ON DELETE SET NULL:
deleting a user (or cluster) must never delete a change-log entry, it just
forgets who sent it. cluster_id is the sender's cluster AT SUBMISSION — it
decides which cluster admin may triage it, and survives the user's deletion.
"""
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class FeedbackType(StrEnum):
    PROBLEM = "PROBLEM"
    SUGGESTION = "SUGGESTION"
    QUESTION = "QUESTION"
    OTHER = "OTHER"


class FeedbackStatus(StrEnum):
    NEW = "NEW"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    CHANGED = "CHANGED"
    WONT_CHANGE = "WONT_CHANGE"
    DUPLICATE = "DUPLICATE"


MESSAGE_MIN, MESSAGE_MAX = 5, 2000
PAGE_MAX = 300
NOTE_MIN, NOTE_MAX = 5, 500
VERSION_MAX = 50


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)
    sender_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    cluster_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("device_clusters.id", ondelete="SET NULL"), nullable=True, index=True)
    # Plain strings validated at the API boundary (no PG enum type to migrate).
    type: Mapped[str] = mapped_column(String(20))
    message: Mapped[str] = mapped_column(String(MESSAGE_MAX))
    page: Mapped[str | None] = mapped_column(String(PAGE_MAX), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default=FeedbackStatus.NEW, index=True)
    status_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status_updated_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # Public "what we changed" — required when status is CHANGED.
    change_note: Mapped[str | None] = mapped_column(String(NOTE_MAX), nullable=True)
    change_version: Mapped[str | None] = mapped_column(String(VERSION_MAX), nullable=True)
    changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
