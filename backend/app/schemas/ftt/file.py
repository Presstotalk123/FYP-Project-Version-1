from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Any

class FileBase(BaseModel):
    """Fields shared by file create and response schemas."""
    url: str = Field(..., min_length=1, description="URL of the file attachment.",)
    file_name: str = Field(..., min_length=1, description="Name of the file attachment.",)

    @field_validator("url", "file_name", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip() if isinstance(value, str) else value  

class FileCreate(FileBase):
    """Request body for attaching a file."""
    file_comment: str = Field(..., min_length=1, description="Additional comment for the file attached.",)
    
    @field_validator("file_comment", mode="before")
    @classmethod
    def strip_content(cls, value: Any) -> Any:
        """Deletes all leading and trailing whitespaces."""
        return value.strip()  if isinstance(value, str) else value

    # task_id: int | None = Field(default=None, gt=0, description="ID of task that the file is attached for.",)
    # ticket_id: int | None = Field(default=None, gt=0, description="ID of ticket that the file is attached for.",)

    # @model_validator(mode="after")
    # def require_exactly_one_parent(self):
    #     if (self.task_id is None) == (self.ticket_id is None):
    #         raise ValueError("Provide exactly one of task id or ticket id.")
    #     return self

class FileResponse(FileBase):
    """File returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_comment: str
