from sqlalchemy import Column, Integer, DateTime, Enum as SQLEnum, UniqueConstraint, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class StudentEnrolmentStatus(str, enum.Enum):
    DROPPED = "dropped"
    ACTIVE = "active" # Default
    COMPLETED = "completed"

class CourseStudentEnrolment(Base):
    """Course student enrolment represents a relationship between a student and a course instance."""
    __tablename__ = "course_student_enrolments"
    __table_args__ = (
        UniqueConstraint("ftt_student_id", "course_instance_id", "class_id", name="uq_student_course_instance_class"),
    )

    id = Column(Integer, primary_key=True, index=True)
    ftt_student_id = Column(Integer, ForeignKey("ftt_students.id"), nullable=False, index=True)
    course_instance_id = Column(Integer, ForeignKey("course_instances.id"), nullable=False, index=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=True)
    status = Column(SQLEnum(StudentEnrolmentStatus, values_callable=lambda values: [value.value for value in values]), nullable=False, default=StudentEnrolmentStatus.ACTIVE)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    ftt_student = relationship("FTTStudent", back_populates="course_student_enrolments")
    course_instance = relationship("CourseInstance", back_populates="student_enrolments")
    class_ = relationship("Class", back_populates="student_enrolments")
