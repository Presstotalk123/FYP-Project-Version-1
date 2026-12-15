from sqlalchemy import Column, Integer, DateTime, Enum as SQLEnum, ForeignKey, Index, text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class CourseInstanceRole(str, enum.Enum):
    """Course instance role enumeration"""
    COURSE_COORDINATOR = "course_coordinator"
    TUTOR = "tutor"
    TA = "ta"
    LAB_TECH = "lab_tech"

class StaffAssignmentStatus(str, enum.Enum):
    """Staff assignment status enumaration"""
    ACTIVE = "active" # Default
    COMPLETED = "completed"
    REVOKED = "revoked"

class CourseStaffAssignment(Base):
    """Course staff assignment represents a relationship between a staff and a course instance."""
    __tablename__ = "course_staff_assignments"
    __table_args__ = (
        Index(
            "uq_staff_user_course_instance_active",
            "user_id", "course_instance_id", "course_role", unique=True,
            postgresql_where=text("is_deleted = 0 AND status = 'active'"),
            sqlite_where=text("is_deleted = 0 AND status = 'active'"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_instance_id = Column(Integer, ForeignKey("course_instances.id"), nullable=False)
    course_role = Column(SQLEnum(CourseInstanceRole, values_callable=lambda values: [value.value for value in values]), nullable=False)
    status = Column(SQLEnum(StaffAssignmentStatus, values_callable=lambda values: [value.value for value in values]), nullable=False, default=StaffAssignmentStatus.ACTIVE)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Soft delete
    is_deleted = Column(Integer, default = 0, nullable=False) # 0/1 = False/True
    
    # Relationships
    user = relationship("User", back_populates="course_staff_assignments")
    course_instance = relationship("CourseInstance", back_populates="staff_assignments")
    tasks = relationship("Task", back_populates="created_by", foreign_keys="Task.created_by_staff_id",)
    tasks_ = relationship("Task", back_populates="assignee", foreign_keys="Task.assignee_staff_id",)
    tickets = relationship("Ticket", back_populates="created_by", foreign_keys="Ticket.created_by_staff_id",)
    tickets_ = relationship("Ticket", back_populates="assignee", foreign_keys="Ticket.assignee_staff_id",)
    timesheets_created = relationship("Timesheet", back_populates="created_by", foreign_keys="Timesheet.created_by_staff_id",)
    timesheets_to_approve = relationship("Timesheet", back_populates="approver", foreign_keys="Timesheet.approver_staff_id",)
