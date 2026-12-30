from sqlalchemy import Column, Integer, Numeric, String, DateTime, Enum as SQLEnum, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class TimesheetStatus(str, enum.Enum):
    """Timesheet status enumeration."""
    DRAFT = "draft" # Default; timesheet entry can be deleted if timesheet is a draft
    SUBMITTED = "submitted"
    PENDING_APPROVAL = "pending_approval"
    APPROVED = "approved"
    REJECTED = "rejected" # timesheet entry can be deleted if timesheet is rejected

class Timesheet(Base):
    """A timesheet represents a record submitted by a TUTOR or a TA. It acts as the parent record for multiple timesheet entries."""
    __tablename__ = "timesheets"

    id = Column(Integer, primary_key=True, index=True)
    created_by_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)
    status = Column(SQLEnum(TimesheetStatus, values_callable=lambda values: [value.value for value in values]), nullable=False)
    total_hours = Column(Numeric(10, 2), nullable=False)
    rejection_reason = Column(String, nullable=True)
    approver_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    created_by = relationship("CourseStaffAssignment", back_populates="timesheets_created", foreign_keys=[created_by_staff_id],)
    approver = relationship("CourseStaffAssignment", back_populates="timesheets_to_approve", foreign_keys=[approver_staff_id],)
    timesheet_entries = relationship("TimesheetEntry", back_populates="timesheet")
    timesheet_logs = relationship("TimesheetLog", back_populates="timesheet")


