import asyncio
from io import BytesIO
from mimetypes import guess_type

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_course_roles
from app.models.course_staff_assignment import CourseInstanceRole, CourseStaffAssignment, StaffAssignmentStatus
from app.models.ftt.course_student_enrolment import CourseStudentEnrolment, StudentEnrolmentStatus
from app.models.ftt.class_ import Class
from app.models.ftt.comment import Comment
from app.models.ftt.file import File as TicketFile
from app.models.ftt.shared_enums import WorkItemStatus
from app.models.ftt.students import FTTStudent
from app.models.ftt.ticket import Ticket
from app.models.ftt.ticket_student import TicketStudent
from app.models.ftt.ticket_class import TicketClass
from app.models.user import User, UserRole
from app.schemas.ftt.comment import CommentCreate, CommentResponse
from app.schemas.ftt.file import FileResponse
from app.schemas.ftt.ticket import TicketCreate, TicketResponse, TicketUpdate
from app.utils.ftt_storage import read_ticket_file, save_ticket_file

router = APIRouter(prefix="/tickets", tags=["ftt-tickets"])
_ROLES = (CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)


def _assignment(db: Session, user_id: int, instance_id: int):
    return db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.user_id == user_id,
        CourseStaffAssignment.course_instance_id == instance_id,
        CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
        CourseStaffAssignment.is_deleted == 0,
    ).first()


def _ticket(db: Session, ticket_id: int, instance_id: int) -> Ticket:
    result = db.query(Ticket).join(CourseStaffAssignment, CourseStaffAssignment.id == Ticket.created_by_staff_id).filter(
        Ticket.id == ticket_id, Ticket.is_deleted == 0,
        CourseStaffAssignment.course_instance_id == instance_id,
    ).first()
    if result is None:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return result


def _participant(db: Session, ticket: Ticket, user: User) -> CourseStaffAssignment:
    assignment = _assignment(db, user.id, ticket.created_by.course_instance_id)
    if assignment is None:
        raise HTTPException(status_code=403, detail="An active course staff assignment is required.")
    if assignment.course_role == CourseInstanceRole.COURSE_COORDINATOR or assignment.id == ticket.created_by_staff_id:
        return assignment
    raise HTTPException(status_code=403, detail="Only the ticket creator or course coordinator may access this ticket.")


@router.get("", response_model=list[TicketResponse])
def search_tickets(course_instance_id: int = Query(..., gt=0), q: str | None = Query(default=None, min_length=1, max_length=100), ticket_status: WorkItemStatus | None = Query(default=None, alias="status"), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    query = db.query(Ticket).join(CourseStaffAssignment, CourseStaffAssignment.id == Ticket.created_by_staff_id).filter(Ticket.is_deleted == 0, CourseStaffAssignment.course_instance_id == course_instance_id)
    assignment = _assignment(db, current_user.id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        if assignment is None:
            raise HTTPException(status_code=403, detail="Active course assignment required.")
        if assignment.course_role != CourseInstanceRole.COURSE_COORDINATOR:
            query = query.filter(Ticket.created_by_staff_id == assignment.id)
    if q:
        term = f"%{q.strip()}%"
        query = query.filter(or_(Ticket.title.ilike(term), Ticket.description.ilike(term)))
    if ticket_status is not None:
        query = query.filter(Ticket.status == ticket_status)
    return query.order_by(Ticket.updated_at.desc(), Ticket.id.desc()).limit(100).all()


@router.get("/coordinators")
def list_ticket_coordinators(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))) -> list[dict]:
    rows = db.query(CourseStaffAssignment, User).join(User, User.id == CourseStaffAssignment.user_id).filter(CourseStaffAssignment.course_instance_id == course_instance_id, CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR, CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE, CourseStaffAssignment.is_deleted == 0).order_by(User.name, User.email).all()
    return [{"id": assignment.id, "user_id": person.id, "name": person.name, "email": person.email} for assignment, person in rows]


@router.get("/staff")
def list_ticket_staff(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR))) -> list[dict]:
    rows = db.query(CourseStaffAssignment, User).join(User, User.id == CourseStaffAssignment.user_id).filter(
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role.in_((CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)),
        CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
        CourseStaffAssignment.is_deleted == 0,
    ).order_by(User.name, User.email).all()
    return [{"id": assignment.id, "user_id": person.id, "name": person.name, "email": person.email, "course_role": assignment.course_role.value} for assignment, person in rows]


@router.get("/classes")
def list_ticket_classes(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))) -> list[dict]:
    """Read-only class options for staff creating or editing a course ticket."""
    rows = db.query(Class).filter(
        Class.course_instance_id == course_instance_id,
        Class.is_deleted == 0,
    ).order_by(Class.class_type, Class.class_group).all()
    return [{"id": item.id, "course_instance_id": item.course_instance_id, "class_type": item.class_type.value,
             "class_group": item.class_group, "is_deleted": item.is_deleted} for item in rows]


