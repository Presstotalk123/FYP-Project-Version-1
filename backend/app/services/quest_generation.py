"""Draft quest questions from lecture slides (ported from EduQuest's Flask service).

Staff upload a PDF or PPTX; its text is read in memory (nothing is stored), sent to
the LLM in one call, and the reply is returned as draft questions for the quest form.
Nothing is saved here: staff review the drafts and save the quest as usual.

The LLM is set by QUEST_AZURE_OPENAI_*, which fall back to the ERD Azure OpenAI
resource (ERD_AZURE_OPENAI_*, gpt-5.4-mini) when unset, through the same unified v1
surface as services/erd_tutor/llm.py.
Tests replace ``ask_llm``.
"""
import io
import logging
import random
from typing import List, Optional

from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field, ValidationError

from app.config import settings
from app.schemas.quest import QuestQuestionIn

logger = logging.getLogger(__name__)

MAX_FILE_BYTES = 20 * 1024 * 1024
# ~15k tokens of slide text: enough for a full lecture deck, small enough to keep
# the call fast and well inside the model's context.
MAX_TEXT_CHARS = 60_000
# Fewer characters than this means the file is images (a scan, or slides that are
# all pictures), so there is nothing to write questions from.
MIN_TEXT_CHARS = 200
# Azure App Service drops a request after ~230 s, so one retry at most: 2 x 100 s fits.
TIMEOUT_SECONDS = 100

EXTENSIONS = {".pdf": "pdf", ".pptx": "pptx"}


# --- Reading the file ------------------------------------------------------------

