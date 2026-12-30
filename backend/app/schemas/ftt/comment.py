from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

class CommentBase(BaseModel):
    """Fields shared by comment create and response schemas."""
    content: str = Field(..., min_length=1, description="Content of the comment.",)
    
    @field_validator("content", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value

class CommentCreate(CommentBase):
    """Request body for creating a comment."""
    # task_id: int | None = Field(default=None, gt=0, description="ID of task that the comment is posted for.",)
    # ticket_id: int | None = Field(default=None, gt=0, description="ID of ticket that the comment is posted for.",)

    # @model_validator(mode="after")
    # def require_exactly_one_parent(self):
    #     if (self.task_id is None) == (self.ticket_id is None):
    #         raise ValueError("Provide exactly one of task id or ticket id.")
    #     return self

class CommentResponse(CommentBase):
    """Comment returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    author_id: int
    created_at_timestamp: datetime
    author_email: str | None = None
