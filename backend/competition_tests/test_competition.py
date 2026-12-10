import copy
import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from sqlalchemy import create_engine, event, func, inspect, select, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable, DropTable

from app.config import settings
from app.core.competition_comparator import matches
from app.core.competition_executor import execute, fixture_path
from app.database import Base
from app.models.competition import Competition, CompetitionDraft, CompetitionIncident, CompetitionIncidentVersion, CompetitionParticipation, CompetitionReward, CompetitionSubmission, CompetitionSurvey
from app.models.user import User, UserRole
from app.services.incident_authoring import adaptation, mutate, normalise_source, validate_document
from conftest import document


def report(client, part, key, *, correct=False, request_key=None):
    base = f"/api/v1/competition-sessions/{part}/items/{key}"
    incident = client.get(base)
    assert incident.status_code == 200, incident.text
    data = incident.json()
    reference = data["components"][0]["query"].replace("INNER JOIN", "LEFT JOIN")
    run = client.post(base + "/runs", json={"query": "SELECT 1 AS evidence"})
    assert run.status_code == 200, run.text
    payload = {"investigation_sql": "SELECT 1 AS evidence", "component_id": "directory", "evidence": "A registered person is absent from the report.",
               "diagnosis": "The join may exclude unmatched records.", "repair_sql": reference if correct else "SELECT 42 AS attempted_repair", "explanation": "I expect unmatched people to appear, but have not yet resolved the query.", "run_id": run.json()["run_id"]}
    saved = client.put(base + "/draft", json={"revision": data["draft"]["revision"], "report": payload})
    assert saved.status_code == 200, saved.text
    body = {"revision": saved.json()["revision"], "request_key": request_key or uuid.uuid4().hex}
    response = client.post(base + "/submissions", json=body)
    assert response.status_code == 200, response.text
    return response.json(), body


def gameplay(client, part):
    data = client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0")
    assert data.status_code == 200, data.text


def test_complete_participation_with_every_repair_incorrect(published):
    client, session, identity, comp_id, part = published
    gameplay(client, part)
    for index in (2, 0, 1):
        result, _ = report(client, part, f"gameplay:{index}")
        assert result["submitted"] and not result["feedback"]["restored"]
    completed = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert completed["participation_complete"] and completed["phase"] == "complete"
    assert completed["points"] == 13.5 and completed["badges"] == []
    survey = client.post(f"/api/v1/competition-sessions/{part}/survey", json={"usability": 4, "engagement": 4})
    assert survey.status_code == 200


def test_restoration_and_retry_award_exactly_once(published):
    client, session, identity, comp_id, part = published
    gameplay(client, part)
    result, body = report(client, part, "gameplay:0", correct=True)
    assert result["feedback"]["restored"]
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    again = client.post(base + "/submissions", json=body)
    assert again.json()["id"] == result["id"]
    body["request_key"] = uuid.uuid4().hex
    assert client.post(base + "/submissions", json=body).status_code == 409
    summary = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert summary["points"] == 9.75
    assert session.query(CompetitionReward).filter_by(participation_id=part).count() == 1


@pytest.mark.parametrize("correct", [False, True])
@pytest.mark.parametrize("judge_outage", [False, True])
def test_accepted_mission_is_locked_even_when_wrong_or_judging_fails(published, monkeypatch, correct, judge_outage):
    client, session, identity, comp_id, part = published
    if judge_outage:
        from app.services import competition as service
        def unavailable(*args):
            raise OSError("Synthetic judge outage")
        monkeypatch.setattr(service, "judge", unavailable)
    accepted, body = report(client, part, "gameplay:0", correct=correct)
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    before = client.get(base).json()
    assert before["read_only"] and before["draft"]["submitted"]
    for suffix, payload in (("/runs", {"query": "SELECT 1"}),
                            ("/checks", {"query": "SELECT 1", "component_id": "directory"}),
                            ("/help", None),
                            ("/submissions", {**body, "request_key": "new-attempt"})):
        assert client.post(base + suffix, json=payload).status_code == 409
    assert client.put(base + "/draft", json={"revision": body["revision"], "report": {
        **before["draft"]["report"], "explanation": "An edit from a second tab"}}).status_code == 409
    assert client.get(base).json()["draft"] == before["draft"]
    assert session.query(CompetitionSubmission).filter_by(participation_id=part, item_key="gameplay:0").count() == 1
    entry = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["items"][0]
    assert entry["explanation_grade"] == accepted["explanation_grade"]
    assert "diagnosis_feedback" not in entry["explanation_grade"]
    assert not client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:1").json()["read_only"]
    assert client.put(f"/api/v1/competition-sessions/{part}/items/gameplay:1/draft", json={"revision": 0, "report": {"explanation": "Other mission stays editable"}}).status_code == 200


def test_draft_saved_while_waiting_to_submit_is_not_silently_frozen(published, monkeypatch):
    from app.services import competition as service
    client, session, identity, comp_id, part = published
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    data = client.get(base).json()
    run = client.post(base + "/runs", json={"query": "SELECT 1"}).json()
    payload = {"component_id": "directory", "evidence": "An unmatched person is absent.",
               "diagnosis": "The inner join excludes unmatched people.", "repair_sql": "SELECT 42",
               "explanation": "The directory omits people without addresses.", "run_id": run["run_id"]}
    saved = client.put(base + "/draft", json={"revision": data["draft"]["revision"], "report": payload}).json()
    original = service.acquire
    def concurrent_save(db, user_id):
        token = original(db, user_id)
        draft = session.query(CompetitionDraft).filter_by(participation_id=part, item_key="gameplay:0").one()
        draft.payload = {**payload, "explanation": "A newer saved explanation"}
        draft.revision += 1
        session.commit()
        return token
    monkeypatch.setattr(service, "acquire", concurrent_save)
    assert client.post(base + "/submissions", json={"revision": saved["revision"], "request_key": "stale-submission"}).status_code == 409
    assert session.query(CompetitionSubmission).count() == 0
    latest = client.get(base).json()
    assert not latest["draft"]["submitted"] and not latest["read_only"]
    assert latest["draft"]["report"]["explanation"] == "A newer saved explanation"
    monkeypatch.setattr(service, "acquire", original)
    assert client.post(base + "/submissions", json={"revision": latest["draft"]["revision"], "request_key": "current-submission"}).json()["submitted"]


def test_autosave_started_before_acceptance_cannot_overwrite_final_answer(published, monkeypatch):
    from app.services import competition as service
    client, session, identity, comp_id, part = published
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    client.get(base)
    original = service.get_draft
    def accept_before_save(db, participation_id, key):
        draft = original(db, participation_id, key)
        # Another worker accepts the answer after save_draft's initial check.
        retained = session.query(CompetitionDraft).filter_by(participation_id=part, item_key=key).one()
        retained.submitted = 1
        retained.payload = {"explanation": "The accepted explanation"}
        session.commit()
        return draft
    monkeypatch.setattr(service, "get_draft", accept_before_save)
    response = client.put(base + "/draft", json={"revision": 0, "report": {"explanation": "Late autosave"}})
    assert response.status_code == 409
    session.expire_all()
    retained = session.query(CompetitionDraft).filter_by(participation_id=part, item_key="gameplay:0").one()
    assert retained.submitted == 1 and retained.revision == 0
    assert retained.payload["explanation"] == "The accepted explanation"


def test_missions_open_immediately_and_removed_tests_cannot_be_started(published):
    client, session, identity, comp_id, part = published
    data = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert data["phase"] == "gameplay"
    assert len(data["items"]) == 3 and all(i["key"].startswith("gameplay:") for i in data["items"])
    assert "pre_submitted" not in data and "post_submitted" not in data
    assert client.get("/assistance").status_code == 200
    for phase in ("pre_test", "post_test"):
        assert client.post(f"/api/v1/competition-sessions/{part}/phases/{phase}/start").status_code == 422
        assert client.get(f"/api/v1/competition-sessions/{part}/items/{phase}:0").status_code == 404
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    assert client.post(base + "/submissions", json={"request_key": "empty-report", "revision": 0}).status_code == 400
    assert client.post(f"/api/v1/competition-sessions/{part}/phases/gameplay/submit").status_code == 400
    assert client.post(base + "/help").status_code == 200
    assert client.post(base + "/checks", json={"query": "SELECT 1", "component_id": "directory"}).status_code == 200


def test_private_fields_cross_user_access_and_draft_conflict(published):
    client, session, identity, comp_id, part = published
    gameplay(client, part)
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    data = client.get(base).json()
    forbidden = {"reference_query", "culprit_component", "fault_cause", "approved_outputs", "scenarios", "source_id", "fault_template"}
    def check(value):
        if isinstance(value, dict):
            assert not forbidden.intersection(value)
            for v in value.values(): check(v)
        elif isinstance(value, list):
            for v in value: check(v)
    check(data)
    first = client.put(base + "/draft", json={"revision": 0, "report": {"evidence": "Saved in tab one"}})
    assert first.status_code == 200
    conflict = client.put(base + "/draft", json={"revision": 0, "report": {"evidence": "Stale tab"}})
    assert conflict.status_code == 409
    assert client.get(base).json()["draft"]["report"]["evidence"] == "Saved in tab one"
    identity["id"] = 3
    assert client.get(base).status_code == 404
    assert client.put(base + "/draft", json={"revision": 1, "report": {}}).status_code == 404
    assert client.get("/api/v1/admin/competition-incidents").status_code == 403


def test_help_persists_and_runs_do_not_submit_or_award(published):
    client, session, identity, comp_id, part = published
    gameplay(client, part)
    base = f"/api/v1/competition-sessions/{part}/items/gameplay:0"
    assert client.post(base + "/help").json()["level"] == 1
    assert client.get(base).json()["checkpoints"] == ["Compare people with the directory."]
    run = client.post(base + "/runs", json={"query": "SELECT * FROM missing_table"})
    assert run.status_code == 200 and not run.json()["success"]
    summary = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert summary["points"] == 0
    assert not next(i for i in summary["items"] if i["key"] == "gameplay:0")["submitted"]


def test_enabled_flag_and_staff_preparation(environment, monkeypatch):
    client, session, identity, engine = environment
    monkeypatch.setattr(settings, "COMPETITIONS_ENABLED", False)
    assert client.get("/api/v1/competitions/capabilities").json() == {"enabled": False}
    assert client.get("/api/v1/competitions").status_code == 404
    assert client.get("/api/v1/admin/competition-incidents").status_code == 200


def test_snapshot_and_export_reconciliation(published):
    client, session, identity, comp_id, part = published
    gameplay(client, part)
    result, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    version = session.query(CompetitionIncidentVersion).first()
    before = json.dumps(version.document, sort_keys=True)
    row = client.get(f"/api/v1/admin/competition-incidents/{version.incident_id}").json()
    changed = copy.deepcopy(row["document"]); changed["complaint"] = "An updated complaint in the source draft only."
    response = client.put(f"/api/v1/admin/competition-incidents/{version.incident_id}", json={"document": changed, "revision": row["revision"]})
    assert response.status_code == 200
    session.expire_all()
    assert json.dumps(session.get(CompetitionIncidentVersion, version.id).document, sort_keys=True) == before
    export = client.get(f"/api/v1/admin/competitions/{comp_id}/exports/outcomes")
    assert export.status_code == 200 and "missing" in export.text
    assert "student@example.test" not in export.text
    review = client.post(f"/api/v1/admin/competition-submissions/{result['id']}/reviews", json={"diagnosis_score": 2, "explanation_score": 1, "rationale": "Reasonable hypothesis; limited consequence evidence."})
    assert review.status_code == 200
    assert client.get(f"/api/v1/admin/competitions/{comp_id}/submissions").json()[0]["reviews"][0]["diagnosis_score"] == 2


def test_typed_comparator_keeps_duplicates_aliases_precision_and_whitespace():
    same = lambda rows, cols=["a", "a"]: {"columns": cols, "rows": rows}
    assert matches(same([[1, 2], [1, 2]]), same([[1, 2], [1, 2]]))
    assert not matches(same([[1, 2]]), same([[1, 2], [1, 2]]))
    assert not matches(same([[1, 2]]), same([[9, 2]]))
    assert not matches(same([[9007199254740993, "a  b"]]), same([[9007199254740992, "a b"]]))
    assert not matches(same([[None, ""]]), same([["", None]]))
    assert matches(same([[2, 1], [1, 2]]), same([[1, 2], [2, 1]]))
    assert not matches(same([[2, 1], [1, 2]]), same([[1, 2], [2, 1]]), order_sensitive=True)
    assert not matches(same([], ["wrong"]), same([], ["expected"]))


@pytest.mark.parametrize("query", ["DROP TABLE Safe", "SELECT 1; SELECT 2", "ATTACH DATABASE ':memory:' AS other", "PRAGMA writable_schema=ON", "SELECT load_extension('bad')", "SELECT random()"])
def test_executor_rejects_writes_stacked_queries_and_unsafe_functions(environment, query):
    result = execute("CREATE TABLE Safe(id INTEGER);", "INSERT INTO Safe VALUES (1);", query)
    assert not result["success"]
    assert execute("CREATE TABLE Safe(id INTEGER);", "INSERT INTO Safe VALUES (1);", "SELECT id FROM Safe")["rows"] == [[1]]


def test_comments_strings_limits_and_cooperative_deadline(environment, monkeypatch):
    schema = "CREATE TABLE Safe(id INTEGER);"
    assert execute(schema, "", "-- a harmless comment\nSELECT 'UPDATE; is text' AS value")["success"]
    preview = execute(schema, "", "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<300) SELECT x FROM n", preview=True)
    assert preview["truncated"] and len(preview["rows"]) == 200
    monkeypatch.setattr(settings, "COMPETITION_QUERY_SECONDS", 0.02)
    result = execute(schema, "", "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<100000000) SELECT SUM(x) FROM n")
    assert not result["success"] and result["execution_time_ms"] < 1500


def test_source_adapter_idempotence_and_quarantine(environment):
    client, session, identity, engine = environment
    raw = {"id": "175", "title": "Two Tables", "sql_schema": "CREATE TABLE Person(id int, name varchar(20)); CREATE TABLE Address(personId int, city varchar(20)); TRUNCATE TABLE Person; INSERT INTO Person VALUES (1,'A');", "answer": "SELECT p.name,a.city FROM Person p LEFT JOIN Address a ON p.id=a.personId"}
    first = client.post("/api/v1/admin/competition-sources/import", json={"entries": [raw], "authorised": True})
    assert first.status_code == 200 and first.json()[0]["eligible"]
    again = client.post("/api/v1/admin/competition-sources/import", json={"entries": [raw], "authorised": True})
    assert first.json()[0]["id"] == again.json()[0]["id"]
    bad = client.post("/api/v1/admin/competition-sources/import", json={"entries": [{"id": "bad", "title": "Missing answer"}]})
    assert bad.status_code == 200 and not bad.json()[0]["eligible"]
    snap, _ = normalise_source(raw)
    adapted = adaptation(snap, "left_to_inner", "A person disappeared from the directory.", "All people must be visible, with NULL for missing addresses.")
    assert not validate_document(adapted)["valid"]  # Duplicate placeholder fixtures.


def test_validation_rejects_wrong_oracle_runtime_fault_and_equivalent_mutant(environment):
    valid = document()
    assert validate_document(valid)["valid"]
    manual = copy.deepcopy(valid); manual["fault_template"] = "manual:v1"
    assert validate_document(manual)["valid"]
    manual["components"][0]["query"] = manual["components"][0]["reference_query"]
    assert not validate_document(manual)["valid"]
    wrong = copy.deepcopy(valid); wrong["scenarios"][0]["approved_outputs"]["directory"]["rows"] = []
    assert not validate_document(wrong)["valid"]
    bad = copy.deepcopy(valid); bad["components"][0]["query"] = "SELECT missing FROM nowhere"
    assert not validate_document(bad)["valid"]
    equivalent = copy.deepcopy(valid); equivalent["components"][0]["query"] = equivalent["components"][0]["reference_query"]
    assert not validate_document(equivalent)["valid"]


def _remove_competition_tables(engine):
    # Simulate an existing application database before Competition was deployed.
    tables = [t for t in Base.metadata.sorted_tables if t.name == "competitions" or t.name.startswith("competition_")]
    with engine.begin() as conn:
        for table in reversed(tables):
            conn.execute(DropTable(table, if_exists=True))
    return {t.name for t in tables}


def test_competition_schema_does_not_run_unrelated_metadata_hooks(environment):
    client, session, identity, engine = environment
    from run_competition_migration import migrate
    _remove_competition_tables(engine)
    metadata_events = []

    def record_metadata_event(*args, **kwargs):
        metadata_events.append(True)

    event.listen(Base.metadata, "before_create", record_metadata_event)
    event.listen(Base.metadata, "after_drop", record_metadata_event)
    try:
        migrate(engine)
        _remove_competition_tables(engine)
    finally:
        event.remove(Base.metadata, "before_create", record_metadata_event)
        event.remove(Base.metadata, "after_drop", record_metadata_event)
    assert metadata_events == []


def test_migration_is_idempotent_and_preserves_users(environment):
    client, session, identity, engine = environment
    from run_competition_migration import migrate
    expected = _remove_competition_tables(engine)
    existing = set(inspect(engine).get_table_names())
    with engine.connect() as conn:
        users_before = conn.execute(select(User.__table__).order_by(User.id)).all()
    created = migrate(engine)
    assert set(created) == expected
    assert migrate(engine) == created
    assert set(inspect(engine).get_table_names()) == existing | expected
    with engine.connect() as conn:
        assert conn.execute(select(User.__table__).order_by(User.id)).all() == users_before
    assert session.execute(select(func.count()).select_from(CompetitionParticipation)).scalar() == 0
    ddl = str(CreateTable(CompetitionSubmission.__table__).compile(dialect=postgresql.dialect()))
    assert 'UNIQUE (participation_id, request_key)' in ddl


def test_migration_preserves_competitions_when_another_table_is_missing(environment):
    client, session, identity, engine = environment
    from run_competition_migration import migrate
    row = Competition(title="Retained competition", topic="joins", config={"missions": []}, created_by=1)
    session.add(row)
    session.commit()
    row_id = row.id
    session.rollback()
    CompetitionSurvey.__table__.drop(bind=engine)
    migrate(engine)
    session.expire_all()
    assert session.get(Competition, row_id).title == "Retained competition"
    assert inspect(engine).has_table("competition_surveys")


def test_migration_requires_existing_application_users():
    from run_competition_migration import migrate
    engine = create_engine("sqlite://")
    try:
        with pytest.raises(RuntimeError, match="Initialise the application users table"):
            migrate(engine)
        assert inspect(engine).get_table_names() == []
    finally:
        engine.dispose()


def test_concurrent_postgresql_workers_create_competition_tables(environment):
    client, session, identity, engine = environment
    if engine.dialect.name != "postgresql":
        pytest.skip("Requires the PostgreSQL test database used by CI")
    from run_competition_migration import migrate
    expected = _remove_competition_tables(engine)
    barrier = Barrier(4)

    def start_worker(_):
        barrier.wait(timeout=15)
        return set(migrate(engine))

    with ThreadPoolExecutor(max_workers=4) as workers:
        results = list(workers.map(start_worker, range(4)))
    assert results == [expected] * 4
    assert expected <= set(inspect(engine).get_table_names())


def test_source_permission_allows_approval_without_output_review(environment):
    client, session, identity, engine = environment
    doc = document("Approval")
    raw = {"id": "approval-source", "title": "Approval exercise", "schema_sql": doc["schema_sql"],
           "sample_data_sql": doc["scenarios"][0]["seed_sql"], "correct_answer_query": doc["components"][0]["reference_query"]}
    imported = client.post("/api/v1/admin/competition-sources/import", json={"entries": [raw]})
    assert imported.status_code == 200 and not imported.json()[0]["authorised"]
    source_id = imported.json()[0]["id"]
    doc["oracle_confirmed"] = False
    incident = client.post("/api/v1/admin/competition-incidents", json={"document": doc, "source_id": source_id}).json()
    incident_id = incident["id"]
    checked = client.post(f"/api/v1/admin/competition-incidents/{incident_id}/validate")
    assert checked.json()["valid"], checked.text
    assert client.post(f"/api/v1/admin/competition-incidents/{incident_id}/approve").status_code == 400
    permission = client.post(f"/api/v1/admin/competition-sources/{source_id}/authorise")
    assert permission.status_code == 200 and permission.json()["authorised"]
    assert client.get(f"/api/v1/admin/competition-sources/{source_id}").json()["authorised"]
    approved = client.post(f"/api/v1/admin/competition-incidents/{incident_id}/approve")
    assert approved.status_code == 200, approved.text
    version = approved.json()["version_id"]
    assert client.post(f"/api/v1/admin/competition-incidents/{incident_id}/approve").json()["version_id"] == version
    assert version in {row["id"] for row in client.get("/api/v1/admin/competition-incident-versions").json()}
    reopened = client.get(f"/api/v1/admin/competition-incidents/{incident_id}").json()
    assert not reopened["document"]["oracle_confirmed"] and reopened["status"] == "approved"
    assert "/api/v1/admin/competitions/pilot" not in client.app.openapi()["paths"]


@pytest.mark.parametrize("reference_component", ["directory", "summary"])
def test_bank_question_can_be_snapshotted_and_adapted_without_changing_original(environment, reference_component):
    client, session, identity, engine = environment
    from app.models.question import Question, Difficulty
    doc = document("Bank")
    reference = next(component["reference_query"] for component in doc["components"] if component["id"] == reference_component)
    question = Question(title="Existing bank exercise", description=doc["business_rules"], difficulty=Difficulty.MEDIUM,
                        schema_sql=doc["schema_sql"], sample_data_sql=doc["scenarios"][0]["seed_sql"],
                        correct_answer_query=reference, correct_answer_hash="bank-test", db_file_path="unused-bank-test.db", created_by=1)
    session.add(question)
    session.commit()
    question_id = question.id
    imported = client.post(f"/api/v1/admin/competition-sources/from-question/{question_id}")
    assert imported.status_code == 200 and imported.json()["eligible"], imported.text
    source_id = imported.json()["id"]
    assert client.post(f"/api/v1/admin/competition-sources/from-question/{question_id}").json()["id"] == source_id
    assert client.post(f"/api/v1/admin/competition-sources/{source_id}/authorise").json()["authorised"]
    adapted = client.post(f"/api/v1/admin/competition-sources/{source_id}/adapt", json={
        "complaint": doc["complaint"], "business_rules": doc["business_rules"]})
    assert adapted.status_code == 200, adapted.text
    result = client.get(f"/api/v1/admin/competition-incidents/{adapted.json()['id']}").json()
    assert result["source_id"] == source_id and not result["document"]["oracle_confirmed"]
    assert result["document"]["fault_template"] == "manual:v1"
    assert all(component["query"] == component["reference_query"] for component in result["document"]["components"])
    session.expire_all()
    assert session.get(Question, question_id).correct_answer_query == reference


@pytest.mark.parametrize("template, reference", [
    ("left_to_inner", "SELECT p.id, a.city FROM Person p LEFT JOIN Address a ON p.id=a.person_id"),
    ("remove_distinct", "SELECT DISTINCT name FROM Person"),
    ("invert_exists", "SELECT id FROM Person WHERE NOT EXISTS (SELECT 1 FROM Address WHERE person_id=Person.id)"),
    ("count_all", "SELECT COUNT(name) AS names FROM Person"),
])
def test_optional_fault_templates_generate_executable_faults_and_require_staff(environment, template, reference):
    client, session, identity, engine = environment
    response = client.post("/api/v1/admin/competition-faults/generate", json={"template": template, "reference_query": reference})
    assert response.status_code == 200, response.text
    generated = response.json()
    assert generated["fault_template"] == template + ":v1"
    assert len(generated["fault_cause"]) >= 10
    schema = "CREATE TABLE Person(id INTEGER, name TEXT); CREATE TABLE Address(person_id INTEGER, city TEXT);"
    seed = "INSERT INTO Person VALUES (1,'A'),(2,'A'),(3,NULL); INSERT INTO Address VALUES (1,'East');"
    expected = execute(schema, seed, reference)
    actual = execute(schema, seed, generated["query"])
    assert expected["success"] and actual["success"]
    assert not matches(actual, expected)
    identity["id"] = 2
    assert client.post("/api/v1/admin/competition-faults/generate", json={"template": template, "reference_query": reference}).status_code == 403


def test_optional_fault_generation_rejects_incompatible_templates(environment):
    client, session, identity, engine = environment
    response = client.post("/api/v1/admin/competition-faults/generate", json={"template": "left_to_inner", "reference_query": "SELECT 1 AS value"})
    assert response.status_code == 400
    assert "requires a LEFT JOIN" in response.json()["detail"]
    assert client.post("/api/v1/admin/competition-faults/generate", json={"template": "unknown", "reference_query": "SELECT 1"}).status_code == 422


def test_execution_lease_blocks_competing_requests(published):
    client, session, identity, comp_id, part = published
    from app.services.competition import acquire, release
    gameplay(client, part)
    token = acquire(session, 2)
    try:
        response = client.post(f'/api/v1/competition-sessions/{part}/items/gameplay:0/runs', json={'query': 'SELECT 1'})
        assert response.status_code == 409
    finally:
        release(session, 2, token)
    assert client.post(f'/api/v1/competition-sessions/{part}/items/gameplay:0/runs', json={'query': 'SELECT 1'}).status_code == 200


def test_judge_failure_preserves_participation_and_retries_frozen_report(published, monkeypatch):
    client, session, identity, comp_id, part = published
    from app.services import competition as service
    original = service.judge
    def broken(*_args):
        raise OSError("Synthetic fixture-store outage")
    monkeypatch.setattr(service, "judge", broken)
    result, body = report(client, part, "gameplay:0", correct=True)
    assert result["status"] == "judge_error" and result["submitted"] and result["feedback"] is None
    assert client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["items"][0]["submitted"]
    monkeypatch.setattr(service, "judge", original)
    identity["id"] = 1
    assert client.put(f"/api/v1/admin/competitions/{comp_id}/window", json={"closes_at": "2020-01-01T00:00:00Z"}).status_code == 200
    identity["id"] = 2
    recovered = client.post(f"/api/v1/competition-sessions/{part}/items/gameplay:0/submissions", json=body)
    assert recovered.status_code == 200 and recovered.json()["status"] == "graded"
    assert recovered.json()["id"] == result["id"] and recovered.json()["feedback"]["restored"]


def test_outcome_export_uses_latest_report_and_review_is_audited(published):
    client, session, identity, comp_id, part = published
    latest, _ = report(client, part, "gameplay:0", correct=False)
    identity["id"] = 1
    import csv, io
    response = client.get(f"/api/v1/admin/competitions/{comp_id}/exports/outcomes")
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert rows[0]["repair_correct"] == "False"
    assert len(rows) == 3 and rows[1]["submission_status"] == "missing"
    for mark in (1, 3):
        assert client.post(f"/api/v1/admin/competition-submissions/{latest['id']}/reviews", json={"diagnosis_score": mark, "explanation_score": mark, "rationale": "Reviewed against the cause and consequence rubric."}).status_code == 200
    reviews = client.get(f"/api/v1/admin/competitions/{comp_id}/submissions").json()[0]["reviews"]
    assert len(reviews) == 2 and reviews[0]["diagnosis_score"] == 3


def test_judge_outage_keeps_attempt_credit_and_staff_can_retry(published, monkeypatch):
    client, session, identity, comp_id, part = published
    from app.services import competition as service
    gameplay(client, part)
    original = service.judge
    def broken(*_args):
        raise OSError('Synthetic judging outage')
    monkeypatch.setattr(service, 'judge', broken)
    result, _ = report(client, part, 'gameplay:0', correct=True)
    assert result['status'] == 'judge_error'
    assert client.get(f'/api/v1/competitions/{comp_id}').json()['participation']['points'] == 2.25
    monkeypatch.setattr(service, 'judge', original)
    identity['id'] = 1
    retried = client.post(f"/api/v1/admin/competition-submissions/{result['id']}/retry")
    assert retried.status_code == 200 and retried.json()['feedback']['restored']
    identity['id'] = 2
    assert client.get(f'/api/v1/competitions/{comp_id}').json()['participation']['points'] == 9.75


def test_window_offsets_are_normalised_and_serialised_as_utc(published):
    client, session, identity, comp_id, part = published
    identity['id'] = 1
    response = client.put(f'/api/v1/admin/competitions/{comp_id}/window', json={
        'opens_at': '2030-01-02T18:00:00+08:00', 'closes_at': '2030-01-02T19:00:00+08:00'})
    assert response.status_code == 200
    assert response.json()['opens_at'].startswith('2030-01-02T10:00:00')
    assert response.json()['opens_at'].endswith(('Z', '+00:00'))
    identity['id'] = 2
    metadata = client.get(f'/api/v1/competitions/{comp_id}').json()
    assert metadata['closes_at'].startswith('2030-01-02T11:00:00')
    assert not metadata['open']


def test_unpublish_and_republish_preserve_frozen_content_and_student_work(published):
    client, session, identity, comp_id, part = published
    submitted, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    before = client.get(f"/api/v1/admin/competitions/{comp_id}").json()
    hidden = client.post(f"/api/v1/admin/competitions/{comp_id}/unpublish")
    assert hidden.status_code == 200 and not hidden.json()["published"]
    assert hidden.json()["content_hash"] == before["content_hash"]
    assert hidden.json()["config"] == before["config"]
    changed = {k: before[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    changed["title"] = "Changed after publication"
    assert client.put(f"/api/v1/admin/competitions/{comp_id}", json=changed).status_code == 400
    assert client.get(f"/api/v1/admin/competitions/{comp_id}/participants").json()[0]["points"] == 9.75
    identity["id"] = 2
    assert client.get("/api/v1/competitions").json() == []
    assert client.get(f"/api/v1/competitions/{comp_id}").status_code == 404
    assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 404
    identity["id"] = 1
    restored = client.post(f"/api/v1/admin/competitions/{comp_id}/publish")
    assert restored.status_code == 200 and restored.json()["published"]
    assert restored.json()["content_hash"] == before["content_hash"]
    identity["id"] = 2
    assert client.post(f"/api/v1/competitions/{comp_id}/join").json()["participation_id"] == part
    assert client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["points"] == 9.75
    assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").json()["draft"]["submitted"]
    session.expire_all()
    assert session.get(CompetitionSubmission, submitted["id"]).result["restored"]


def test_unapprove_retires_versions_without_changing_running_competitions(published):
    client, session, identity, comp_id, part = published
    identity["id"] = 1
    version = session.query(CompetitionIncidentVersion).order_by(CompetitionIncidentVersion.id).first()
    base = f"/api/v1/admin/competition-incidents/{version.incident_id}"
    before = client.get(base).json()
    response = client.post(base + "/unapprove")
    assert response.status_code == 200 and response.json()["status"] == "draft"
    assert response.json()["revision"] > before["revision"]
    assert version.id not in {v["id"] for v in client.get("/api/v1/admin/competition-incident-versions").json()}
    assert client.post(base + "/validate").json()["valid"]
    assert version.id not in {v["id"] for v in client.get("/api/v1/admin/competition-incident-versions").json()}
    assert version.id in {v["id"] for v in client.get("/api/v1/admin/competition-incident-versions?include_retired=true").json()}
    draft = client.post("/api/v1/admin/competitions", json={"title": "Retired selection", "description": "", "topic": "joins", "config": {"missions": [version.id]}})
    assert draft.status_code == 200
    assert client.post(f"/api/v1/admin/competitions/{draft.json()['id']}/publish").status_code == 400
    identity["id"] = 2
    assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 200
    identity["id"] = 1
    # Existing frozen competitions can be hidden and republished with their snapshots.
    assert client.post(f"/api/v1/admin/competitions/{comp_id}/unpublish").status_code == 200
    assert client.post(f"/api/v1/admin/competitions/{comp_id}/publish").status_code == 200
    reapproved = client.post(base + "/approve")
    assert reapproved.status_code == 200 and reapproved.json()["version_id"] == version.id
    assert version.id in {v["id"] for v in client.get("/api/v1/admin/competition-incident-versions").json()}
    assert client.post(f"/api/v1/admin/competitions/{draft.json()['id']}/publish").status_code == 200


def test_deleted_incident_preserves_live_snapshots_and_submissions(published):
    client, session, identity, comp_id, part = published
    submitted, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    version = session.query(CompetitionIncidentVersion).order_by(CompetitionIncidentVersion.id).first()
    base = f"/api/v1/admin/competition-incidents/{version.incident_id}"
    before = client.get(base).json()
    assert client.delete(base).json() == {"deleted": True}
    assert version.incident_id not in {r["id"] for r in client.get("/api/v1/admin/competition-incidents").json()}
    assert version.id not in {r["id"] for r in client.get("/api/v1/admin/competition-incident-versions").json()}
    assert client.get(base).status_code == 404
    assert client.put(base, json={"document": before["document"], "revision": before["revision"]}).status_code == 404
    for action in ("validate", "approve", "unapprove"):
        assert client.post(base + "/" + action).status_code == 404
    assert client.get(base + "/preview").status_code == 404
    assert client.get(f"/api/v1/admin/competition-incident-versions/{version.id}").json()["document"] == version.document
    draft = client.post("/api/v1/admin/competitions", json={"title": "Deleted selection", "description": "", "topic": "joins", "config": {"missions": [version.id]}})
    assert draft.status_code == 200
    assert client.post(f"/api/v1/admin/competitions/{draft.json()['id']}/publish").status_code == 400
    identity["id"] = 2
    assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 200
    assert client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["points"] == 9.75
    session.expire_all()
    assert session.get(CompetitionIncident, version.incident_id).is_deleted
    assert session.get(CompetitionSubmission, submitted["id"]).incident_version_id == version.id


@pytest.mark.parametrize("resource", ["competition-incidents", "competitions"])
def test_staff_can_delete_drafts(environment, resource):
    client, session, identity, engine = environment
    incident = client.post("/api/v1/admin/competition-incidents", json={"document": document()}).json()
    if resource == "competition-incidents":
        row_id = incident["id"]
    else:
        assert client.post(f"/api/v1/admin/competition-incidents/{incident['id']}/validate").json()["valid"]
        version = client.post(f"/api/v1/admin/competition-incidents/{incident['id']}/approve").json()["version_id"]
        created = client.post("/api/v1/admin/competitions", json={"title": "Draft for deletion", "description": "", "topic": "joins", "config": {"missions": [version]}})
        assert created.status_code == 200
        row_id = created.json()["id"]
    assert client.delete(f"/api/v1/admin/{resource}/{row_id}").status_code == 200
    assert row_id not in {r["id"] for r in client.get(f"/api/v1/admin/{resource}").json()}
    assert client.get(f"/api/v1/admin/{resource}/{row_id}").status_code == 404


def test_delete_published_competition_hides_access_and_retains_history(published):
    client, session, identity, comp_id, part = published
    submitted, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    base = f"/api/v1/admin/competitions/{comp_id}"
    assert client.delete(base).json() == {"deleted": True}
    assert comp_id not in {r["id"] for r in client.get("/api/v1/admin/competitions").json()}
    for suffix in ("", "/participants", "/submissions", "/exports/outcomes"):
        assert client.get(base + suffix).status_code == 404
    for action in ("publish", "unpublish"):
        assert client.post(base + "/" + action).status_code == 404
    assert client.put(base + "/window", json={"opens_at": None, "closes_at": None}).status_code == 404
    assert len(client.get("/api/v1/admin/competition-incident-versions").json()) == 3
    identity["id"] = 2
    assert client.get("/api/v1/competitions").json() == []
    assert client.get(f"/api/v1/competitions/{comp_id}").status_code == 404
    assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 404
    session.expire_all()
    assert session.get(Competition, comp_id).is_deleted
    assert session.get(CompetitionParticipation, part)
    assert session.get(CompetitionSubmission, submitted["id"])
    assert session.query(CompetitionReward).filter_by(participation_id=part).one().xp == 10


@pytest.mark.parametrize("role", [UserRole.STAFF, UserRole.ADMIN])
@pytest.mark.parametrize("resource", ["competition-incidents", "competitions"])
def test_delete_all_includes_drafts_preserves_history_and_keeps_other_resource(published, role, resource):
    client, session, identity, comp_id, part = published
    submitted, _ = report(client, part, "gameplay:0", correct=True)
    identity["id"] = 1
    session.get(User, 1).role = role
    session.commit()
    version = session.query(CompetitionIncidentVersion).order_by(CompetitionIncidentVersion.id).first()
    client.post("/api/v1/admin/competition-incidents", json={"document": document("Draft")})
    client.post("/api/v1/admin/competitions", json={"title": "Draft", "description": "", "topic": "joins", "config": {"missions": [version.id]}})
    base = f"/api/v1/admin/{resource}"
    items = client.get(base).json()
    assert len(items) == (4 if resource == "competition-incidents" else 2)
    # Already deleted records must not be counted again or have their revisions changed.
    removed_id = items[0]["id"]
    assert client.delete(f"{base}/{removed_id}").status_code == 200
    model = CompetitionIncident if resource == "competition-incidents" else Competition
    session.expire_all()
    previous_revision = session.get(model, removed_id).revision if resource == "competition-incidents" else None
    assert client.delete(base).json() == {"deleted_count": len(items) - 1}
    assert client.get(base).json() == []
    assert client.delete(base).json() == {"deleted_count": 0}
    session.expire_all()
    assert all(session.get(model, row["id"]).is_deleted for row in items)
    assert session.get(CompetitionParticipation, part)
    assert session.get(CompetitionSubmission, submitted["id"])
    assert session.query(CompetitionReward).filter_by(participation_id=part).one().xp == 10
    assert client.get(f"/api/v1/admin/competition-incident-versions/{version.id}").status_code == 200
    if resource == "competition-incidents":
        assert session.get(model, removed_id).revision == previous_revision
        assert client.get("/api/v1/admin/competition-incident-versions").json() == []
        assert all(not v.is_approved for v in session.query(CompetitionIncidentVersion))
        assert len(client.get("/api/v1/admin/competitions").json()) == 2
        identity["id"] = 2
        assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 200
        assert client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]["points"] == 9.75
    else:
        assert len(client.get("/api/v1/admin/competition-incidents").json()) == 4
        assert all(not c.published for c in session.query(Competition))
        identity["id"] = 2
        assert client.get("/api/v1/competitions").json() == []
        assert client.get(f"/api/v1/competition-sessions/{part}/items/gameplay:0").status_code == 404


@pytest.mark.parametrize("resource", ["competition-incidents", "competitions"])
def test_delete_all_requires_staff(published, resource):
    client, session, identity, comp_id, part = published
    assert client.delete(f"/api/v1/admin/{resource}").status_code == 403
    identity["id"] = 1
    assert client.get(f"/api/v1/admin/{resource}").json()


def test_delete_all_incidents_rolls_back_both_changes_on_database_failure(published):
    client, session, identity, comp_id, part = published
    identity["id"] = 1
    engine = session.get_bind()

    def fail_incident_update(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith("UPDATE competition_incidents SET"):
            raise RuntimeError("Simulated database failure")

    event.listen(engine, "before_cursor_execute", fail_incident_update)
    try:
        with pytest.raises(RuntimeError, match="Simulated database failure"):
            client.delete("/api/v1/admin/competition-incidents")
    finally:
        event.remove(engine, "before_cursor_execute", fail_incident_update)
    session.expire_all()
    assert len(client.get("/api/v1/admin/competition-incidents").json()) == 3
    assert len(client.get("/api/v1/admin/competition-incident-versions").json()) == 3
    assert all(not row.is_deleted for row in session.query(CompetitionIncident))
    assert all(row.is_approved for row in session.query(CompetitionIncidentVersion))


@pytest.mark.parametrize("method,path", [
    ("post", "/competition-incidents/1/unapprove"),
    ("delete", "/competition-incidents/1"),
    ("post", "/competitions/1/unpublish"),
    ("delete", "/competitions/1"),
])
def test_management_actions_require_staff_and_check_missing_items(environment, method, path):
    client, session, identity, engine = environment
    assert getattr(client, method)("/api/v1/admin" + path).status_code == 404
    identity["id"] = 2
    assert getattr(client, method)("/api/v1/admin" + path).status_code == 403


def test_management_column_upgrade_preserves_existing_records(published):
    client, session, identity, comp_id, part = published
    from run_competition_migration import migrate
    engine = session.get_bind()
    content_hash = session.get(Competition, comp_id).content_hash
    session.rollback()
    with engine.begin() as conn:
        for table, column in (("competitions", "is_deleted"), ("competition_incidents", "is_deleted"), ("competition_incident_versions", "is_approved")):
            conn.execute(text(f"ALTER TABLE {table} DROP COLUMN {column}"))
    migrate(engine)
    migrate(engine)
    session.expire_all()
    assert session.get(Competition, comp_id).content_hash == content_hash
    assert session.get(Competition, comp_id).is_deleted == 0
    assert session.get(CompetitionParticipation, part)
    assert all(v.is_approved == 1 for v in session.query(CompetitionIncidentVersion))
    assert all(i.is_deleted == 0 for i in session.query(CompetitionIncident))
