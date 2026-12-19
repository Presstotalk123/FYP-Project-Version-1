import asyncio
import logging
from datetime import date
from io import BytesIO
from mimetypes import guess_type

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_course_roles
from app.models.course_staff_assignment import (
    CourseInstanceRole,
    CourseStaffAssignment,
    StaffAssignmentStatus,
)
from app.models.ftt.course_student_enrolment import CourseStudentEnrolment
from app.models.ftt.class_ import Class
from app.models.ftt.comment import Comment
from app.models.ftt.file import File as TaskFile
from app.models.ftt.task import Task
from app.models.ftt.task_student import TaskStudent
from app.models.ftt.task_class import TaskClass
from app.models.ftt.shared_enums import WorkItemPriority, WorkItemStatus
from app.models.user import User, UserRole
from app.schemas.ftt.comment import CommentCreate, CommentResponse
from app.schemas.ftt.file import FileResponse
from app.schemas.ftt.task import TaskCreate, TaskResponse, TaskUpdate
from app.utils.ftt_storage import read_task_file, save_task_file

router = APIRouter(prefix="/tasks", tags=["ftt-tasks"])
logger = logging.getLogger(__name__)
_COURSE_ROLES = (CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)


def _get_assignment(
    db: Session, user_id: int, course_instance_id: int,
) -> CourseStaffAssignment | None:
    return db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.user_id == user_id,
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
        CourseStaffAssignment.is_deleted == 0,
    ).first()


def _get_task(
    db: Session, task_id: int, course_instance_id: int,
) -> Task:
    task = (
        db.query(Task)
        .join(CourseStaffAssignment, CourseStaffAssignment.id == Task.created_by_staff_id)
        .filter(
            Task.id == task_id,
            Task.is_deleted == 0,
            CourseStaffAssignment.course_instance_id == course_instance_id,
        )
        .first()
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    return task


def _require_task_participant(
    db: Session, task: Task, user: User,
) -> CourseStaffAssignment:
    assignment = _get_assignment(db, user.id, task.created_by.course_instance_id)
    if assignment is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course staff assignment is required.")
    if assignment.course_role == CourseInstanceRole.COURSE_COORDINATOR:
        return assignment
    if assignment.id == task.assignee_staff_id:
        return assignment
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the task coordinator or assignee may access this task.")


@router.get("", response_model=list[TaskResponse])
def search_tasks(
    course_instance_id: int = Query(..., gt=0),
    q: str | None = Query(default=None, min_length=1, max_length=100),
    task_status: WorkItemStatus | None = Query(default=None, alias="status"),
    assignee_staff_id: int | None = Query(default=None, gt=0),
    class_id: int | None = Query(default=None, gt=0),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> list[Task]:
    """Search active tasks in a course; tutors and TAs see only tasks assigned to them."""
    query = (
        db.query(Task)
        .join(CourseStaffAssignment, CourseStaffAssignment.id == Task.created_by_staff_id)
        .filter(
            Task.is_deleted == 0,
            CourseStaffAssignment.course_instance_id == course_instance_id,
        )
    )
    if current_user.role != UserRole.ADMIN:
        requester_assignment = _get_assignment(db, current_user.id, course_instance_id)
        if requester_assignment is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Active course assignment required.")
        if requester_assignment.course_role != CourseInstanceRole.COURSE_COORDINATOR:
            query = query.filter(Task.assignee_staff_id == requester_assignment.id)
    if q:
        term = f"%{q.strip()}%"
        query = query.filter(or_(Task.title.ilike(term), Task.description.ilike(term)))
    if task_status is not None:
        query = query.filter(Task.status == task_status)
    if assignee_staff_id is not None:
        query = query.filter(Task.assignee_staff_id == assignee_staff_id)
    if class_id is not None:
        query = query.filter(Task.class_associations.any(TaskClass.class_id == class_id))
    return query.order_by(Task.due_date, Task.id).offset(skip).limit(limit).all()


@router.get("/assignees")
def list_task_assignees(
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> list[dict]:
    """Return active tutors and TAs available to a coordinator creating tasks."""
    if current_user.role != UserRole.STAFF:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only course coordinators may view task assignees.")
    coordinator = _get_assignment(db, current_user.id, course_instance_id)
    if coordinator is None or coordinator.course_role != CourseInstanceRole.COURSE_COORDINATOR:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course coordinator assignment is required.")
    assignments = (
        db.query(CourseStaffAssignment, User)
        .join(User, User.id == CourseStaffAssignment.user_id)
        .filter(
            CourseStaffAssignment.course_instance_id == course_instance_id,
            CourseStaffAssignment.course_role.in_((CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)),
            CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
            CourseStaffAssignment.is_deleted == 0,
            User.is_active == 1,
        )
        .order_by(User.name, User.email)
        .all()
    )
    return [
        {"id": assignment.id, "user_id": person.id, "name": person.name, "email": person.email, "course_role": assignment.course_role.value}
        for assignment, person in assignments
    ]


@router.get("/coordinators")
def list_task_coordinators(
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> list[dict]:
    """Return coordinator labels for grouping the caller's task list."""
    requester_assignment = _get_assignment(db, current_user.id, course_instance_id)
    if current_user.role != UserRole.ADMIN and requester_assignment is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course staff assignment is required.")
    rows = (
        db.query(CourseStaffAssignment, User)
        .join(User, User.id == CourseStaffAssignment.user_id)
        .filter(
            CourseStaffAssignment.course_instance_id == course_instance_id,
            CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
            CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
            CourseStaffAssignment.is_deleted == 0,
        )
        .order_by(User.name, User.email)
        .all()
    )
    return [
        {"id": assignment.id, "user_id": person.id, "name": person.name, "email": person.email}
        for assignment, person in rows
    ]


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> Task:
    """Create and assign a task. Only an assigned course coordinator may create tasks."""
    if current_user.role != UserRole.STAFF:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only course coordinators may create tasks.")
    coordinator = _get_assignment(db, current_user.id, course_instance_id)
    if coordinator is None or coordinator.course_role != CourseInstanceRole.COURSE_COORDINATOR:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course coordinator assignment is required.")
    assignee = db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.id == payload.assignee_staff_id,
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role.in_((CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)),
        CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
        CourseStaffAssignment.is_deleted == 0,
    ).first()
    if assignee is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Assignee must be an active tutor or TA in this course instance.")

    class_ids = list(dict.fromkeys(payload.class_ids))
    valid_class_ids = {row[0] for row in db.query(Class.id).filter(
        Class.id.in_(class_ids), Class.course_instance_id == course_instance_id, Class.is_deleted == 0,
    ).all()} if class_ids else set()
    if valid_class_ids != set(class_ids):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="All classes must belong to this active course instance.")
    student_ids = payload.student_ids or []
    student_ids = list(dict.fromkeys(student_ids))
    valid_ids = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.course_instance_id == course_instance_id).all()} if student_ids else set()
    if valid_ids != set(student_ids):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="All student enrolments must belong to this course instance.")
    if class_ids and student_ids:
        students_in_classes = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(
            CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.class_id.in_(class_ids),
        ).all()}
        if students_in_classes != set(student_ids):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Selected students must belong to one of the selected classes.")

    task = Task(
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        due_date=payload.due_date,
        priority=payload.priority,
        status=WorkItemStatus.OPEN,
        created_by_staff_id=coordinator.id,
        assignee_staff_id=assignee.id,
        is_deleted=0,
    )
    db.add(task)
    task.student_associations = [TaskStudent(student_id=student_id) for student_id in student_ids]
    task.class_associations = [TaskClass(class_id=class_id) for class_id in class_ids]
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        logger.exception("Integrity error creating FTT task (course_instance_id=%s)", course_instance_id)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Task could not be created due to a data conflict.") from exc
    db.refresh(task)
    return task


