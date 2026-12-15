from sqlalchemy import Column, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import relationship

from app.database import Base


class TaskStudent(Base):
    __tablename__ = "task_students"
    __table_args__ = (UniqueConstraint("task_id", "student_id", name="uq_task_students_task_student"),)

    id = Column(Integer, primary_key=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("course_student_enrolments.id", ondelete="CASCADE"), nullable=False, index=True)
    
    # Relationships
    task = relationship("Task", back_populates="student_associations")
    enrolment = relationship("CourseStudentEnrolment")
