from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

from app.models.ftt.shared_enums import WorkItemStatus, WorkItemPriority
from app.models.ftt.ticket import TicketCategory

class TicketBase(BaseModel):
    """Fields shared by ticket create and response schemas."""
    title: str = Field(..., min_length=1, max_length=100, description="Title of the ticket.",)
    description: str | None = Field(default=None, description="Description of the ticket.",)
    due_date: date | None = Field(default=None, description="Optional due date of the ticket.",)
    assignee_staff_id: int = Field(..., gt=0, description="ID of the staff assigned to the ticket.",)
    student_ids: list[int] | None = Field(default=None, description="Complete set of associated course enrolment IDs.")
    class_ids: list[int] = Field(default_factory=list, description="Associated class IDs.")
    
    @field_validator("title", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class TicketCreate(TicketBase):
    """Request body for creating a ticket."""
    category: TicketCategory = Field(..., description="Ticket category of the ticket.",)
    status: WorkItemStatus = Field(default=WorkItemStatus.OPEN, description="Current status of ticket.",)
    priority: WorkItemPriority = Field(default=WorkItemPriority.MEDIUM, description="Current priority of ticket.",)

class TicketUpdate(BaseModel):
    """Request body for updating fields in a ticket."""
    title: str | None = Field(default=None, min_length=1, max_length=100, description="Replacement for ticket title.",)
    description: str | None = Field(default=None, description="Replacement description of ticket description.",)
    due_date: date | None = Field(default=None, description="Replacement due date for the ticket.",)
    status: WorkItemStatus | None = Field(default=None, description="Replacement status for ticket.",)
    priority: WorkItemPriority | None = Field(default=None, description="Replacement priority for ticket.",)
    assignee_staff_id: int | None = Field(default=None, gt=0, description="Replacement ID for staff assigned to complete ticket.",)
    student_ids: list[int] | None = Field(default=None, description="Complete replacement set of associated course enrolment IDs.")
    class_ids: list[int] | None = Field(default=None, description="Complete replacement set of associated class IDs.")
    is_deleted: int | None = Field(default=None, ge=0, le=1, description="Soft delete: 0 means false and 1 means true.",)

    @field_validator("title", mode="before")
    @classmethod
    def strip_content(cls, value: Any | None) -> Any | None:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class TicketResponse(TicketBase):
    """Ticket returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    category: TicketCategory
    status: WorkItemStatus
    priority: WorkItemPriority
    created_by_staff_id: int
    created_at: datetime
    updated_at: datetime
    last_follow_up_at: datetime | None = None
    is_deleted: int
