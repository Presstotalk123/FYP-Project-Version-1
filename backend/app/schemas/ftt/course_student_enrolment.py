from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from app.models.ftt.course_student_enrolment import StudentEnrolmentStatus

class CourseStudentEnrolmentBase(BaseModel):
    """Fields shared by course student enrolment create, update, and response schemas."""
    ftt_student_id: int = Field(..., gt=0, description="ID of the enrolled FTT student profile.",)
    course_instance_id: int = Field(..., gt=0, description="ID of the course instance.",)

class CourseStudentEnrolmentCreate(CourseStudentEnrolmentBase):
    """Request body for enrolling a student in a course instance."""
    status: StudentEnrolmentStatus = Field(default=StudentEnrolmentStatus.ACTIVE, description="Current student enrolment status.",)

class CourseStudentEnrolmentUpdate(BaseModel):
    """Request body for updating fields of course student enrolment (optionally)."""
    status: StudentEnrolmentStatus | None = Field(default=None, description="Replacement student enrolment status.",)

class CourseStudentEnrolmentResponse(CourseStudentEnrolmentBase):
    """Student enrolment returned by API."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: StudentEnrolmentStatus
    created_at: datetime
    updated_at: datetime
