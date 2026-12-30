from datetime import datetime, date
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

class TimesheetEntryBase(BaseModel):
    """Fields shared by timesheet entry create and response schemas."""
    date: date = Field(..., description="Date of the work done by the staff.",)
    hours: Decimal = Field(..., ge=0, description="Number of hours worked by the staff.",)
    class_details: str = Field(..., min_length=1, max_length=20, description="Class details of the timesheet entry (e.g. TUT - SCMA).",)
    week_number: int = Field(..., ge=1, description="Week number of the work done by staff.",)
    description: str | None = Field(default=None, description="Additional description for the timesheet entry.",)

    @field_validator("class_details", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class TimesheetEntryCreate(TimesheetEntryBase):
    """Request body for creating a timesheet entry."""

class TimesheetEntryUpdate(BaseModel):
    """Request body for updating a timesheet."""
    date: date |None = Field(default=None, description="Replacement date of the work done by the staff.",)
    hours: Decimal | None = Field(default=None, ge=0, description="Replacement number of hours worked by the staff.",)
    class_details: str | None = Field(default=None, min_length=1, max_length=20, description="Replacement class details of the timesheet entry (e.g. TUT - SCMA).",)
    week_number: int | None = Field(default=None, ge=1, description="Replacement week number of the work done by staff.",)
    description: str | None = Field(default=None, description="Replacement additional description for the timesheet entry.",)
    
    @field_validator("class_details", mode="before")
    @classmethod
    def strip_content(cls, value: Any | None) -> Any | None:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class TimesheetEntryResponse(TimesheetEntryBase):
    """Timesheet entry returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime