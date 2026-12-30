from sqlalchemy import Column, Integer, String, DateTime, Enum as SQLEnum, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class TimesheetAction(str, enum.Enum):
    """Timesheet action enumeration."""
    APPROVER_ASSIGNED = "approvers_assigned"
    SUBMITTED = "submitted"
    APPROVED = "approved"
    RECALLED = "recalled"
    REJECTED = "rejected"
    REVOKE_APROVAL = "revoke_approval"
    UNDO_REJECTION = "undo_rejection"

class TimesheetLog(Base):
    """Timesheet logs stores an audit trail of actions performed on a timesheet."""
    __tablename__ = "timesheet_logs"

    id = Column(Integer, primary_key=True, index=True)
    timesheet_id = Column(Integer, ForeignKey("timesheets.id"), nullable=False)
    action = Column(SQLEnum(TimesheetAction, values_callable=lambda values: [value.value for value in values]), nullable=False)
    actor_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)
    action_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    details = Column(String, nullable=True)

    # Relationships
    timesheet = relationship("Timesheet", back_populates="timesheet_logs")