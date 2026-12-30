from sqlalchemy import Column, Integer, String, DateTime, Enum as SQLEnum, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class ClassType(str, enum.Enum):
    """Class type enumeration"""
    TUT = "tut"
    LAB = "lab"


class Class(Base):
    """A class represents tutorial groups or lab groups within a course instance."""
    __tablename__ = "classes"
    
    id = Column(Integer, primary_key=True, index=True)
    course_instance_id = Column(Integer, ForeignKey("course_instances.id"), nullable=False)
    class_type = Column(SQLEnum(ClassType, values_callable=lambda values: [value.value for value in values]), nullable=False)
    class_group = Column(String, nullable=False)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Soft delete
    is_deleted = Column(Integer, default=0, nullable=False) # 0/1 = False/True

    # Relationships
    course_instance = relationship("CourseInstance", back_populates="classes")
    student_enrolments = relationship("CourseStudentEnrolment", back_populates="class_")
