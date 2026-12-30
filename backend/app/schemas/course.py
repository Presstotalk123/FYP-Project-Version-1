from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict, field_validator
from typing import Any

class CourseBase(BaseModel):
    """Fields shared by course create and response schemas."""
    course_code: str = Field(..., min_length=1, max_length=100, description="Unique course code for a specific course, for example, SC2207.", )
    course_name: str = Field(..., min_length=1, max_length=255, description="Official display of the course name, for example, Introcduction to Databases.",)
    
    @field_validator("course_code", "course_name", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class CourseCreate(CourseBase):
    """Request body for creating a course."""

class CourseUpdate(BaseModel):
    """Request body for updating the fields of a course (optionally)."""
    course_code: str | None = Field(default=None, min_length=1, max_length=100, description="Replacement course code.",)
    course_name: str | None = Field(default=None, min_length=1, max_length=255, description="Replacement for course display name.",)
    is_deleted: int | None = Field(default=None, ge=0, le=1, description="Soft-delete flag: 0 means active and 1 means deleted.",)

    @field_validator("course_code", "course_name", mode="before")
    @classmethod
    def strip_content(cls, value: Any | None) -> Any | None:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class CourseResponse(CourseBase):
    """Course returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime
    is_deleted: int
