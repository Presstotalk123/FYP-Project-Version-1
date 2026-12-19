from sqlalchemy import Column, Integer, String, DateTime, Date, Enum as SQLEnum, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum
from app.models.ftt.shared_enums import WorkItemStatus, WorkItemPriority

class TicketCategory(str, enum.Enum):
    """Ticket category enumeration"""
    ASSIGNMENT = "assignment"
    EXAM = "exam"
    PROJECT = "project"
    QUIZ = "quiz"
    LAB = "lab"
    OTHERS = "others"

class Ticket(Base):
    """A ticket stores issues raised by TUTOR or TA and is assigned to a COURSE_COORDINATOR to manage."""
    __tablename__ = "tickets"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(100), nullable=False)
    description = Column(String, nullable=True)
    due_date = Column(Date, nullable=True)
    category = Column(SQLEnum(TicketCategory, values_callable=lambda values: [value.value for value in values]), nullable=False)
    status = Column(SQLEnum(WorkItemStatus, values_callable=lambda values: [value.value for value in values]), nullable=False, default=WorkItemStatus.OPEN)
    priority = Column(SQLEnum(WorkItemPriority, values_callable=lambda values: [value.value for value in values]), nullable=False, default=WorkItemPriority.MEDIUM)
    created_by_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)
    assignee_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    last_follow_up_at = Column(DateTime(timezone=True), nullable=True)

    # Soft delete
    is_deleted = Column(Integer, default=0, nullable=False) # 0/1 = False/True

    # Relationships
    created_by = relationship("CourseStaffAssignment", back_populates="tickets", foreign_keys="Ticket.created_by_staff_id",)
    assignee = relationship("CourseStaffAssignment", back_populates="tickets_", foreign_keys="Ticket.assignee_staff_id",)
    files = relationship("File", back_populates="ticket")
    comments = relationship("Comment", back_populates="ticket")
    student_associations = relationship("TicketStudent", back_populates="ticket", cascade="all, delete-orphan", order_by="TicketStudent.id")
    class_associations = relationship("TicketClass", back_populates="ticket", cascade="all, delete-orphan", order_by="TicketClass.id")

    @property
    def student_ids(self) -> list[int]:
        return [association.student_id for association in self.student_associations]

    @property
    def class_ids(self) -> list[int]:
        return [association.class_id for association in self.class_associations]