@router.get("/students")
def list_ticket_students(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))) -> list[dict]:
    """Return active enrolled students within the caller's assigned course."""
    rows = db.query(CourseStudentEnrolment, FTTStudent, Class).join(
        FTTStudent, FTTStudent.id == CourseStudentEnrolment.ftt_student_id,
    ).join(Class, Class.id == CourseStudentEnrolment.class_id).filter(
        CourseStudentEnrolment.course_instance_id == course_instance_id,
        CourseStudentEnrolment.status == StudentEnrolmentStatus.ACTIVE,
        Class.course_instance_id == course_instance_id,
        Class.is_deleted == 0,
    ).order_by(Class.class_type, Class.class_group, FTTStudent.name, FTTStudent.email).all()
    return [{"enrolment_id": enrollment.id, "name": person.name, "email": person.email,
             "class_id": class_.id} for enrollment, person, class_ in rows]


@router.post("", response_model=TicketResponse, status_code=status.HTTP_201_CREATED)
def create_ticket(payload: TicketCreate, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH))):
    creator = _assignment(db, current_user.id, course_instance_id)
    if creator is None or creator.course_role not in (CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH):
        raise HTTPException(status_code=403, detail="Only tutors, TAs, and lab techs may create tickets.")
    coordinator = db.query(CourseStaffAssignment).filter(CourseStaffAssignment.id == payload.assignee_staff_id, CourseStaffAssignment.course_instance_id == course_instance_id, CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR, CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE, CourseStaffAssignment.is_deleted == 0).first()
    if coordinator is None:
        raise HTTPException(status_code=422, detail="Assignee must be an active course coordinator.")
    class_ids = list(dict.fromkeys(payload.class_ids))
    valid_class_ids = {row[0] for row in db.query(Class.id).filter(Class.id.in_(class_ids), Class.course_instance_id == course_instance_id, Class.is_deleted == 0).all()} if class_ids else set()
    if valid_class_ids != set(class_ids):
        raise HTTPException(status_code=422, detail="All classes must belong to this active course instance.")
    student_ids = list(dict.fromkeys(payload.student_ids or []))
    valid_ids = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.course_instance_id == course_instance_id).all()} if student_ids else set()
    if valid_ids != set(student_ids):
        raise HTTPException(status_code=422, detail="All student enrolments must belong to this course instance.")
    if class_ids and student_ids:
        students_in_classes = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(
            CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.class_id.in_(class_ids),
        ).all()}
        if students_in_classes != set(student_ids):
            raise HTTPException(status_code=422, detail="Selected students must belong to one of the selected classes.")
    record = Ticket(title=payload.title.strip(), description=payload.description.strip() if payload.description else None, due_date=payload.due_date, category=payload.category, status=payload.status, priority=payload.priority, created_by_staff_id=creator.id, assignee_staff_id=coordinator.id, is_deleted=0)
    record.student_associations = [TicketStudent(student_id=student_id) for student_id in student_ids]
    record.class_associations = [TicketClass(class_id=class_id) for class_id in class_ids]
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.patch("/{ticket_id}", response_model=TicketResponse)
def update_ticket(ticket_id: int, payload: TicketUpdate, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        assignment = _participant(db, ticket, current_user)
        if assignment.course_role not in (CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH) or assignment.id != ticket.created_by_staff_id:
            raise HTTPException(status_code=403, detail="Only the ticket creator may edit ticket information.")
    updates = payload.model_dump(exclude_unset=True)
    if not updates or not set(updates).issubset({"title", "description", "due_date", "priority", "class_ids", "student_ids"}):
        raise HTTPException(status_code=422, detail="Only ticket information fields may be updated.")
    if "title" in updates:
        if not updates["title"] or not updates["title"].strip():
            raise HTTPException(status_code=422, detail="Ticket title cannot be empty.")
        updates["title"] = updates["title"].strip()
    if "description" in updates:
        updates["description"] = updates["description"].strip() if updates["description"] else None
    if "class_ids" in updates:
        class_ids = updates.pop("class_ids") or []
        class_ids = list(dict.fromkeys(class_ids))
        valid_class_ids = {row[0] for row in db.query(Class.id).filter(Class.id.in_(class_ids), Class.course_instance_id == course_instance_id, Class.is_deleted == 0).all()} if class_ids else set()
        if valid_class_ids != set(class_ids):
            raise HTTPException(status_code=422, detail="All classes must belong to this active course instance.")
        ticket.class_associations = [TicketClass(class_id=class_id) for class_id in class_ids]
    if "student_ids" in updates:
        student_ids = list(dict.fromkeys(updates.get("student_ids") or []))
        valid_ids = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.course_instance_id == course_instance_id).all()} if student_ids else set()
        if valid_ids != set(student_ids):
            raise HTTPException(status_code=422, detail="All student enrolments must belong to this course instance.")
        selected_class_ids = [association.class_id for association in ticket.class_associations]
        if selected_class_ids and student_ids:
            students_in_classes = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(
                CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.class_id.in_(selected_class_ids),
            ).all()}
            if students_in_classes != set(student_ids):
                raise HTTPException(status_code=422, detail="Selected students must belong to one of the selected classes.")
        ticket.student_associations = [TicketStudent(student_id=student_id) for student_id in student_ids]
        updates.pop("student_ids", None)
    for key, value in updates.items():
        setattr(ticket, key, value)
    db.commit()
    db.refresh(ticket)
    return ticket


