from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from app.models.ftt.timesheet_log import TimesheetAction

class TimesheetLogResponse(BaseModel):
    """Timesheet log returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    action: TimesheetAction = Field(..., description="Action that was taken on the timesheet.",)
    actor_staff_id: int = Field(..., gt=0, description="ID of the actor that took the action on the timesheet.",)
    action_timestamp: datetime
    details: str | None = Field(default=None, description="Details of the timesheet action.",)

