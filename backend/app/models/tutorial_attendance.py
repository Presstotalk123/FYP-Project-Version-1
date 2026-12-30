from sqlalchemy import JSON, Column, Date, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base

# Import FK-target models so their tables are registered on Base.metadata
from app.models import user as _user  # noqa: F401


class TutorialSession(Base):
    """One Wooclap session for one tutorial group in one week (W1, W2, ...).

    Created as a draft when staff upload the Wooclap results file; students only see
    it once it is published. Only one session per group and week: to upload a week
    again, staff delete the old session first (it is deleted for real, with its rows,
    because nothing else points at it).
    """
    __tablename__ = "tutorial_sessions"
    __table_args__ = (
        UniqueConstraint("class_group", "week", name="uq_tutorial_sessions_group_week"),
    )

    id = Column(Integer, primary_key=True, index=True)
    class_group = Column(String(100), nullable=False, index=True)
    week = Column(Integer, nullable=False)  # shown as "W<week>"
    title = Column(String(255), nullable=True)
    session_date = Column(Date, nullable=True)
    status = Column(String(10), nullable=False, default="draft")  # draft | published
    source_filename = Column(String(255), nullable=True)
    # The file's questions (label, text, points, options), kept for Part 2 so the
    # file never needs uploading again.
    questions = Column(JSON, nullable=False, default=list)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    published_at = Column(DateTime(timezone=True), nullable=True)


class TutorialAttendance(Base):
    """One person in a session: a row of the Wooclap file, or a student staff marked
    present who was not in the file (``in_file`` = 0).

    Present = ``present_override`` when staff set one, otherwise ``in_file``.

    Rows are matched to students by email whenever they are read (Akela stores emails
    lower-cased), not by a stored user id, so a student who first logs in to Akela
    after the upload is still credited.
    """
    __tablename__ = "tutorial_attendance"
    __table_args__ = (
        UniqueConstraint("session_id", "email", name="uq_tutorial_attendance_session_email"),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("tutorial_sessions.id"), nullable=False, index=True)
    email = Column(String(255), nullable=False, index=True)  # lower-cased
    wooclap_name = Column(String(255), nullable=True)
    in_file = Column(Integer, nullable=False, default=1)
    score = Column(Float, nullable=True)
    max_score = Column(Float, nullable=True)
    # Question label -> the raw Wooclap answer ("V - ...", "X - ...", "/"), for Part 2.
    answers = Column(JSON, nullable=False, default=dict)
    present_override = Column(Integer, nullable=True)  # NULL = no correction, 1 = present, 0 = absent
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=True)
