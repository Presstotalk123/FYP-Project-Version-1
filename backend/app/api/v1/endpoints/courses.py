from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_admin_role
from app.models.course import Course
from app.models.user import User
from app.schemas.course import CourseCreate, CourseResponse, CourseUpdate

router = APIRouter(prefix="/courses", tags=["courses"])


@router.get("", response_model=list[CourseResponse])
def list_courses(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> list[Course]:
    """List non-deleted courses for admin course setup."""
    return (
        db.query(Course)
        .filter(Course.is_deleted == 0)
        .order_by(Course.course_code)
        .all()
    )


@router.post("", response_model=CourseResponse, status_code=status.HTTP_201_CREATED)
def create_course(
    payload: CourseCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> Course:
    """Create a course and rejecting duplicate course codes."""
    course_code = payload.course_code.strip()
    course_name = payload.course_name.strip()

    existing = db.query(Course).filter(Course.course_code == course_code).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course with this course code already exists.",
        )

    course = Course(course_code=course_code, course_name=course_name, is_deleted=0)
    db.add(course)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course with this course code already exists.",
        ) from exc

    db.refresh(course)
    return course


@router.patch("/{course_id}", response_model=CourseResponse)
def update_course(
    course_id: int,
    payload: CourseUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> Course:
    """Update an existing course code and/or display name."""
    course = db.query(Course).filter(Course.id == course_id, Course.is_deleted == 0).first()
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")

    changes = payload.model_dump(exclude_unset=True, exclude={"is_deleted"})
    if "course_code" in changes:
        duplicate = db.query(Course).filter(
            Course.course_code == changes["course_code"], Course.id != course_id
        ).first()
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A course with this course code already exists.",
            )
    for field, value in changes.items():
        setattr(course, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course with this course code already exists.",
        ) from exc
    db.refresh(course)
    return course


@router.delete("/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(
    course_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> None:
    """Soft-delete a course from admin-facing selection lists."""
    course = db.query(Course).filter(Course.id == course_id, Course.is_deleted == 0).first()
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")
    course.is_deleted = 1
    db.commit()
