from sqlalchemy import Column, Integer, String, DateTime, Enum as SQLEnum, ForeignKey, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class CourseInstanceStatus(str, enum.Enum):
    """Course instance status enumeration"""
    CANCELLED = "cancelled"
    ACTIVE = "active" # Default
    COMPLETED = "completed"

class CourseInstance(Base):
    """Course instance is a specific instance of a course for a particular academic period"""
    __tablename__ = "course_instances"
    __table_args__ = (
        UniqueConstraint(
            "course_id", 
            "academic_year",
            "semester",
            name="uq_course_instances_course_year_semester",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False)
    academic_year = Column(String, nullable=False) # E.g. AY25/26
    semester = Column(String, nullable=False) # E.g. SEM 1
    status = Column(SQLEnum(CourseInstanceStatus, values_callable=lambda values: [value.value for value in values]), nullable=False, default=CourseInstanceStatus.ACTIVE)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Soft delete
    is_deleted = Column(Integer, default=0, nullable=False) # 0/1 = False/True

    # Relationships
    course = relationship("Course", back_populates="course_instances")
    student_enrolments = relationship("CourseStudentEnrolment", back_populates="course_instance")
    staff_assignments = relationship("CourseStaffAssignment", back_populates="course_instance")
    classes = relationship("Class", back_populates="course_instance")