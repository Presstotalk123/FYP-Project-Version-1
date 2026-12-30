"""Read a Wooclap results export (.xlsx) into plain Python data. No AI involved.

The layout:

* "Main results" sheet: a header row ``#, Username, First name, Last name, Email,
  Q1 - <question text> (5 pts), Q2 - ... (10 pts), ..., Total`` (older samples omit
  the question text: ``Q1 (5 pts)``), one row per participant, then an
  "Average" row. Each answer cell is ``V - <options>`` (right), ``X - <options>``
  (wrong), ``/`` (not answered), or just ``<options>`` for a question with no right
  answer (a poll).
* One sheet per question, named like its column ("Q1"): the question text in A1, a
  "Choice" header row followed by one row per option, and for scored questions a
  "Maximum score" row. Open questions have no "Choice" row.

Unlike EduQuest, question columns are matched to sheets by name, not by position,
so open questions and polls mixed in between do not shift the others.
"""
import io
import re
from dataclasses import dataclass, field
from typing import Optional

from openpyxl import load_workbook

MAIN_SHEET = "Main results"
# Question columns: "Q1 (1 pts)", or as real exports write them, with the question
# text in between: "Q1 - What does DISTINCT do? (1 pts)". A poll has no "(x pts)".
_QUESTION_HEADER = re.compile(r"^\s*(Q\d+)\b", re.IGNORECASE)
_POINTS = re.compile(r"\(\s*([\d.]+)\s*pts?\s*\)\s*$", re.IGNORECASE)
_TOTAL = re.compile(r"^\s*([\d.]+)\s*/\s*([\d.]+)\s*$")


class WooclapFormatError(ValueError):
    """The file is not a Wooclap results export this parser understands."""


@dataclass
class WooclapQuestion:
    label: str  # "Q1"
    text: str
    points: Optional[float]  # from the column header, None when it shows none
    options: list[str] = field(default_factory=list)
    is_mcq: bool = False  # has a "Choice" list
    max_score: Optional[float] = None  # the sheet's "Maximum score", if any

    def to_dict(self) -> dict:
        return {
            "label": self.label, "text": self.text, "points": self.points,
            "options": self.options, "is_mcq": self.is_mcq, "max_score": self.max_score,
        }


@dataclass
class WooclapParticipant:
    email: str  # lower-cased
    name: str
    answers: dict[str, str]  # question label -> raw cell text ("/" when not answered)
    score: Optional[float]
    max_score: Optional[float]


@dataclass
class WooclapResults:
    questions: list[WooclapQuestion]
    participants: list[WooclapParticipant]
    rows_without_email: int = 0  # participants who joined without an email (cannot be matched)
    duplicate_emails: int = 0  # extra rows for an email already seen (first row kept)


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip()


def _number(value) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _find_header(rows: list[tuple]) -> tuple[int, dict[str, int]]:
    """Index of the header row and a lower-cased name -> column index map."""
    for i, row in enumerate(rows[:10]):
        names = {_cell_text(v).lower(): j for j, v in enumerate(row) if _cell_text(v)}
        if "email" in names:
            return i, names
    raise WooclapFormatError('The "Main results" sheet has no "Email" column. '
                             "Export the results with participants' emails.")


def _read_question_sheet(ws, label: str, points: Optional[float]) -> WooclapQuestion:
    rows = [tuple(r) for r in ws.iter_rows(values_only=True)]
    text = _cell_text(rows[0][0]) if rows and rows[0] else ""
    question = WooclapQuestion(label=label, text=text or label, points=points)
    choice_row = next((i for i, r in enumerate(rows) if r and _cell_text(r[0]) == "Choice"), None)
    if choice_row is not None:
        question.is_mcq = True
        for r in rows[choice_row + 1:]:
            option = _cell_text(r[0]) if r else ""
            if not option:
                break
            question.options.append(option)
    for r in rows:
        if r and _cell_text(r[0]) == "Maximum score" and len(r) > 1:
            question.max_score = _number(r[1])
            break
    return question


def parse_wooclap_results(file_bytes: bytes) -> WooclapResults:
    try:
        wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception:
        raise WooclapFormatError("Could not open the file. Upload the .xlsx file Wooclap exports.")
    try:
        if MAIN_SHEET not in wb.sheetnames:
            raise WooclapFormatError(f'This is not a Wooclap results file: it has no "{MAIN_SHEET}" sheet.')
        rows = [tuple(r) for r in wb[MAIN_SHEET].iter_rows(values_only=True)]
        header_index, header = _find_header(rows)
        email_col = header["email"]
        username_col = header.get("username")
        first_col, last_col = header.get("first name"), header.get("last name")
        total_col = header.get("total")

        # Question columns, in file order.
        columns: list[tuple[int, str, Optional[float]]] = []
        for j, value in enumerate(rows[header_index]):
            text = _cell_text(value)
            m = _QUESTION_HEADER.match(text)
            if m:
                pts = _POINTS.search(text)
                columns.append((j, m.group(1).upper(), _number(pts.group(1)) if pts else None))

        sheet_by_label = {name.strip().upper(): name for name in wb.sheetnames}
        questions = []
        for _, label, points in columns:
            sheet = sheet_by_label.get(label)
            if sheet is None:
                questions.append(WooclapQuestion(label=label, text=label, points=points))
            else:
                questions.append(_read_question_sheet(wb[sheet], label, points))

        results = WooclapResults(questions=questions, participants=[])
        seen: set[str] = set()
        for row in rows[header_index + 1:]:
            cells = [_cell_text(v) for v in row]
            if not any(cells):
                continue
            # The summary row: "Average" sits in the Username column, with no email.
            if any(c.lower() == "average" for c in cells[:2]):
                break
            email = cells[email_col].lower() if email_col < len(cells) else ""
            if not email:
                results.rows_without_email += 1
                continue
            if email in seen:
                results.duplicate_emails += 1
                continue
            seen.add(email)

            name_parts = [cells[c] for c in (first_col, last_col) if c is not None and c < len(cells) and cells[c]]
            name = " ".join(name_parts) or (cells[username_col] if username_col is not None and username_col < len(cells) else "")
            answers = {label: (cells[j] if j < len(cells) and cells[j] else "/") for j, label, _ in columns}

            score = max_score = None
            total = _TOTAL.match(cells[total_col]) if total_col is not None and total_col < len(cells) else None
            if total:
                score, max_score = float(total.group(1)), float(total.group(2))
            else:
                # No usable Total cell: add up the points of the answers marked right.
                scored = [(label, pts) for _, label, pts in columns if pts is not None]
                if scored:
                    max_score = sum(pts for _, pts in scored)
                    score = sum(pts for label, pts in scored if answers[label].startswith("V - "))

            results.participants.append(WooclapParticipant(
                email=email, name=name, answers=answers, score=score, max_score=max_score))
        return results
    finally:
        wb.close()
