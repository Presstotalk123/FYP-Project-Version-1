"""Practice repeats independently from regular, final-submission competitions."""
import copy
import csv
import io
import uuid

import pytest
from sqlalchemy import Column, Integer, MetaData, UniqueConstraint, create_engine, event, inspect, select, text

from app.models.competition import Competition, CompetitionDraft, CompetitionEvent, CompetitionIncident, CompetitionIncidentVersion, CompetitionParticipation, CompetitionPracticeAttempt, CompetitionSubmission
from app.models.user import User
from app.services.competition_practice import practice_documents


def practice(environment):
    client, session, identity, _engine = environment
    identity["id"] = 2
    response = client.get("/api/v1/competitions/practice")
    assert response.status_code == 200, response.text
    comp_id = response.json()["id"]
    joined = client.post(f"/api/v1/competitions/{comp_id}/join")
    assert joined.status_code == 200, joined.text
    return client, session, identity, comp_id, joined.json()["participation_id"]


def submit(client, part_id, key, index=0):
    base = f"/api/v1/competition-sessions/{part_id}/items/{key}"
    item = client.get(base).json()
    doc = practice_documents()[index]
    saved = client.put(base + "/draft", json={"revision": item["draft"]["revision"], "report": {
        "verdict": "incorrect", "component_id": "report", "repair_sql": doc["components"][0]["reference_query"],
        "explanation": doc["fault_cause"],
    }})
    assert saved.status_code == 200, saved.text
    body = {"revision": saved.json()["revision"], "request_key": uuid.uuid4().hex}
    result = client.post(base + "/submissions", json=body)
    assert result.status_code == 200, result.text
    assert result.json()["feedback"]["restored"]
    return result.json(), body


def test_default_practice_is_ready_for_all_students_and_bootstraps_once(environment):
    client, session, identity, comp_id, part_id = practice(environment)
    comp = session.get(Competition, comp_id)
    assert comp.published and comp.config["practice"] and not comp.config["class_groups"]
    assert client.get("/api/v1/competitions/practice").json()["id"] == comp_id
    assert len(client.get("/api/v1/competitions").json()) == 1
    detail = client.get(f"/api/v1/competitions/{comp_id}").json()
    assert detail["practice"] and detail["mission_count"] == 3 and detail["open"]
    assert not detail["leaderboard"]["enabled"]
    assert "practice_attempt" not in detail["participation"]
    assert all(item["difficulty"] == "easy" for item in detail["participation"]["items"])
    public = client.get(f"/api/v1/competition-sessions/{part_id}/items/{detail['participation']['items'][0]['key']}").json()
    assert not {"scenarios", "reference_query", "fault_cause", "culprit_component"}.intersection(public)
    assert all("reference_query" not in component for component in public["components"])
    assert client.post(f"/api/v1/competitions/{comp_id}/join").json()["participation_id"] == part_id
    assert session.query(CompetitionPracticeAttempt).count() == 1
    for group in (None, "ANOTHER-CLASS"):
        other = session.get(User, 3)
        other.class_group = group
        session.commit()
        identity["id"] = 3
        assert client.post(f"/api/v1/competitions/{comp_id}/join").status_code == 200


def test_unlimited_attempts_have_fresh_work_and_retain_previous_submissions(environment):
    client, session, identity, comp_id, part_id = practice(environment)
    detail_url = f"/api/v1/competitions/{comp_id}"
    keys = [item["key"] for item in client.get(detail_url).json()["participation"]["items"]]
    for index, key in enumerate(keys):
        submit(client, part_id, key, index)
    assert client.get(detail_url).json()["participation"]["participation_complete"]
    previous_keys = set(keys)
    for _ in range(4):
        request_key = uuid.uuid4().hex
        url = detail_url + "/practice-attempts"
        restarted = client.post(url, json={"request_key": request_key})
        assert restarted.status_code == 200, restarted.text
        data = restarted.json()
        assert "practice_attempt" not in data
        assert data["points"] == 0 and not data["participation_complete"]
        assert all(not item["submitted"] and not item["restored"] for item in data["items"])
        assert client.post(url, json={"request_key": request_key}).json() == data
        new_key = data["items"][0]["key"]
        assert new_key not in previous_keys
        previous_keys.add(new_key)
        fresh = client.get(f"/api/v1/competition-sessions/{part_id}/items/{new_key}").json()
        assert fresh["draft"]["revision"] == 0 and fresh["draft"]["report"] == {} and fresh["runs"] == [] and fresh["checkpoints"] == []
        submit(client, part_id, new_key)
    assert session.query(CompetitionPracticeAttempt).count() == 5
    assert session.query(CompetitionSubmission).count() == 7
    assert session.query(CompetitionDraft).filter_by(submitted=1).count() == 7
    stale = f"/api/v1/competition-sessions/{part_id}/items/{keys[0]}"
    assert client.put(stale + "/draft", json={"revision": 1, "report": {"explanation": "stale tab"}}).status_code == 404
    assert client.post(stale + "/submissions", json={"revision": 1, "request_key": uuid.uuid4().hex}).status_code == 404
    identity["id"] = 1
    assert len(client.get(f"/api/v1/admin/competitions/{comp_id}/submissions").json()) == 7


