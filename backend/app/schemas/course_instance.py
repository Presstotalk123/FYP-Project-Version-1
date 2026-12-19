from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

from app.models.course_instance import CourseInstanceStatus

class CourseInstanceBase(BaseModel):
    """Fields shared by course instance create, update, and response schemas."""
    course_id: int = Field(..., gt=0, description="ID of the reusable course.",)
    academic_year: str = Field(..., min_length=1, max_length=20, description="Academic year of the course instance, for example, AY26/27.",)
    semester: str = Field(..., min_length=1, max_length=20, description="Academic semester of the course instance, for example, SEM1.",)
    
    @field_validator("academic_year", "semester", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class CourseInstanceCreate(CourseInstanceBase):
    """Request body for creating a course instance."""
    status: CourseInstanceStatus = Field(default=CourseInstanceStatus.ACTIVE, description="Current lifecycle status of the course instance.",)

class CourseInstanceUpdate(BaseModel):
    """Request body for updating fields of a course instance (optionally)."""
    course_id: int | None = Field(default=None, gt=0, description="Replacement reusable-course ID.",)
    academic_year: str | None = Field(default=None, min_length=1, max_length=20, description="Replacement academic year.",)
    semester: str | None = Field(default=None, min_length=1, max_length=20, description="Replacement academic semester.",)
    status: CourseInstanceStatus | None = Field(default=None, description="Replacement course instance lifecycle status.")
    is_deleted: int | None = Field(default=None, ge=0, le=1, description="Soft-delete flag: 0 means active and 1 means deleted.",)
    
    @field_validator("academic_year", "semester", mode="before")
    @classmethod
    def strip_content(cls, value: Any | None) -> Any | None:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class CourseInstanceResponse(CourseInstanceBase):
    """Course instance returned by the API."""
  
    id: int
    status: CourseInstanceStatus
    created_at: datetime
    updated_at: datetime
    is_deleted: int