@router.get("/{task_id}", response_model=TaskResponse)
def get_task(
    task_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> Task:
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _require_task_participant(db, task, current_user)
    return task


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task_details(
    task_id: int,
    payload: TaskUpdate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> Task:
    """Update editable task details; status/closure and deletion are separate operations."""
    if current_user.role != UserRole.STAFF:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only course coordinators may edit task details.")
    coordinator = _get_assignment(db, current_user.id, course_instance_id)
    if coordinator is None or coordinator.course_role != CourseInstanceRole.COURSE_COORDINATOR:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course coordinator assignment is required.")

    allowed_fields = {"title", "description", "due_date", "priority", "assignee_staff_id", "class_ids", "student_ids"}
    updates = payload.model_dump(exclude_unset=True)
    if not updates or not set(updates).issubset(allowed_fields):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Only task detail fields may be updated.")
    task = _get_task(db, task_id, course_instance_id)

    for required_field in ("priority", "assignee_staff_id"):
        if required_field in updates and updates[required_field] is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=f"{required_field} cannot be empty.")
    if "title" in updates:
        if updates["title"] is None or not updates["title"].strip():
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Task title cannot be empty.")
        updates["title"] = updates["title"].strip()
    if "description" in updates:
        updates["description"] = updates["description"].strip() if updates["description"] else None
    if "assignee_staff_id" in updates:
        assignee = db.query(CourseStaffAssignment.id).filter(
            CourseStaffAssignment.id == updates["assignee_staff_id"],
            CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role.in_((CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)),
            CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
            CourseStaffAssignment.is_deleted == 0,
        ).first()
        if assignee is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Assignee must be an active tutor or TA in this course instance.")
    if "class_ids" in updates:
        class_ids = updates.pop("class_ids") or []
        class_ids = list(dict.fromkeys(class_ids))
        valid_class_ids = {row[0] for row in db.query(Class.id).filter(
            Class.id.in_(class_ids), Class.course_instance_id == course_instance_id, Class.is_deleted == 0,
        ).all()} if class_ids else set()
        if valid_class_ids != set(class_ids):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="All classes must belong to this active course instance.")
        task.class_associations = [TaskClass(class_id=class_id) for class_id in class_ids]
    if "student_ids" in updates:
        student_ids = updates.get("student_ids") or []
        student_ids = list(dict.fromkeys(student_ids))
        valid_ids = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.course_instance_id == course_instance_id).all()} if student_ids else set()
        if valid_ids != set(student_ids):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="All student enrolments must belong to this course instance.")
        selected_class_ids = [association.class_id for association in task.class_associations]
        if selected_class_ids and student_ids:
            students_in_classes = {row[0] for row in db.query(CourseStudentEnrolment.id).filter(
                CourseStudentEnrolment.id.in_(student_ids), CourseStudentEnrolment.class_id.in_(selected_class_ids),
            ).all()}
            if students_in_classes != set(student_ids):
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Selected students must belong to one of the selected classes.")
        task.student_associations = [TaskStudent(student_id=student_id) for student_id in student_ids]
        updates.pop("student_ids", None)

    for field, value in updates.items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return task


