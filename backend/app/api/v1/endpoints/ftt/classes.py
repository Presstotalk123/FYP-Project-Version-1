from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_course_roles
from app.models.course_staff_assignment import CourseInstanceRole
from app.models.ftt.class_ import Class
from app.models.ftt.course_student_enrolment import CourseStudentEnrolment, StudentEnrolmentStatus
from app.models.ftt.students import FTTStudent
from app.models.user import User, UserRole
from app.schemas.ftt.class_ import ClassCreate, ClassResponse, ClassUpdate
from app.services.excel_parser import parse_students_from_excel

router = APIRouter(prefix="/classes", tags=["ftt-classes"])


@router.get("/assigned")
def list_assigned_classes(
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)),
) -> list[dict]:
    """List active class rosters for an assigned tutor or TA."""
    rows = (
        db.query(Class, CourseStudentEnrolment, FTTStudent)
        .join(CourseStudentEnrolment, CourseStudentEnrolment.class_id == Class.id)
        .join(FTTStudent, FTTStudent.id == CourseStudentEnrolment.ftt_student_id)
        .filter(
            Class.course_instance_id == course_instance_id,
            Class.is_deleted == 0,
            CourseStudentEnrolment.course_instance_id == course_instance_id,
            CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
        )
        .order_by(Class.class_type, Class.class_group, FTTStudent.name, FTTStudent.email)
        .all()
    )
    classes: dict[int, dict] = {}
    for class_, enrolment, student in rows:
        item = classes.setdefault(class_.id, {
            "id": class_.id,
            "class_type": class_.class_type.value,
            "class_group": class_.class_group,
            "students": [],
        })
        item["students"].append({
            "student_id": student.id,
            "name": student.name,
            "email": student.email,
        })
    return list(classes.values())


def _get_active_class(db: Session, class_id: int, course_instance_id: int) -> Class:
    class_ = db.query(Class).filter(
        Class.id == class_id, Class.course_instance_id == course_instance_id, Class.is_deleted == 0,
    ).first()
    if class_ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found.")
    return class_


def _require_coordinator(user: User) -> None:
    # The generic dependency permits platform admins; class roster management is
    # intentionally restricted to actual staff with a coordinator assignment.
    if user.role != UserRole.STAFF:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course coordinator assignment is required.")


