from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_admin_role
from app.models.course_instance import CourseInstance 
from app.models.course_staff_assignment import (CourseStaffAssignment, StaffAssignmentStatus,)
from app.models.user import User, UserRole
from app.schemas.course_staff_assignment import (CourseStaffAssignmentCreate, CourseStaffAssignmentResponse, CourseStaffAssignmentUpdate,)

router = APIRouter(
    prefix="/course-staff-assignments",
    tags=["course-staff-assignments"],
)

@router.get("", response_model=list[CourseStaffAssignmentResponse])
def list_course_staff_assignment(
    course_instance_id: int | None = Query(default=None, gt=0),
    user_id: int | None = Query(default=None, gt=0),
    include_deleted: bool = Query(default=False),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
): 
    """List staff assignments, optionally filtered by course instance and/or user."""
    if course_instance_id is None and user_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide course_instance_id, user_id, or both to filter assignments.",)

    query = db.query(CourseStaffAssignment)
    if course_instance_id is not None:
        query = query.filter(CourseStaffAssignment.course_instance_id == course_instance_id)
    if user_id is not None:
        query = query.filter(CourseStaffAssignment.user_id == user_id)
    if not include_deleted:
        query = query.filter(CourseStaffAssignment.is_deleted == 0)
    
    return query.order_by(CourseStaffAssignment.id).all()

@router.post("", response_model=CourseStaffAssignmentResponse, status_code=status.HTTP_201_CREATED,)
def create_course_staff_assignment(
    payload: CourseStaffAssignmentCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
):
    """Assign an active global STAFF user a course role in an existing course instance."""
    target_user = db.query(User).filter(User.id == payload.user_id).first()
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.",)
     
    if target_user.role != UserRole.STAFF or target_user.is_active != 1:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The assigned user must be an active STAFF user.",)

    instance = (
        db.query(CourseInstance).filter(
            CourseInstance.id == payload.course_instance_id, 
            CourseInstance.is_deleted == 0,
        ).first()
    )
    if instance is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active course instance not found.",)

    existing = (
        db.query(CourseStaffAssignment).filter(
            CourseStaffAssignment.user_id == payload.user_id,
            CourseStaffAssignment.course_instance_id == payload.course_instance_id,
        ).first()
    )
    if existing is not None:
        if existing.is_deleted == 1:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This STAFF user assignment has been deleted already. Restore or correct it instead of creating another.",)

        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This STAFF user already has an assignment for this course instance. Update the existing assignment instead.",)
    
    assignment = CourseStaffAssignment(
        user_id=payload.user_id,
        course_instance_id=payload.course_instance_id,
        course_role=payload.course_role,
        status=StaffAssignmentStatus.ACTIVE,
        is_deleted=0,
    )
    db.add(assignment)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()

        # A concurrent request may have created the unique assignment after our check.

        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An assignment for this user and course instance already exists.",) from exc
    
    db.refresh(assignment)
    
    return assignment

@router.patch("/{assignment_id}", response_model=CourseStaffAssignmentResponse,)
def update_course_staff_assignment(
    assignment_id: int, 
    payload: CourseStaffAssignmentUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
):
    """Update the course role, lifecycle status (ACTIVE/COMPLETED/REVOKED), or deletion flag of an existing staff assignment."""
    assignment = (
       db.query(CourseStaffAssignment).filter(CourseStaffAssignment.id == assignment_id).first() 
    )
    if assignment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course staff assignment not found.",)
    
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide at least one field to update.",)

    if any(value is None for value in updates.values()):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Update fields cannot be null.",)
    
    try:
        for field, value in updates.items():
            setattr(assignment, field, value)
        db.commit()
        db.refresh(assignment)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The update conflicts with an existing database record.",) from exc

    return assignment