@router.patch("/{task_id}/status", response_model=TaskResponse)
def update_task_status(
    task_id: int,
    payload: TaskUpdate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> Task:
    if payload.status is None or payload.model_fields_set != {"status"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only the status field may be supplied to this endpoint.",
        )
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        assignment = _require_task_participant(db, task, current_user)
        if payload.status == WorkItemStatus.CLOSED and assignment.course_role != CourseInstanceRole.COURSE_COORDINATOR:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only a course coordinator may close a task.")
    task.status = payload.status
    db.commit()
    db.refresh(task)
    return task


@router.post("/{task_id}/close", response_model=TaskResponse)
def close_task(
    task_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR)),
) -> Task:
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.STAFF:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only course coordinators may close tasks.")
    assignment = _get_assignment(db, current_user.id, course_instance_id)
    if assignment is None or assignment.course_role != CourseInstanceRole.COURSE_COORDINATOR:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An active course coordinator assignment is required.")
    task.status = WorkItemStatus.CLOSED
    db.commit()
    db.refresh(task)
    return task


@router.get("/{task_id}/comments", response_model=list[CommentResponse])
def list_task_comments(
    task_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> list[dict]:
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _require_task_participant(db, task, current_user)
    rows = (
        db.query(Comment, User.email)
        .join(CourseStaffAssignment, CourseStaffAssignment.id == Comment.author_id)
        .join(User, User.id == CourseStaffAssignment.user_id)
        .filter(Comment.task_id == task.id)
        .order_by(Comment.created_at_timestamp)
        .all()
    )
    return [
        {"id": comment.id, "author_id": comment.author_id, "author_email": email,
         "content": comment.content, "created_at_timestamp": comment.created_at_timestamp}
        for comment, email in rows
    ]


@router.post("/{task_id}/comments", response_model=CommentResponse, status_code=status.HTTP_201_CREATED)
def add_task_comment(
    task_id: int,
    payload: CommentCreate,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> Comment:
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role == UserRole.ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Comments require an assigned course staff member.")
    assignment = _require_task_participant(db, task, current_user)
    comment = Comment(author_id=assignment.id, content=payload.content.strip(), task_id=task.id)
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment


@router.get("/{task_id}/files", response_model=list[FileResponse])
def list_task_files(
    task_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> list[TaskFile]:
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _require_task_participant(db, task, current_user)
    return db.query(TaskFile).filter(TaskFile.task_id == task.id).order_by(TaskFile.id).all()


@router.post("/{task_id}/files", response_model=FileResponse, status_code=status.HTTP_201_CREATED)
async def upload_task_file(
    task_id: int,
    file: UploadFile = File(...),
    file_comment: str = Form(..., min_length=1, max_length=1000),
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
) -> TaskFile:
    """Upload an attachment and its coordinator-provided comment."""
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role == UserRole.ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Attachments require an assigned course staff member.")
    _require_task_participant(db, task, current_user)
    filename = (file.filename or "").strip()
    comment = file_comment.strip()
    if not filename or not comment:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A file and file comment are required.")
    contents = await file.read(10 * 1024 * 1024 + 1)
    if len(contents) > 10 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Task attachments must be 10 MB or smaller.")
    await file.seek(0)
    storage_key = await asyncio.to_thread(save_task_file, file)
    file_record = TaskFile(
        url=storage_key,
        file_name=filename[:255],
        file_comment=comment,
        task_id=task.id,
    )
    db.add(file_record)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(file_record)
    return file_record


@router.get("/{task_id}/files/{file_id}/download")
async def download_task_file(
    task_id: int,
    file_id: int,
    course_instance_id: int = Query(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_course_roles(*_COURSE_ROLES)),
):
    task = _get_task(db, task_id, course_instance_id)
    if current_user.role != UserRole.ADMIN:
        _require_task_participant(db, task, current_user)
    attachment = db.query(TaskFile).filter(TaskFile.id == file_id, TaskFile.task_id == task.id).first()
    if attachment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task attachment not found.")
    try:
        contents = await asyncio.to_thread(read_task_file, attachment.url)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task attachment file is missing.") from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Task attachment could not be read.") from exc
    media_type = guess_type(attachment.file_name)[0] or "application/octet-stream"
    safe_name = attachment.file_name.replace('"', "")
    return StreamingResponse(
        BytesIO(contents),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )
