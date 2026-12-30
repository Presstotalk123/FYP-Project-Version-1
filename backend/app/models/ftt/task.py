from sqlalchemy import Column, Integer, String, Date, DateTime, Enum as SQLEnum, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
from app.models.ftt.shared_enums import WorkItemStatus, WorkItemPriority

class Task(Base):
    """A task stores work item created by COURSE_COORDINATOR within a course for a specific STAFF user (TUTOR or TA) to complete."""
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(100), nullable=False)
    description = Column(String, nullable=True)
    due_date = Column(Date, nullable=True)
    status = Column(SQLEnum(WorkItemStatus, values_callable=lambda values: [value.value for value in values]), nullable=False, default=WorkItemStatus.OPEN)
    priority = Column(SQLEnum(WorkItemPriority, values_callable=lambda values: [value.value for value in values]), nullable=False, default=WorkItemPriority.MEDIUM)
    created_by_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)
    assignee_staff_id = Column(Integer, ForeignKey("course_staff_assignments.id"), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    last_follow_up_at = Column(DateTime(timezone=True), nullable=True)

    # Soft delete
    is_deleted = Column(Integer, default=0, nullable=False) # 0/1 = False/True

    # Relationship
    created_by = relationship("CourseStaffAssignment", back_populates="tasks", foreign_keys="Task.created_by_staff_id")
    assignee = relationship("CourseStaffAssignment", back_populates="tasks_", foreign_keys="Task.assignee_staff_id",)
    files = relationship("File", back_populates="task")
    comments = relationship("Comment", back_populates="task")
    student_associations = relationship("TaskStudent", back_populates="task", cascade="all, delete-orphan", order_by="TaskStudent.id")
    class_associations = relationship("TaskClass", back_populates="task", cascade="all, delete-orphan", order_by="TaskClass.id")

    @property
    def student_ids(self) -> list[int]:
        return [association.student_id for association in self.student_associations]

    @property
    def student_names(self) -> list[str]:
        names = []
        for association in self.student_associations:
            enrolment = association.enrolment
            student = enrolment.ftt_student if enrolment else None
            if student:
                names.append(f"{student.name or student.email} · {student.email}")
        return names

    @property
    def class_ids(self) -> list[int]:
        return [association.class_id for association in self.class_associations]

