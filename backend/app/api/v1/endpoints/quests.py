from typing import List

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_staff_role
from app.models.user import User, UserRole
from app.schemas.quest import (
    Difficulty,
    QuestGenerateResult,
    QuestHintIn,
    QuestHintOut,
    QuestIn,
    QuestPublishIn,
    QuestResults,
    QuestStaffDetail,
    QuestStaffSummary,
    QuestSubmitIn,
    QuestTopicOption,
    StudentQuestDetail,
    StudentQuestSummary,
)
from app.services import quest_generation
from app.services import quests as quest_service

router = APIRouter(prefix="/quests", tags=["quests"])


def require_student(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != UserRole.STUDENT:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Quests are attempted by students")
    return current_user


@router.get("/topics", response_model=List[QuestTopicOption])
def list_topics(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return quest_service.topic_options(db)


# --- Staff ------------------------------------------------------------------------

@router.get("/manage", response_model=List[QuestStaffSummary])
def list_quests_for_staff(db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return quest_service.list_for_staff(db)


@router.post("/manage", response_model=QuestStaffDetail, status_code=status.HTTP_201_CREATED)
def create_quest(data: QuestIn, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return quest_service.create_quest(db, data, current_user)


@router.get("/manage/{quest_id}", response_model=QuestStaffDetail)
def get_quest_for_staff(quest_id: int, db: Session = Depends(get_db),
                        current_user: User = Depends(require_staff_role)):
    return quest_service.staff_detail(db, quest_id)


@router.put("/manage/{quest_id}", response_model=QuestStaffDetail)
def update_quest(quest_id: int, data: QuestIn, db: Session = Depends(get_db),
                 current_user: User = Depends(require_staff_role)):
    return quest_service.update_quest(db, quest_id, data)


@router.post("/manage/{quest_id}/publish", response_model=QuestStaffDetail)
def publish_quest(quest_id: int, data: QuestPublishIn, db: Session = Depends(get_db),
                  current_user: User = Depends(require_staff_role)):
    return quest_service.set_published(db, quest_id, data.published)


@router.post("/manage/{quest_id}/release", response_model=QuestStaffDetail)
def release_answers(quest_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return quest_service.release_answers(db, quest_id)


@router.delete("/manage/{quest_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quest(quest_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    quest_service.delete_quest(db, quest_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/manage/{quest_id}/results", response_model=QuestResults)
def quest_results(quest_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return quest_service.results(db, quest_id)


@router.post("/generate", response_model=QuestGenerateResult)
async def generate_questions(
    file: UploadFile = File(..., description="Lecture slides: PDF or PPTX"),
    num_questions: int = Form(5, ge=1, le=20),
    difficulty: Difficulty = Form("medium"),
    current_user: User = Depends(require_staff_role),
):
    data = await file.read(quest_generation.MAX_FILE_BYTES + 1)
    return await quest_generation.generate(file.filename, data, num_questions, difficulty)


# --- Students ---------------------------------------------------------------------

@router.get("", response_model=List[StudentQuestSummary])
def list_quests(db: Session = Depends(get_db), current_user: User = Depends(require_student)):
    return quest_service.list_for_student(db, current_user)


@router.get("/{quest_id}", response_model=StudentQuestDetail)
def get_quest(quest_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_student)):
    return quest_service.student_detail(db, quest_id, current_user)


@router.post("/{quest_id}/start", response_model=StudentQuestDetail)
def start_attempt(quest_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_student)):
    return quest_service.start_attempt(db, quest_id, current_user)


@router.post("/{quest_id}/attempts/{attempt_id}/hint", response_model=QuestHintOut)
def reveal_hint(quest_id: int, attempt_id: int, data: QuestHintIn, db: Session = Depends(get_db),
                current_user: User = Depends(require_student)):
    return quest_service.reveal_hint(db, quest_id, attempt_id, data.question_id, current_user)


@router.post("/{quest_id}/attempts/{attempt_id}/submit", response_model=StudentQuestDetail)
def submit_attempt(quest_id: int, attempt_id: int, data: QuestSubmitIn, db: Session = Depends(get_db),
                   current_user: User = Depends(require_student)):
    return quest_service.submit_attempt(db, quest_id, attempt_id, data.answers, current_user)
