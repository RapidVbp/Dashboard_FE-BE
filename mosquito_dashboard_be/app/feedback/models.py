"""Member feedback: users send it, admins read it.

One row per submission. The sender and cluster FKs are ON DELETE SET NULL:
deleting a user (or cluster) keeps the feedback and only forgets who sent it.
cluster_id is the sender's cluster AT SUBMISSION — it decides which cluster
admin may read it, and survives the user's deletion.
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



MESSAGE_MIN, MESSAGE_MAX = 5, 2000
PAGE_MAX = 300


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