@router.patch("/{ticket_id}/status", response_model=TicketResponse)
def update_ticket_status(ticket_id: int, payload: TicketUpdate, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    if payload.status is None or payload.model_fields_set != {"status"}:
        raise HTTPException(status_code=422, detail="Only the status field may be supplied to this endpoint.")
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        assignment = _participant(db, ticket, current_user)
        if assignment.course_role != CourseInstanceRole.COURSE_COORDINATOR or assignment.id != ticket.assignee_staff_id:
            raise HTTPException(status_code=403, detail="Only the assigned course coordinator may update ticket status.")
    ticket.status = payload.status
    db.commit()
    db.refresh(ticket)
    return ticket


@router.get("/{ticket_id}/comments", response_model=list[CommentResponse])
def list_comments(ticket_id: int, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _participant(db, ticket, current_user)
    rows = db.query(Comment, User.email).join(CourseStaffAssignment, CourseStaffAssignment.id == Comment.author_id).join(User, User.id == CourseStaffAssignment.user_id).filter(Comment.ticket_id == ticket.id).order_by(Comment.created_at_timestamp).all()
    return [{"id": item.id, "author_id": item.author_id, "author_email": email, "content": item.content, "created_at_timestamp": item.created_at_timestamp} for item, email in rows]


@router.post("/{ticket_id}/comments", response_model=CommentResponse, status_code=status.HTTP_201_CREATED)
def add_comment(ticket_id: int, payload: CommentCreate, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role == UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Comments require an assigned course staff member.")
    assignment = _participant(db, ticket, current_user)
    comment = Comment(author_id=assignment.id, content=payload.content.strip(), ticket_id=ticket.id)
    db.add(comment)
    db.flush()
    ticket.last_follow_up_at = comment.created_at_timestamp
    db.commit()
    db.refresh(comment)
    return comment


@router.get("/{ticket_id}/files", response_model=list[FileResponse])
def list_files(ticket_id: int, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _participant(db, ticket, current_user)
    return db.query(TicketFile).filter(TicketFile.ticket_id == ticket.id).order_by(TicketFile.id).all()


@router.post("/{ticket_id}/files", response_model=FileResponse, status_code=status.HTTP_201_CREATED)
async def upload_file(ticket_id: int, file: UploadFile = File(...), file_comment: str = Form(..., min_length=1, max_length=1000), course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role == UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Attachments require an assigned course staff member.")
    _participant(db, ticket, current_user)
    filename = (file.filename or "").strip()
    if not filename or not file_comment.strip():
        raise HTTPException(status_code=422, detail="A file and file comment are required.")
    content = await file.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Ticket attachments must be 10 MB or smaller.")
    await file.seek(0)
    try:
        storage_key = await asyncio.to_thread(save_ticket_file, file)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Ticket attachment could not be saved.") from exc
    record = TicketFile(url=storage_key, file_name=filename[:255], file_comment=file_comment.strip(), ticket_id=ticket.id)
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/{ticket_id}/files/{file_id}/download")
async def download_file(ticket_id: int, file_id: int, course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db), current_user: User = Depends(require_course_roles(*_ROLES))):
    ticket = _ticket(db, ticket_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _participant(db, ticket, current_user)
    record = db.query(TicketFile).filter(TicketFile.id == file_id, TicketFile.ticket_id == ticket.id).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Ticket attachment not found.")
    try:
        contents = await asyncio.to_thread(read_ticket_file, record.url)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Ticket attachment file is missing.") from exc
    name = record.file_name.replace('"', "")
    return StreamingResponse(BytesIO(contents), media_type=guess_type(record.file_name)[0] or "application/octet-stream", headers={"Content-Disposition": f'attachment; filename="{name}"'})
