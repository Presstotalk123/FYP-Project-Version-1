from sqlalchemy import Column, Integer, String, DateTime, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base

class Course(Base):
    """A course entity stores reusable course information, independent of a particular academic year and semester."""
    __tablename__ = "courses"
    __table_args__ = (
        UniqueConstraint("course_code", name="uq_courses_course_code"),
    )

    id = Column(Integer, primary_key=True, index=True)
    course_code = Column(String(100), nullable=False)  
    course_name = Column(String(255), nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
    
    # Soft delete
    is_deleted = Column(Integer, default=0, nullable=False) 

    # Relationships
    course_instances = relationship("CourseInstance", back_populates="course")