from datetime import datetime, timedelta, timezone
import csv
import io
import os
from pathlib import Path
import subprocess
import sys

import pytest
from sqlalchemy import text

from app.models.competition import Competition, CompetitionReview, CompetitionSubmission
from app.services import competition_explanation_grading as grading
from test_competition import report


def provider(monkeypatch, diagnosis, explanation):
    monkeypatch.setattr(grading, "_request_grade", lambda *args: ({
        "diagnosis_score": diagnosis, "explanation_score": explanation,
        "diagnosis_feedback": "Assessment of the written diagnosis.",
        "explanation_feedback": "Assessment of the described result changes.",
    }, "test-deployment", "test-response"))


@pytest.mark.parametrize("key,maximum", [("gameplay:0", 10), ("gameplay:1", 20)])
@pytest.mark.parametrize("correct", [False, True])
@pytest.mark.parametrize("diagnosis,explanation", [(0, 0), (2, 3), (5, 5)])
def test_seventy_five_twenty_five_points(published, monkeypatch, key, maximum, correct, diagnosis, explanation):
    client, session, identity, comp_id, part = published
    provider(monkeypatch, diagnosis, explanation)
    submitted, _ = report(client, part, key, correct=correct)
    expected = maximum * ((0.75 if correct else 0) + 0.25 * (diagnosis + explanation) / 10)
    score = submitted["answer_score"]
    assert score["total_score"] == expected and score["max_score"] == maximum
    assert score["sql_points"] == (maximum * 0.75 if correct else 0)
    assert score["explanation_points"] == maximum * 0.25 * (diagnosis + explanation) / 10
    assert not score["explanation_pending"]
    detail = client.get(f"/api/v1/competitions/{comp_id}").json()
    assert detail["participation"]["points"] == expected
    assert detail["leaderboard"]["rows"][0]["points"] == expected


def test_historical_best_total_is_retained_and_retries_never_stack(published, monkeypatch):
    client, session, identity, comp_id, part = published
    provider(monkeypatch, 5, 5)
    best, body = report(client, part, "gameplay:0", correct=True)
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    assert client.post(base + "/submissions", json=body).json()["answer_score"]["total_score"] == 10
    # Retained reports from before final submissions must keep their best total.
    stored = session.get(CompetitionSubmission, best["id"])
    worse = CompetitionSubmission(participation_id=part, item_key=stored.item_key,
        request_key="historical-later-report", incident_version_id=stored.incident_version_id,
        draft_revision=stored.draft_revision + 1, payload=stored.payload, status="graded",
        result={"restored": False}, explanation_grade={**stored.explanation_grade,
            "diagnosis_score": 0, "explanation_score": 0, "total_score": 0})
    session.add(worse)
    session.commit()
    assert client.get(base).json()["answer_score"]["submission_id"] == best["id"]
    assert client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["points"] == 10
    identity["id"] = 1
    outcomes = list(csv.DictReader(io.StringIO(client.get(f"/api/v1/admin/competitions/{comp_id}/exports/outcomes").text)))
    assert outcomes[0]["repair_correct"] == "False" and float(outcomes[0]["answer_points"]) == 10
    submissions = list(csv.DictReader(io.StringIO(client.get(f"/api/v1/admin/competitions/{comp_id}/exports/submissions").text)))
    assert float(next(row for row in submissions if row["submission_id"] == str(worse.id))["answer_points"]) == 0


def test_student_can_retry_retained_grading_after_close_with_no_new_submission(published, monkeypatch):
    client, session, identity, comp_id, part = published
    def unavailable(*args):
        raise grading.GradingConfigurationError("Synthetic missing configuration")
    monkeypatch.setattr(grading, "_request_grade", unavailable)
    accepted, _ = report(client, part, "gameplay:0", correct=True)
    assert accepted["explanation_grade"]["error_code"] == "configuration"
    assert accepted["answer_score"]["total_score"] == 7.5
    assert accepted["answer_score"]["explanation_points"] is None
    session.get(Competition, comp_id).closes_at = datetime.now(timezone.utc) - timedelta(days=1)
    session.commit()
    provider(monkeypatch, 5, 5)
    endpoint = f"/api/v1/competition-sessions/{part}/items/gameplay:0/submissions/{accepted['id']}/explanation-grade/retry"
    identity["id"] = 3
    assert client.post(endpoint).status_code == 404
    identity["id"] = 2
    assert client.post(endpoint.replace("gameplay:0", "gameplay:1")).status_code == 404
    recovered = client.post(endpoint)
    assert recovered.status_code == 200
    assert recovered.json()["explanation_grade"]["total_score"] == 10
    assert recovered.json()["answer_score"]["total_score"] == 10
    assert session.query(CompetitionSubmission).count() == 1
    assert client.post(endpoint).json()["answer_score"]["total_score"] == 10


def test_instructor_correction_updates_points_and_legacy_marks_use_original_scale(published, monkeypatch):
    client, session, identity, comp_id, part = published
    provider(monkeypatch, 5, 5)
    accepted, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    assert client.post(f"/api/v1/admin/competition-submissions/{accepted['id']}/reviews", json={
        "diagnosis_score": 0, "explanation_score": 0, "rationale": "The narrative does not explain the cause or results."}).status_code == 200
    assert client.get(f"/api/v1/admin/competitions/{comp_id}/participants").json()[0]["points"] == 7.5
    session.add(CompetitionReview(submission_id=accepted["id"], reviewer_id=1,
        diagnosis_score=3, explanation_score=3, rationale="Historical full marks on the 0–3 rubric.", rubric_version="rescue-v1"))
    session.commit()
    assert client.get(f"/api/v1/admin/competitions/{comp_id}/participants").json()[0]["points"] == 10


def test_historical_full_sql_awards_do_not_bypass_new_weights(published):
    client, session, identity, comp_id, part = published
    accepted, _ = report(client, part, "gameplay:0", correct=True)
    # Represents a retained pre-integration report with no explanation assessment.
    session.execute(text("UPDATE competition_submissions SET explanation_grade = NULL WHERE id = :id"), {"id": accepted["id"]})
    session.commit()
    summary = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert summary["points"] == 7.5
    assert summary["items"][0]["answer_score"]["explanation_pending"]


def test_backend_dotenv_loads_when_started_outside_backend(tmp_path):
    """Regression for launching the preview from the repository root."""
    import app.config
    config = tmp_path / "backend" / "app" / "config.py"
    config.parent.mkdir(parents=True)
    config.write_text(Path(app.config.__file__).read_text(encoding="utf-8"), encoding="utf-8")
    (config.parents[1] / ".env").write_text(
        "SECRET_KEY=test-only\nAI_PROVIDER=azure_openai\nAI_API_KEY=test-key\nAI_MODEL=test-model\nAI_AZURE_ENDPOINT=https://test.example\n", encoding="utf-8")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    env = {k: v for k, v in os.environ.items() if k not in {"SECRET_KEY", "AI_PROVIDER", "AI_API_KEY", "AI_MODEL", "AI_AZURE_ENDPOINT"}}
    completed = subprocess.run([sys.executable, "-c", "import runpy,sys; s=runpy.run_path(sys.argv[1])['settings']; print(s.AI_API_KEY == 'test-key' and s.AI_MODEL == 'test-model')", str(config)],
        cwd=elsewhere, env=env, capture_output=True, text=True, timeout=30)
    assert completed.returncode == 0 and completed.stdout.strip() == "True"
