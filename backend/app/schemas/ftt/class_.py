from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.ftt.class_ import ClassType

class ClassBase(BaseModel):
    """Fields shared by class create, update, and response schemas."""
    course_instance_id: int = Field(..., gt=0, description="ID of the course instance.",)
    class_type: ClassType = Field(..., description="Class type (Tut or Lab).",)
    class_group: str = Field(..., min_length=1, description="Specific class group (e.g. SCMA).",)

    @field_validator("class_group", mode="before")
    @classmethod
    def strip_content(cls, value: str) -> str:
        """Deletes all leading and trailing whitespaces."""
        return value.strip()  

class ClassCreate(ClassBase): 
    """Request body for creating a class."""

class ClassUpdate(BaseModel):
    """Request body for updating the fields of a class."""
    course_instance_id: int | None = Field(default=None, gt=0, description="Replacement for the course instance ID.",)
    class_type: ClassType | None = Field(default=None, description="Replacement for class type.",)
    class_group: str | None = Field(default=None, min_length=1, description="Replacement for class group.",)
    is_deleted: int | None = Field(default=None, ge=0, le=1, description="Soft delete: 0 means false and 1 means true.",)
    
    @field_validator("class_group", mode="before")
    @classmethod
    def strip_content(cls, value: str | None) -> str | None:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class ClassResponse(ClassBase):
    """Class returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime
    is_deleted: int