def test_admin_edits_apply_to_new_attempts_and_leave_active_questions_and_points(environment):
    client, session, identity, comp_id, part_id = practice(environment)
    detail_url = f"/api/v1/competitions/{comp_id}"
    original_key = client.get(detail_url).json()["participation"]["items"][0]["key"]
    submitted, submission_body = submit(client, part_id, original_key)
    identity["id"] = 1
    admin_url = f"/api/v1/admin/competitions/{comp_id}"
    row = client.get(admin_url).json()
    old_hash = row["content_hash"]
    version = next(v for v in client.get("/api/v1/admin/competition-incident-versions").json() if v["id"] == row["config"]["missions"][0])
    incident_url = f"/api/v1/admin/competition-incidents/{version['incident_id']}"
    incident = client.get(incident_url).json()
    incident["document"]["title"] = "An edited practice question"
    assert client.put(incident_url, json={"document": incident["document"], "revision": incident["revision"]}).status_code == 200
    assert client.post(incident_url + "/validate").json()["valid"]
    version_id = client.post(incident_url + "/approve").json()["version_id"]
    body = {k: row[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    body["title"] = "SQL warm-up"
    body["config"]["missions"][0] = version_id
    body["config"]["points"]["easy"] = 20
    saved = client.put(admin_url, json=body)
    assert saved.status_code == 200, saved.text
    assert saved.json()["published"] and saved.json()["content_hash"] != old_hash
    assert client.get("/api/v1/admin/competitions/practice").json()["title"] == "SQL warm-up"
    identity["id"] = 2
    current = client.get(detail_url).json()["participation"]
    assert current["items"][0]["title"] == "The wrong pass list"
    assert current["items"][0]["points"] == 10 and current["points"] == 9.75
    restarted = client.post(detail_url + "/practice-attempts", json={"request_key": uuid.uuid4().hex}).json()
    assert restarted["items"][0]["title"] == "An edited practice question"
    assert restarted["items"][0]["points"] == 20 and restarted["points"] == 0
    retained = client.post(f"/api/v1/competition-sessions/{part_id}/items/{original_key}/submissions", json=submission_body)
    assert retained.status_code == 200 and retained.json()["id"] == submitted["id"]
    assert retained.json()["answer_score"]["max_score"] == 10
    # Student calls cannot modify competition settings or question content.
    assert client.put(admin_url, json=body).status_code == 403
    assert client.put(incident_url, json={"document": incident["document"], "revision": 2}).status_code == 403
    identity["id"] = 1
    rows = list(csv.DictReader(io.StringIO(client.get(admin_url + "/exports/submissions").text)))
    assert len(rows) == 1 and float(rows[0]["answer_points"]) == 9.75


def test_practice_constraints_and_access_control(environment):
    client, session, identity, comp_id, part_id = practice(environment)
    identity["id"] = 3
    key = client.get(f"/api/v1/competitions/{comp_id}").json()["participation"]
    assert key is None
    assert client.get(f"/api/v1/competition-sessions/{part_id}/items/practice:1:0").status_code == 404
    identity["id"] = 1
    admin_url = f"/api/v1/admin/competitions/{comp_id}"
    row = client.get(admin_url).json()
    body = {k: row[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    for change in ({"missions": row["config"]["missions"][:2]}, {"class_groups": ["G1"]}, {"leaderboard": True}, {"time_tiebreak": True}):
        invalid = copy.deepcopy(body)
        invalid["config"].update(change)
        assert client.put(admin_url, json=invalid).status_code == 422
    invalid = copy.deepcopy(body)
    invalid["opens_at"] = "2030-01-01T00:00:00Z"
    assert client.put(admin_url, json=invalid).status_code == 422
    assert client.put(admin_url + "/window", json={"opens_at": "2030-01-01T00:00:00Z"}).status_code == 400
    assert client.post(f"/api/v1/competitions/{comp_id}/practice-attempts", json={"request_key": uuid.uuid4().hex}).status_code == 403
    client.post(admin_url + "/unpublish")
    identity["id"] = 2
    assert client.post(f"/api/v1/competitions/{comp_id}/practice-attempts", json={"request_key": uuid.uuid4().hex}).status_code == 404


def test_regular_competitions_cannot_be_restarted(published):
    client, _session, _identity, comp_id, _part = published
    response = client.post(f"/api/v1/competitions/{comp_id}/practice-attempts", json={"request_key": uuid.uuid4().hex})
    assert response.status_code == 403


def test_practice_rejects_non_easy_questions(environment):
    client, session, identity, comp_id, _part_id = practice(environment)
    identity["id"] = 1
    doc = practice_documents()[0]
    doc["difficulty"] = "medium"
    incident = client.post("/api/v1/admin/competition-incidents", json={"document": doc}).json()
    incident_url = f"/api/v1/admin/competition-incidents/{incident['id']}"
    assert client.post(incident_url + "/validate").json()["valid"]
    version = client.post(incident_url + "/approve").json()["version_id"]
    url = f"/api/v1/admin/competitions/{comp_id}"
    row = client.get(url).json()
    body = {k: row[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    body["config"]["missions"][0] = version
    assert client.put(url, json=body).status_code == 400


def test_practice_bootstrap_does_not_restore_deleted_or_unpublished_content(environment):
    client, session, identity, comp_id, _part_id = practice(environment)
    identity["id"] = 1
    url = f"/api/v1/admin/competitions/{comp_id}"
    client.post(url + "/unpublish")
    identity["id"] = 2
    assert client.get("/api/v1/competitions/practice").json() is None
    identity["id"] = 1
    client.delete(url)
    assert client.get("/api/v1/admin/competitions/practice").json()["id"] == comp_id
    assert client.get("/api/v1/admin/competitions").json() == []
    assert session.query(Competition).count() == 1
    assert session.query(CompetitionIncident).count() == 3
    assert session.query(CompetitionIncidentVersion).count() == 3


def test_practice_migration_upgrades_existing_metadata_without_reset(tmp_path):
    from run_competition_migration import migrate
    engine = create_engine("sqlite:///" + str(tmp_path / "legacy.db"))
    try:
        User.__table__.create(engine)
        with engine.begin() as conn:
            conn.execute(text("""CREATE TABLE competitions (
                id INTEGER PRIMARY KEY, title VARCHAR(255), description TEXT, topic VARCHAR(100),
                config JSON, published INTEGER, is_deleted INTEGER DEFAULT 0, content_hash VARCHAR(64),
                opens_at DATETIME, closes_at DATETIME, feedback_released INTEGER,
                created_by INTEGER REFERENCES users(id), created_at DATETIME
            )"""))
            conn.execute(text("INSERT INTO competitions (id, title, config, published, content_hash) VALUES (1, 'Retained competition', :config, 1, 'original-hash')"), {"config": '{"missions": []}'})
        migrate(engine)
        migrate(engine)
        assert "origin_key" in {column["name"] for column in inspect(engine).get_columns("competitions")}
        assert "competition_practice_attempts" in inspect(engine).get_table_names()
        with engine.connect() as conn:
            assert conn.execute(text("SELECT title, content_hash, origin_key FROM competitions WHERE id = 1")).one() == ("Retained competition", "original-hash", None)
    finally:
        engine.dispose()


def test_admin_can_create_and_publish_practice_after_deleting_the_starter(environment):
    client, session, identity, comp_id, _part_id = practice(environment)
    identity["id"] = 1
    old = client.get(f"/api/v1/admin/competitions/{comp_id}").json()
    client.delete(f"/api/v1/admin/competitions/{comp_id}")
    body = {key: old[key] for key in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    body["title"] = "A new practice competition"
    response = client.post("/api/v1/admin/competitions", json=body)
    assert response.status_code == 200, response.text
    replacement = response.json()
    assert replacement["id"] != comp_id and not replacement["published"]
    identity["id"] = 2
    assert client.get("/api/v1/competitions/practice").json() is None
    assert client.post("/api/v1/admin/competitions", json=body).status_code == 403
    identity["id"] = 1
    published = client.post(f"/api/v1/admin/competitions/{replacement['id']}/publish")
    assert published.status_code == 200, published.text
    assert client.get("/api/v1/admin/competitions/practice").json()["id"] == replacement["id"]
    identity["id"] = 2
    assert client.get("/api/v1/competitions/practice").json()["id"] == replacement["id"]
    assert [row["id"] for row in client.get("/api/v1/competitions").json()] == [replacement["id"]]
    assert client.get(f"/api/v1/competitions/{comp_id}").status_code == 404
    joined = client.post(f"/api/v1/competitions/{replacement['id']}/join")
    assert joined.status_code == 200
    summary = client.get(f"/api/v1/competitions/{replacement['id']}").json()["participation"]
    assert len(summary["items"]) == 3 and "practice_attempt" not in summary
    assert session.query(Competition).count() == 2


def test_custom_practice_is_used_without_seeding_another_starter(environment):
    client, session, identity, _engine = environment
    missions = []
    for doc in practice_documents():
        incident = client.post("/api/v1/admin/competition-incidents", json={"document": doc}).json()
        url = f"/api/v1/admin/competition-incidents/{incident['id']}"
        assert client.post(url + "/validate").json()["valid"]
        missions.append(client.post(url + "/approve").json()["version_id"])
    body = {"title": "Instructor practice", "description": "Three easy questions.", "topic": "sql-basics",
            "config": {"practice": True, "missions": missions, "leaderboard": False, "time_tiebreak": False}}
    comp = client.post("/api/v1/admin/competitions", json=body).json()
    assert client.post(f"/api/v1/admin/competitions/{comp['id']}/publish").status_code == 200
    identity["id"] = 2
    assert client.get("/api/v1/competitions/practice").json()["id"] == comp["id"]
    assert session.query(Competition).count() == 1 and session.query(CompetitionIncident).count() == 3
    identity["id"] = 1
    client.delete(f"/api/v1/admin/competitions/{comp['id']}")
    identity["id"] = 2
    assert client.get("/api/v1/competitions/practice").json() is None
    assert session.query(Competition).count() == 1


@pytest.mark.parametrize("interrupt_upgrade", [False, True])
def test_counter_upgrade_preserves_sessions_and_allows_further_restarts(published, interrupt_upgrade):
    from run_competition_migration import migrate
    client, session, identity, comp_id, part_id = published
    comp = session.get(Competition, comp_id)
    config, content_hash = comp.config, comp.content_hash
    engine = session.get_bind()
    session.rollback()
    metadata = MetaData()
    CompetitionParticipation.__table__.to_metadata(metadata)
    legacy = CompetitionPracticeAttempt.__table__.to_metadata(metadata)
    legacy.append_column(Column("number", Integer, nullable=False))
    legacy.append_constraint(UniqueConstraint("participation_id", "number"))
    with engine.begin() as conn:
        CompetitionPracticeAttempt.__table__.drop(conn)
        legacy.create(conn)
        retained_id = conn.execute(legacy.insert().values(participation_id=part_id, number=7,
            request_key="retained-practice", config=config, content_hash=content_hash).returning(legacy.c.id)).scalar_one()
        conn.execute(CompetitionEvent.__table__.insert().values(participation_id=part_id,
            event_type="practice_attempt_started", payload={"attempt_id": retained_id, "number": 7, "competition_hash": content_hash}))
    if interrupt_upgrade:
        def interrupt(conn, cursor, statement, parameters, context, executemany):
            during_swap = statement.startswith("ALTER TABLE competition_practice_attempts_counter_upgrade RENAME")
            after_pg_alter = engine.dialect.name == "postgresql" and statement.startswith("UPDATE competition_events")
            if during_swap or after_pg_alter:
                raise RuntimeError("Interrupted counter upgrade")
        event.listen(engine, "before_cursor_execute", interrupt)
        try:
            with pytest.raises(RuntimeError, match="Interrupted counter upgrade"):
                migrate(engine)
        finally:
            event.remove(engine, "before_cursor_execute", interrupt)
        assert "number" in {c["name"] for c in inspect(engine).get_columns("competition_practice_attempts")}
        with engine.connect() as conn:
            assert conn.execute(select(legacy.c.number).where(legacy.c.id == retained_id)).scalar_one() == 7
    migrate(engine)
    migrate(engine)
    assert "number" not in {c["name"] for c in inspect(engine).get_columns("competition_practice_attempts")}
    with engine.begin() as conn:
        table = CompetitionPracticeAttempt.__table__
        retained = conn.execute(select(table).where(table.c.id == retained_id)).mappings().one()
        assert retained["participation_id"] == part_id and retained["config"] == config and retained["content_hash"] == content_hash
        assert retained["request_key"] == "retained-practice"
        events = CompetitionEvent.__table__
        payload = conn.execute(select(events.c.payload).where(events.c.event_type == "practice_attempt_started")).scalar_one()
        assert payload == {"attempt_id": retained_id, "competition_hash": content_hash}
        next_id = conn.execute(table.insert().values(participation_id=part_id, request_key="another-practice",
            config=config, content_hash=content_hash).returning(table.c.id)).scalar_one()
        assert next_id > retained_id
