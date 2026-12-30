from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from app.models.course_staff_assignment import CourseInstanceRole, StaffAssignmentStatus

class CourseStaffAssignmentBase(BaseModel):
    """Fields shared by staff-assignment create and response schemas."""
    user_id: int = Field(..., gt=0, description="ID of staff assigned to a course instance.",)
    course_instance_id: int = Field(..., gt=0, description="ID of course instance.",)

class CourseStaffAssignmentCreate(CourseStaffAssignmentBase):
    """Request body for assigning staff to a course instance."""
    course_role: CourseInstanceRole = Field(..., description="Course role assigned to the staff member.",)

class CourseStaffAssignmentUpdate(BaseModel):
    """Request body for updating fields in a staff assignment (optionally)."""
    course_role: CourseInstanceRole | None = Field(default=None, description="Replacement staff course assigned role.",)
    status: StaffAssignmentStatus | None = Field(default=None, description="Replacement staff assignment status.",)
    is_deleted: int | None = Field(default=None, ge=0, le=1, description="Soft-delete flag: 0 means active and 1 means deleted.",)

class CourseStaffAssignmentResponse(CourseStaffAssignmentBase):
    """Staff assignment returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    course_role: CourseInstanceRole
    status: StaffAssignmentStatus
    created_at: datetime
    updated_at: datetime
    is_deleted: int