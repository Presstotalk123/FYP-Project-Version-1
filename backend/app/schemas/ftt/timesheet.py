from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

from app.models.ftt.timesheet import TimesheetStatus

class TimesheetBase(BaseModel):
    """Fields shared by timesheet create and response schemas."""
    approver_staff_id: int = Field(..., gt=0, description="Staff assignment ID that will approve the timesheet.",)

class TimesheetCreate(TimesheetBase):
    """Request body to create a draft timesheet."""
    status: TimesheetStatus = Field(default=TimesheetStatus.DRAFT, description="Timesheet status.",)

class TimesheetUpdate(BaseModel):
    """Request body for updating a timesheet."""
    approver_staff_id: int = Field(defalt=None, gt=0, description="Replacement staff assignment ID that will approve the timesheet.",)
    status: TimsheetStatus | None = Field(default=None, description="Replacement timesheet status.",)
    rejection_reason: str | None = Field(default=None, min_length=1, description="Replacement rejection reason.",)

    @field_validator("rejection_reason", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class TimesheetResponse(TimesheetBase):
    """Timesheet returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: WorkItemStatus
    priority: WorkItemPriority
    created_by_staff_id: int
    total_hours: Decimal = Field(..., ge=0, descriptipno="Total hours recorded on the timesheet.")
    rejection_reason: str | None
    created_at: datetime
    updated_at: datetime