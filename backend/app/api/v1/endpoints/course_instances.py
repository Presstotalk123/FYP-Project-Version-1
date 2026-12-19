from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_admin_role
from app.models.course import Course
from app.models.course_instance import CourseInstance
from app.models.user import User
from app.schemas.course_instance import CourseInstanceCreate, CourseInstanceResponse, CourseInstanceUpdate

router = APIRouter(prefix="/course-instances", tags=["course-instances"])


@router.get("")
def list_course_instances_for_admin(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> list[dict[str, int | str]]:
    """List active course instances with course details for admin selection."""
    rows = (
        db.query(CourseInstance, Course).join(
            Course, 
            Course.id == CourseInstance.course_id).filter(
                CourseInstance.is_deleted == 0, 
                Course.is_deleted == 0,
        ).order_by(
            Course.course_code,
            CourseInstance.academic_year,
            CourseInstance.semester,
        ).all()
    )

    return [
        {
            "id": instance.id,
            "course_id": course.id,
            "course_code": course.course_code,
            "course_name": course.course_name,
            "academic_year": instance.academic_year,
            "semester": instance.semester,
            "status": instance.status.value,
        } for instance, course in rows
    ]


@router.post("", response_model=CourseInstanceResponse, status_code=status.HTTP_201_CREATED)
def create_course_instance(
    payload: CourseInstanceCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> CourseInstance:
    """Create an instance for an existing, non-deleted course."""
    course = (
        db.query(Course)
        .filter(Course.id == payload.course_id, Course.is_deleted == 0)
        .first()
    )
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active course not found.",
        )

    academic_year = payload.academic_year.strip()
    semester = payload.semester.strip()
    existing = (
        db.query(CourseInstance)
        .filter(
            CourseInstance.course_id == payload.course_id,
            CourseInstance.academic_year == academic_year,
            CourseInstance.semester == semester,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course instance already exists for this course, academic year, and semester.",
        )

    instance = CourseInstance(
        course_id=payload.course_id,
        academic_year=academic_year,
        semester=semester,
        status=payload.status,
        is_deleted=0,
    )
    db.add(instance)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A course instance already exists for this course, academic year, and semester.",
        ) from exc

    db.refresh(instance)
    return instance


@router.patch("/{instance_id}", response_model=CourseInstanceResponse)
def update_course_instance(
    instance_id: int,
    payload: CourseInstanceUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> CourseInstance:
    instance = db.query(CourseInstance).filter(
        CourseInstance.id == instance_id, CourseInstance.is_deleted == 0
    ).first()
    if instance is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course instance not found.")
    changes = payload.model_dump(exclude_unset=True, exclude={"is_deleted"})
    course_id = changes.get("course_id", instance.course_id)
    if "course_id" in changes:
        if not db.query(Course).filter(Course.id == course_id, Course.is_deleted == 0).first():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active course not found.")
    academic_year = changes.get("academic_year", instance.academic_year)
    semester = changes.get("semester", instance.semester)
    duplicate = db.query(CourseInstance).filter(
        CourseInstance.course_id == course_id,
        CourseInstance.academic_year == academic_year,
        CourseInstance.semester == semester,
        CourseInstance.id != instance_id,
        CourseInstance.is_deleted == 0,
    ).first()
    if duplicate:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A course instance already exists for this course, academic year, and semester.")
    for field, value in changes.items():
        setattr(instance, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A course instance already exists for this course, academic year, and semester.") from exc
    db.refresh(instance)
    return instance


@router.delete("/{instance_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course_instance(
    instance_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin_role),
) -> None:
    instance = db.query(CourseInstance).filter(
        CourseInstance.id == instance_id, CourseInstance.is_deleted == 0
    ).first()
    if instance is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course instance not found.")
    instance.is_deleted = 1
    db.commit()