@router.get("/roster")
def list_class_roster(
    class_type: str = Query(..., pattern="^(tut|lab)$"),
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> list[dict]:
    _require_coordinator(current_user)
    rows = (
        db.query(CourseStudentEnrolment, FTTStudent, Class)
        .join(FTTStudent, FTTStudent.id == CourseStudentEnrolment.ftt_student_id)
        .outerjoin(Class, Class.id == CourseStudentEnrolment.class_id)
        .filter(
            CourseStudentEnrolment.course_instance_id == course_instance_id,
            CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
            Class.class_type == class_type,
            Class.is_deleted == 0,
        )
        .order_by(Class.class_group, FTTStudent.name, FTTStudent.email)
        .all()
    )
    return [{"enrolment_id": e.id, "student_id": u.id, "name": u.name, "email": u.email,
             "class_id": c.id, "class_type": c.class_type.value, "class_group": c.class_group}
            for e, u, c in rows]


@router.get("/roster/students")
def search_roster_students(
    course_instance_id: int = Query(..., gt=0),
    class_type: str = Query(..., pattern="^(tut|lab)$"),
    search: str = Query("", max_length=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> list[dict]:
    _require_coordinator(current_user)
    query = db.query(FTTStudent)
    if search.strip():
        term = f"%{search.strip()}%"
        query = query.filter((FTTStudent.name.ilike(term)) | (FTTStudent.email.ilike(term)))
    students = query.order_by(FTTStudent.name, FTTStudent.email).limit(50).all()
    enrolled_ids = {row[0] for row in db.query(CourseStudentEnrolment.ftt_student_id).join(
        Class, Class.id == CourseStudentEnrolment.class_id,
    ).filter(
        CourseStudentEnrolment.course_instance_id == course_instance_id,
        CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
        Class.class_type == class_type,
        Class.is_deleted == 0,
    ).all()}
    return [{"student_id": student.id, "name": student.name, "email": student.email,
             "enrolled": student.id in enrolled_ids} for student in students]


@router.post("/{class_id}/students/{student_id}", status_code=status.HTTP_201_CREATED)
def add_student_to_class(
    class_id: int,
    student_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> dict:
    _require_coordinator(current_user)
    class_ = _get_active_class(db, class_id, course_instance_id)
    student = db.query(FTTStudent).filter(FTTStudent.id == student_id).first()
    if student is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="FTT student profile not found.")
    enrolments = db.query(CourseStudentEnrolment).outerjoin(
        Class, Class.id == CourseStudentEnrolment.class_id,
    ).filter(CourseStudentEnrolment.ftt_student_id == student_id,
             CourseStudentEnrolment.course_instance_id == course_instance_id).all()
    existing = next((item for item in enrolments if item.class_id == class_id), None)
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Student is already assigned to this class.")
    same_type = next((item for item in enrolments if item.class_ is not None and item.class_.class_type == class_.class_type), None)
    if same_type:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Student is already assigned to another class of this type. Move them instead.")
    enrolment = next((item for item in enrolments if item.class_id is None), None)
    if enrolment is None:
        enrolment = CourseStudentEnrolment(ftt_student_id=student_id, course_instance_id=course_instance_id,
                                            status=StudentEnrolmentStatus.ACTIVE)
        db.add(enrolment)
    enrolment.class_id = class_id
    enrolment.status = StudentEnrolmentStatus.ACTIVE
    db.commit()
    return {"assigned": True}


@router.patch("/roster/{enrolment_id}")
def move_roster_student(
    enrolment_id: int,
    target_class_id: int = Query(..., gt=0),
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> dict:
    _require_coordinator(current_user)
    enrolment = db.query(CourseStudentEnrolment).filter(
        CourseStudentEnrolment.id == enrolment_id,
        CourseStudentEnrolment.course_instance_id == course_instance_id,
        CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
    ).first()
    target = _get_active_class(db, target_class_id, course_instance_id)
    if enrolment is None or enrolment.class_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student class assignment not found.")
    source = _get_active_class(db, enrolment.class_id, course_instance_id)
    if source.class_type != target.class_type:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Students can only be moved between classes of the same type.")
    enrolment.class_id = target_class_id
    db.commit()
    return {"moved": True}


@router.delete("/roster/{enrolment_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_roster_student(
    enrolment_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> None:
    _require_coordinator(current_user)
    enrolment = db.query(CourseStudentEnrolment).filter(
        CourseStudentEnrolment.id == enrolment_id,
        CourseStudentEnrolment.course_instance_id == course_instance_id,
        CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
    ).first()
    if enrolment is None or enrolment.class_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student class assignment not found.")
    enrolment.class_id = None
    db.commit()


@router.post("/roster/upload")
async def upload_class_roster(
    course_instance_id: int = Query(..., gt=0),
    class_type: str = Query(..., pattern="^(tut|lab)$"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> dict:
    _require_coordinator(current_user)
    try:
        parsed = parse_students_from_excel(await file.read(), file.filename or "roster.xlsx")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not parse roster: {exc}") from exc
    if not parsed:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No students were found in the spreadsheet.")

    # Resolve or create the course's class groups before updating any enrolments.
    groups = sorted({str(row.get("class_group") or "").strip() for row in parsed if str(row.get("class_group") or "").strip()})
    if not groups:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No class groups were found in the spreadsheet.")
    class_by_group: dict[str, Class] = {}
    for group in groups:
        class_ = db.query(Class).filter(Class.course_instance_id == course_instance_id,
            Class.class_type == class_type, Class.class_group == group, Class.is_deleted == 0).first()
        if class_ is None:
            class_ = Class(course_instance_id=course_instance_id, class_type=class_type, class_group=group, is_deleted=0)
            db.add(class_)
            db.flush()
        class_by_group[group] = class_

    assigned = 0
    not_found: list[dict[str, str]] = []
    duplicate_emails: set[str] = set()
    seen: set[str] = set()
    for row in parsed:
        email = str(row.get("email") or "").strip().lower()
        group = str(row.get("class_group") or "").strip()
        if not email or not group:
            not_found.append({"email": email or "(missing)", "name": str(row.get("name") or ""), "reason": "Missing email or class group"})
            continue
        if email in seen:
            duplicate_emails.add(email)
            continue
        seen.add(email)
        student = db.query(FTTStudent).filter(FTTStudent.email == email).first()
        if student is None:
            linked_user = db.query(User).filter(
                User.email == email,
                User.role == UserRole.STUDENT,
            ).first()
            student = FTTStudent(
                email=email,
                name=str(row.get("name") or "").strip() or (linked_user.name if linked_user else None),
                user_id=linked_user.id if linked_user else None,
            )
            db.add(student)
            db.flush()
        elif row.get("name"):
            student.name = str(row["name"]).strip() or student.name
        # An enrolment row is unique per student, course and class. Reuse the
        # row already assigned to this class type, or claim an old unassigned
        # course enrolment before creating a separate Tut/Lab row.
        enrolments = db.query(CourseStudentEnrolment).outerjoin(
            Class, Class.id == CourseStudentEnrolment.class_id,
        ).filter(
            CourseStudentEnrolment.ftt_student_id == student.id,
            CourseStudentEnrolment.course_instance_id == course_instance_id,
        ).all()
        enrolment = next(
            (item for item in enrolments if item.class_ is not None and item.class_.class_type.value == class_type),
            None,
        )
        if enrolment is None:
            enrolment = next((item for item in enrolments if item.class_id is None), None)
        if enrolment is None:
            enrolment = CourseStudentEnrolment(ftt_student_id=student.id, course_instance_id=course_instance_id,
                status=StudentEnrolmentStatus.ACTIVE)
            db.add(enrolment)
        elif enrolment.status != StudentEnrolmentStatus.ACTIVE:
            enrolment.status = StudentEnrolmentStatus.ACTIVE
        enrolment.class_id = class_by_group[group].id
        assigned += 1

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Roster could not be saved due to conflicting enrolments.") from exc
    return {"assigned": assigned, "class_groups": groups, "not_found": not_found,
            "duplicate_emails": sorted(duplicate_emails)}


@router.get("", response_model=list[ClassResponse])
def list_classes(
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_course_roles(
        CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH,
    )),
) -> list[Class]:
    """List active classes for a course instance visible to the caller."""
    return (
        db.query(Class)
        .filter(
            Class.course_instance_id == course_instance_id,
            Class.is_deleted == 0,
        )
        .order_by(Class.class_type, Class.class_group)
        .all()
    )


@router.get("/{class_id}", response_model=ClassResponse)
def get_class(
    class_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_course_roles(
        CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH,
    )),
) -> Class:
    """Get one active class within the authorized course instance."""
    class_ = db.query(Class).filter(
        Class.id == class_id,
        Class.course_instance_id == course_instance_id,
        Class.is_deleted == 0,
    ).first()
    if class_ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found.")
    return class_


@router.post("", response_model=ClassResponse, status_code=status.HTTP_201_CREATED)
def create_class(
    payload: ClassCreate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> Class:
    """Create a class. Only staff with an active coordinator assignment may do so."""
    # The generic course-role dependency lets platform admins bypass assignment checks;
    # class creation is deliberately restricted to actual course coordinators.
    if current_user.role != UserRole.STAFF:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active course coordinator assignment is required to create classes.",
        )
    if payload.course_instance_id != course_instance_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="course_instance_id in the query and request body must match.",
        )

    group = payload.class_group.strip()
    existing = db.query(Class).filter(
        Class.course_instance_id == course_instance_id,
        Class.class_type == payload.class_type,
        Class.class_group == group,
        Class.is_deleted == 0,
    ).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This class already exists.")

    class_ = Class(
        course_instance_id=course_instance_id,
        class_type=payload.class_type,
        class_group=group,
        is_deleted=0,
    )
    db.add(class_)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Unable to create duplicate class.") from exc
    db.refresh(class_)
    return class_


@router.patch("/{class_id}", response_model=ClassResponse)
def update_class(
    class_id: int,
    payload: ClassUpdate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> Class:
    """Update an active class; only course coordinators may modify classes."""
    class_ = db.query(Class).filter(
        Class.id == class_id,
        Class.course_instance_id == course_instance_id,
        Class.is_deleted == 0,
    ).first()
    if class_ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found.")

    changes = payload.model_dump(exclude_unset=True)
    if changes.get("course_instance_id", course_instance_id) != course_instance_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A class cannot be moved to another course instance through this endpoint.",
        )
    changes.pop("course_instance_id", None)
    if "class_group" in changes and changes["class_group"] is not None:
        changes["class_group"] = changes["class_group"].strip()
    for field, value in changes.items():
        setattr(class_, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Unable to update class due to a conflict.") from exc
    db.refresh(class_)
    return class_


@router.delete("/{class_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_class(
    class_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> None:
    """Soft-delete a class; only course coordinators may delete classes."""
    class_ = db.query(Class).filter(
        Class.id == class_id,
        Class.course_instance_id == course_instance_id,
        Class.is_deleted == 0,
    ).first()
    if class_ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Class not found.")
    class_.is_deleted = 1
    db.commit()