def _bad_request(detail: str, code: int = status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def file_kind(filename: Optional[str]) -> str:
    name = (filename or "").lower()
    for ext, kind in EXTENSIONS.items():
        if name.endswith(ext):
            return kind
    raise _bad_request("Upload a PDF or PowerPoint (.pptx) file")


def _pdf_text(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            pages.append(f"[Page {i}]\n{text}")
    return "\n\n".join(pages)


def _pptx_text(data: bytes) -> str:
    from pptx import Presentation

    deck = Presentation(io.BytesIO(data))
    slides = []
    for i, slide in enumerate(deck.slides, start=1):
        lines: List[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                lines += [p.text for p in shape.text_frame.paragraphs]
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    lines.append(" | ".join(cell.text for cell in row.cells))
        if slide.has_notes_slide:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append(f"Notes: {notes}")
        text = "\n".join(line.strip() for line in lines if line.strip())
        if text:
            slides.append(f"[Slide {i}]\n{text}")
    return "\n\n".join(slides)


def extract_text(filename: Optional[str], data: bytes) -> tuple[str, bool]:
    kind = file_kind(filename)
    if len(data) > MAX_FILE_BYTES:
        raise _bad_request(f"The file is over {MAX_FILE_BYTES // (1024 * 1024)} MB",
                           413)
    try:
        text = _pdf_text(data) if kind == "pdf" else _pptx_text(data)
    except Exception:
        logger.warning("Quest generation: could not read %s", filename, exc_info=True)
        raise _bad_request("Couldn't read that file. Check it opens, and isn't password-protected.")
    if len(text.strip()) < MIN_TEXT_CHARS:
        raise _bad_request(
            "Couldn't find enough text in that file. Scanned PDFs and picture-only slides "
            "can't be used.", 422)
    if len(text) > MAX_TEXT_CHARS:
        return text[:MAX_TEXT_CHARS], True
    return text, False


# --- The LLM call ----------------------------------------------------------------

class GeneratedOption(BaseModel):
    text: str = Field(description="The option text")
    is_correct: bool = Field(description="True for the single correct option")
    reason: str = Field(description="Why this option is correct or incorrect")


class GeneratedQuestion(BaseModel):
    text: str = Field(description="The question text")
    options: List[GeneratedOption] = Field(description="Exactly 4 options, exactly one correct")
    explanation: str = Field(description="A short explanation of the correct answer")
    hint: str = Field(description="A short hint that helps without giving the answer away")


class GeneratedQuestions(BaseModel):
    questions: List[GeneratedQuestion]


SYSTEM_PROMPT = """You write multiple-choice questions for university students in a databases \
course, testing their understanding of the lecture you are given. The correct answer must be \
supported by the lecture; wrong options may go beyond it.

1) Cover different sections of the lecture. Ignore course logistics (dates, admin notices, contacts).
2) At most 20% definition-only questions, and only at easy difficulty. At medium and hard, prefer \
application and scenario-based questions.
3) Include at least 1 question that needs reasoning across several concepts.
4) Use plausible wrong options based on common misconceptions. No "all of the above" or "none of the above".
5) Keep wording concise and unambiguous, and options parallel in length and style.
6) Aim for roughly this mix of Bloom's levels:
   - easy: Remember 30%, Understand 30%, Apply 20%, Analyze 10%, Evaluate 5%, Create 5%
   - medium: Remember 15%, Understand 25%, Apply 25%, Analyze 20%, Evaluate 10%, Create 5%
   - hard: Remember 10%, Understand 15%, Apply 25%, Analyze 25%, Evaluate 15%, Create 10%"""


def llm_settings() -> tuple[str, str, str]:
    """(endpoint, key, deployment). The QUEST_ values win; endpoint and key fall back to
    ERD's as a pair, so one endpoint is never sent the other's key."""
    if (settings.QUEST_AZURE_OPENAI_ENDPOINT or "").strip():
        endpoint, key = settings.QUEST_AZURE_OPENAI_ENDPOINT, settings.QUEST_AZURE_OPENAI_API_KEY
    else:
        endpoint, key = settings.ERD_AZURE_OPENAI_ENDPOINT, settings.ERD_AZURE_OPENAI_API_KEY
    deployment = settings.QUEST_AZURE_OPENAI_DEPLOYMENT or settings.ERD_AZURE_OPENAI_GRADE_DEPLOYMENT
    return (endpoint or "").strip(), (key or "").strip(), deployment


def configured() -> bool:
    endpoint, key, _ = llm_settings()
    return bool(endpoint and key)


async def ask_llm(text: str, num_questions: int, difficulty: str) -> GeneratedQuestions:
    from langchain_openai import ChatOpenAI

    endpoint, key, deployment = llm_settings()
    llm = ChatOpenAI(
        base_url=endpoint.rstrip("/") + "/openai/v1",
        api_key=key,
        model=deployment,  # gpt-5.4-mini unless QUEST_AZURE_OPENAI_DEPLOYMENT says otherwise
        max_retries=1,
        timeout=TIMEOUT_SECONDS,
        # gpt-5.x counts its reasoning against this budget too, so leave room.
        max_completion_tokens=32000,
    ).with_structured_output(GeneratedQuestions)
    user = (f"Write {num_questions} questions of {difficulty} difficulty from this lecture.\n\n"
            f"Lecture content:\n\n{text}")
    return await llm.ainvoke([SystemMessage(SYSTEM_PROMPT), HumanMessage(user)])


# --- Putting it together -----------------------------------------------------------

def to_quest_questions(generated: GeneratedQuestions, limit: int) -> tuple[List[QuestQuestionIn], int]:
    """Keep the questions that pass the quest form's own rules; count the rest."""
    kept: List[QuestQuestionIn] = []
    dropped = 0
    for q in generated.questions:
        # The model tends to put the correct option first, so shuffle (each reason moves with its option).
        options = list(q.options)
        random.shuffle(options)
        try:
            question = QuestQuestionIn(
                text=q.text.strip(),
                options=[{"text": o.text.strip(), "is_correct": o.is_correct,
                          "reason": o.reason.strip() or None} for o in options],
                explanation=q.explanation.strip() or None,
                hint=q.hint.strip() or None,
            )
        except ValidationError:  # empty text, wrong option count, not exactly one correct
            dropped += 1
            continue
        kept.append(question)
    return kept[:limit], dropped


async def generate(filename: Optional[str], data: bytes, num_questions: int, difficulty: str) -> dict:
    if not configured():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Question generation isn't set up on this server (no AI endpoint configured)")
    # Reading a big deck is CPU work: keep it off the event loop.
    text, truncated = await run_in_threadpool(extract_text, filename, data)
    try:
        generated = await ask_llm(text, num_questions, difficulty)
    except Exception:
        logger.warning("Quest generation: LLM call failed", exc_info=True)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="The AI couldn't generate questions right now. Try again in a minute.")
    questions, dropped = to_quest_questions(generated, num_questions)
    if not questions:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="The AI didn't return any usable questions. Try again.")
    return {"questions": questions, "dropped": dropped, "truncated": truncated}
