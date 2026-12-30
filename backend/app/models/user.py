from sqlalchemy import Column, Integer, String, DateTime, Enum as SQLEnum
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum


class UserRole(str, enum.Enum):
    """User role enumeration"""
    STUDENT = "student"
    STAFF = "staff"
    ADMIN = "admin"


class User(Base):
    """User model for authentication and authorization"""
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(SQLEnum(UserRole, values_callable=lambda x: [e.value for e in x]), nullable=False, default=UserRole.STUDENT)
    name = Column(String(255), nullable=True, default=None)           # Optional display name
    class_group = Column(String(100), nullable=True, default=None)    # Optional class/tutorial group
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    is_active = Column(Integer, default=1)  # Using Integer for SQLite compatibility (0/1 for False/True)

    # Relationships
    course_staff_assignments = relationship("CourseStaffAssignment", back_populates="user")
    ftt_student_profile = relationship("FTTStudent", back_populates="user", uselist=False)

