"""What-If rows for the research export: one row per step, anonymized.

Beside the per-student CSV in services/research_export.py and built the same way:
the same HMAC anon_id (RESEARCH_EXPORT_SALT), the same exclusion of staff/test
class groups, nothing aggregated into rollup tables. These rows are what the
proposal's evaluation reads (did students get better at anticipating breaks,
adapting designs, explaining decisions?), so they carry prediction accuracy,
break categories caught and missed, tests, resolution and outcome.

Free text is never exported. A student's rationale can name or identify them,
so only its length in words is.
"""

import csv
import io
import json

from sqlalchemy.orm import Session

from app.models.user import User, UserRole
from app.models.whatif_sequence import WhatIfSequence
from app.models.whatif_step import WhatIfStep
from app.services import assessment_registration
from app.services.erd_whatif import persistence as store
from app.services.erd_whatif import run_policy
from app.services.erd_whatif.runs import clues_of, incidents_of
from app.services.research_export import anon_id

COLUMNS = [
    "anon_id", "class_group", "er_question_id", "run_number", "run_outcome", "step_index", "kind", "status",
    "records_correct", "records_total", "breaks_found", "breaks_total", "false_alarms",
    "categories", "missed_categories", "bad_rows_found", "bad_rows_total",
    "test_attempts", "resolved", "rationale_words", "staff_flagged",
    "incidents", "incidents_caught", "clues_used", "minutes_to_close",
]


def _row(view: dict, step: WhatIfStep) -> dict:
    card = (view.get("scorecard") or {}).get("accuracy") or {}
    missed_ids = set((view.get("scorecard") or {}).get("missed") or [])
    missed = {run_policy.category(b.get("kind")) for b in view.get("breaks") or [] if b.get("id") in missed_ids}
    find = view.get("find_score") or {}
    found = set(find.get("found") or [])
    missed |= {run_policy.category(i.get("kind")) for i in view.get("injections") or [] if i.get("id") not in found}
    resolution = store.loads(step.resolution_json) or {}
    return {
        "records_correct": card.get("records_correct", ""),
        "records_total": card.get("records_total", ""),
        "breaks_found": card.get("breaks_found", ""),
        "breaks_total": card.get("breaks_total", ""),
        "false_alarms": card.get("false_alarms", len(find.get("false_positive") or []) if find else ""),
        "categories": json.dumps(sorted(run_policy.step_categories(view))),
        "missed_categories": json.dumps(sorted(c for c in missed if c)),
        "bad_rows_found": len(found) if find else "",
        "bad_rows_total": find.get("total", "") if find else "",
        "resolved": resolution.get("resolved", ""),
        "rationale_words": len((step.rationale_text or "").split()) if step.rationale_text else "",
    }


def _season(step: WhatIfStep) -> list:
    """incidents, incidents_caught, clues_used, minutes_to_close (blank while open)."""
    inc = incidents_of(step)
    minutes = ""
    if step.completed_at and step.created_at:
        # SQLite hands back naive datetimes and Postgres aware ones; compare like with like.
        end, start = step.completed_at, step.created_at
        if (end.tzinfo is None) != (start.tzinfo is None):
            end, start = end.replace(tzinfo=None), start.replace(tzinfo=None)
        minutes = round((end - start).total_seconds() / 60, 1)
    return [inc["total"], inc["caught"], clues_of(step), minutes]


def stream_whatif_csv_rows(db: Session, policy_view):
    """CSV text chunks. ``policy_view`` turns a step row into run_policy's dict
    (the router's _policy_view, passed in so both read steps the same way)."""
    students = assessment_registration.exclude_test_groups(
        db.query(User.id, User.class_group).filter(User.role == UserRole.STUDENT), User.class_group).all()
    groups = dict(students)
    seqs = (db.query(WhatIfSequence).filter(WhatIfSequence.user_id.in_(list(groups) or [-1]))
            .order_by(WhatIfSequence.user_id, WhatIfSequence.er_diagram_question_id, WhatIfSequence.id).all())
    steps_by_seq = {}
    if seqs:
        for st in (db.query(WhatIfStep).filter(WhatIfStep.sequence_id.in_([s.id for s in seqs]))
                   .order_by(WhatIfStep.sequence_id, WhatIfStep.step_index).all()):
            steps_by_seq.setdefault(st.sequence_id, []).append(st)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(COLUMNS)
    yield buf.getvalue()
    buf.seek(0)
    buf.truncate(0)

    run_number = {}
    for seq in seqs:
        key = (seq.user_id, seq.er_diagram_question_id)
        run_number[key] = run_number.get(key, 0) + 1
        for st in steps_by_seq.get(seq.id, []):
            data = _row(policy_view(st), st)
            writer.writerow([
                anon_id(seq.user_id), groups.get(seq.user_id) or "", seq.er_diagram_question_id, run_number[key],
                seq.outcome or "", st.step_index, st.kind, st.status,
                data["records_correct"], data["records_total"], data["breaks_found"], data["breaks_total"],
                data["false_alarms"], data["categories"], data["missed_categories"],
                data["bad_rows_found"], data["bad_rows_total"], st.test_attempts or 0, data["resolved"],
                data["rationale_words"], int(bool(st.staff_flag)),
                *_season(st),
            ])
            yield buf.getvalue()
            buf.seek(0)
            buf.truncate(0)
