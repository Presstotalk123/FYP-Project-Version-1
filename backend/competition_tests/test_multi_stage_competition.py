"""Sequential story competitions enforce SQL success at every API boundary."""
import copy
import uuid

import pytest

from app.models.competition import Competition, CompetitionDraft, CompetitionEvent, CompetitionIncidentVersion, CompetitionParticipation, CompetitionReward, CompetitionRun, CompetitionSubmission
from app.services import competition as service
from app.services import competition_explanation_grading
from scripts.build_competition_dev_pack import build_pack


@pytest.fixture
def stages(environment):
    client, session, identity, _engine = environment
    pack = build_pack()
    definition = next(c for c in pack["competitions"] if c["key"] == "multi-stage")
    documents = {entry["key"]: entry["document"] for entry in pack["incidents"]}
    versions = []
    for key in definition["incident_keys"]:
        created = client.post("/api/v1/admin/competition-incidents", json={"document": documents[key]})
        assert created.status_code == 200, created.text
        base = f"/api/v1/admin/competition-incidents/{created.json()['id']}"
        assert client.post(base + "/validate").json()["valid"]
        approved = client.post(base + "/approve")
        assert approved.status_code == 200, approved.text
        versions.append(approved.json()["version_id"])
    body = {k: definition[k] for k in ("title", "description", "topic", "config", "opens_at", "closes_at")}
    body["config"] = {**body["config"], "missions": versions}
    created = client.post("/api/v1/admin/competitions", json=body)
    assert created.status_code == 200, created.text
    comp_id = created.json()["id"]
    published = client.post(f"/api/v1/admin/competitions/{comp_id}/publish")
    assert published.status_code == 200, published.text
    identity["id"] = 2
    joined = client.post(f"/api/v1/competitions/{comp_id}/join")
    assert joined.status_code == 200, joined.text
    return client, session, identity, comp_id, joined.json()["participation_id"], body


def stage_url(part_id, index):
    return f"/api/v1/competition-sessions/{part_id}/items/gameplay:{index}"


def detail(client, comp_id):
    return client.get(f"/api/v1/competitions/{comp_id}").json()


def submit(client, part_id, index, *, query=None, verdict="incorrect"):
    base = stage_url(part_id, index)
    version = next(c for c in build_pack()["incidents"] if c["key"] == f"S{index + 1:02}")["document"]
    report = {"verdict": verdict, "component_id": "report", "repair_sql": query or version["components"][0]["reference_query"],
              "explanation": version["fault_cause"]}
    public = client.get(base)
    assert public.status_code == 200, public.text
    saved = client.put(base + "/draft", json={"revision": public.json()["draft"]["revision"], "report": report})
    assert saved.status_code == 200, saved.text
    body = {"revision": saved.json()["revision"], "request_key": uuid.uuid4().hex}
    result = client.post(base + "/submissions", json=body)
    assert result.status_code == 200, result.text
    return result.json(), body


def test_all_locked_stage_endpoints_reject_access_without_side_effects(stages):
    client, session, _identity, comp_id, part_id, body = stages
    comp = detail(client, comp_id)
    assert comp["multi_stage"] and not comp["practice"]
    assert [i["locked"] for i in comp["participation"]["items"]] == [False, True, True]
    assert [i["stage"] for i in comp["participation"]["items"]] == [1, 2, 3]
    assert client.get(stage_url(part_id, 0)).json()["stage"] == {"number": 1, "total": 3, "story": body["description"]}
    before = {model: session.query(model).count() for model in (CompetitionDraft, CompetitionRun, CompetitionSubmission, CompetitionEvent)}
    for index in (1, 2):
        base = stage_url(part_id, index)
        requests = [("get", "", None), ("put", "/draft", {"revision": 0, "report": {"explanation": "Skip ahead"}}),
                    ("post", "/runs", {"query": "SELECT 1"}), ("post", "/checks", {"query": "SELECT 1", "component_id": "report"}),
                    ("post", "/help", None), ("post", "/inspections", {"artifact_type": "table", "artifact_id": "DriveDonations"}),
                    ("post", "/submissions", {"revision": 0, "request_key": uuid.uuid4().hex}), ("post", "/retry", None),
                    ("post", "/submissions/999/explanation-grade/retry", None)]
        for method, suffix, payload in requests:
            response = client.request(method, base + suffix, **({"json": payload} if payload is not None else {}))
            assert response.status_code == 403, (suffix, response.text)
            assert "previous stages" in response.json()["detail"]
    assert {model: session.query(model).count() for model in before} == before
    assert client.post(f"/api/v1/competition-sessions/{part_id}/phases/gameplay/submit").status_code == 400
    assert client.post(f"/api/v1/competition-sessions/{part_id}/survey", json={"usability": 5, "engagement": 5}).status_code == 400


def test_checks_visible_only_repairs_and_explanation_marks_cannot_unlock(stages):
    client, session, identity, comp_id, part_id, _body = stages
    base = stage_url(part_id, 0)
    correct = build_pack()["incidents"][-3]["document"]["components"][0]["reference_query"]
    checked = client.post(base + "/checks", json={"query": correct, "component_id": "report"})
    assert checked.json()["restored"]
    assert client.get(stage_url(part_id, 1)).status_code == 403
    visible_only = "SELECT donation_id, donor, items FROM DriveDonations WHERE status='CONFIRMED' AND donation_id<10 ORDER BY donation_id"
    result, _request = submit(client, part_id, 0, query=visible_only)
    assert not result["feedback"]["restored"] and result["feedback"]["passed_checks"] < result["feedback"]["total_checks"]
    assert result["explanation_grade"]["total_score"] == 9
    identity["id"] = 1
    assert client.post(f"/api/v1/admin/competition-submissions/{result['id']}/reviews",
                       json={"diagnosis_score": 5, "explanation_score": 5, "rationale": "Full explanation marks do not establish a successful SQL repair."}).status_code == 200
    identity["id"] = 2
    part = detail(client, comp_id)["participation"]
    assert part["items"][0]["can_retry"] and not part["participation_complete"]
    assert part["items"][1]["locked"] and session.query(CompetitionReward).count() == 0
    assert client.get(stage_url(part_id, 1)).status_code == 403


def test_retry_keeps_reports_and_unlocks_one_stage_at_a_time(stages):
    client, session, identity, comp_id, part_id, _body = stages
    failed, old_request = submit(client, part_id, 0, verdict="correct")
    assert not failed["feedback"]["restored"]
    base = stage_url(part_id, 0)
    assert client.put(base + "/draft", json={"revision": old_request["revision"], "report": {"explanation": "Overwrite"}}).status_code == 409
    fresh = client.post(base + "/retry")
    assert fresh.status_code == 200, fresh.text
    assert fresh.json()["revision"] == old_request["revision"] + 1
    assert fresh.json()["report"]["verdict"] == "correct" and not fresh.json()["submitted"]
    assert client.post(base + "/retry").json() == fresh.json()
    # Replaying the earlier accepted request never resubmits or closes the draft.
    assert client.post(base + "/submissions", json=old_request).json()["id"] == failed["id"]
    assert not client.get(base).json()["draft"]["submitted"]
    assert client.put(base + "/draft", json={"revision": old_request["revision"], "report": {"explanation": "Stale tab"}}).status_code == 409
    saved = client.put(base + "/draft", json={"revision": fresh.json()["revision"], "report": {"explanation": "New draft text preserved on retry"}}).json()
    assert client.post(base + "/retry").json()["report"]["explanation"] == saved["report"]["explanation"]
    for index in range(3):
        result, request = submit(client, part_id, index)
        assert result["feedback"]["restored"]
        assert client.post(stage_url(part_id, index) + "/submissions", json=request).json()["id"] == result["id"]
        assert client.post(stage_url(part_id, index) + "/retry").status_code == 409
        progress = detail(client, comp_id)["participation"]
        assert [i["locked"] for i in progress["items"]] == ([False, False, True] if index == 0 else [False, False, False])
        assert progress["participation_complete"] == (index == 2)
        if index == 0:
            assert client.get(stage_url(part_id, 2)).status_code == 403
    assert progress["points"] == 48.75 and progress["phase"] == "complete"
    session.expire_all()
    assert session.get(CompetitionParticipation, part_id).phase == "complete"
    assert session.query(CompetitionSubmission).count() == 4 and session.query(CompetitionReward).count() == 3
    assert session.query(CompetitionSubmission).filter_by(id=failed["id"]).one().payload["verdict"] == "correct"
    identity["id"] = 3
    assert client.get(stage_url(part_id, 0)).status_code == 404
    joined = client.post(f"/api/v1/competitions/{comp_id}/join").json()["participation_id"]
    assert [i["locked"] for i in detail(client, comp_id)["participation"]["items"]] == [False, True, True]
    draft_count = session.query(CompetitionDraft).count()
    assert client.post(stage_url(joined, 0) + "/retry").status_code == 409
    assert session.query(CompetitionDraft).count() == draft_count


def test_judge_outage_blocks_progress_until_original_report_is_recovered(stages, monkeypatch):
    client, _session, identity, comp_id, part_id, _body = stages
    original = service.judge
    def outage(*_args):
        raise OSError("Synthetic judging outage")
    monkeypatch.setattr(service, "judge", outage)
    result, request = submit(client, part_id, 0)
    assert result["status"] == "judge_error"
    progress = detail(client, comp_id)["participation"]
    assert not progress["items"][0]["can_retry"] and progress["items"][1]["locked"]
    assert client.post(stage_url(part_id, 0) + "/retry").status_code == 409
    monkeypatch.setattr(service, "judge", original)
    identity["id"] = 1
    assert client.put(f"/api/v1/admin/competitions/{comp_id}/window", json={"closes_at": "2020-01-01T00:00:00Z"}).status_code == 200
    recovered = client.post(f"/api/v1/admin/competition-submissions/{result['id']}/retry")
    assert recovered.status_code == 200 and recovered.json()["feedback"]["restored"]
    identity["id"] = 2
    assert client.post(stage_url(part_id, 0) + "/submissions", json=request).json()["id"] == result["id"]
    assert not detail(client, comp_id)["participation"]["items"][1]["locked"]
    assert client.get(stage_url(part_id, 1)).status_code == 200
    assert client.post(stage_url(part_id, 1) + "/runs", json={"query": "SELECT 1"}).status_code == 403


def test_explanation_outage_does_not_block_successful_sql(stages, monkeypatch):
    client, _session, _identity, comp_id, part_id, _body = stages
    def outage(*_args):
        raise OSError("Synthetic explanation provider outage")
    monkeypatch.setattr(competition_explanation_grading, "_request_grade", outage)
    result, _request = submit(client, part_id, 0)
    assert result["feedback"]["restored"] and result["explanation_grade"]["status"] == "error"
    assert result["answer_score"]["sql_points"] == 7.5
    assert not detail(client, comp_id)["participation"]["items"][1]["locked"]


def test_stage_order_is_editable_until_the_first_join_and_preserves_shared_schemas(stages):
    client, session, identity, comp_id, _part_id, original = stages
    identity["id"] = 1
    draft = copy.deepcopy(original)
    draft["title"] = "Reordered story"
    draft["config"]["missions"].reverse()
    created = client.post("/api/v1/admin/competitions", json=draft).json()
    new_id = created["id"]
    versions = [session.get(CompetitionIncidentVersion, vid) for vid in draft["config"]["missions"]]
    assert len({v.document["schema_sql"] for v in versions}) == 1
    published = client.post(f"/api/v1/admin/competitions/{new_id}/publish")
    assert published.status_code == 200 and published.json()["content_editable"]
    original_hash = published.json()["content_hash"]
    assert client.get(f"/api/v1/admin/competitions/{new_id}").json()["config"]["missions"] == draft["config"]["missions"]
    draft["config"]["missions"].reverse()
    saved = client.put(f"/api/v1/admin/competitions/{new_id}", json=draft)
    assert saved.status_code == 200, saved.text
    assert saved.json()["published"] and saved.json()["content_editable"]
    assert saved.json()["content_hash"] != original_hash
    assert saved.json()["config"]["missions"] == draft["config"]["missions"]
    assert client.post(f"/api/v1/admin/competitions/{new_id}/unpublish").status_code == 200
    draft["description"] += " Ready to run."
    assert client.put(f"/api/v1/admin/competitions/{new_id}", json=draft).status_code == 200
    assert client.post(f"/api/v1/admin/competitions/{new_id}/publish").status_code == 200
    identity["id"] = 2
    joined = client.post(f"/api/v1/competitions/{new_id}/join").json()["participation_id"]
    assert client.get(stage_url(joined, 0)).json()["title"].startswith("S01")
    identity["id"] = 1
    assert not client.get(f"/api/v1/admin/competitions/{new_id}").json()["content_editable"]
    assert client.put(f"/api/v1/admin/competitions/{new_id}", json=draft).status_code == 409
    assert client.post(f"/api/v1/admin/competitions/{new_id}/unpublish").status_code == 200
    assert client.put(f"/api/v1/admin/competitions/{new_id}", json=draft).status_code == 409
    independent = copy.deepcopy(original)
    independent["config"]["multi_stage"] = False
    created = client.post("/api/v1/admin/competitions", json=independent).json()
    rejected = client.post(f"/api/v1/admin/competitions/{created['id']}/publish")
    assert rejected.status_code == 400 and "distinct schemas" in rejected.json()["detail"]
    # Mode changes are rejected even for an unpublished definition.
    independent["config"]["multi_stage"] = True
    assert client.put(f"/api/v1/admin/competitions/{created['id']}", json=independent).status_code == 400


def test_stage_edit_cannot_overwrite_progress_when_join_check_is_stale(stages, monkeypatch):
    client, _session, identity, comp_id, _part_id, original = stages
    identity["id"] = 1
    before = client.get(f"/api/v1/admin/competitions/{comp_id}").json()
    assert not before["content_editable"]
    # Simulate a join between the permission check and the database update.
    monkeypatch.setattr(service, "content_editable", lambda *_args: True)
    changed = copy.deepcopy(original)
    changed["config"]["missions"].reverse()
    response = client.put(f"/api/v1/admin/competitions/{comp_id}", json=changed)
    assert response.status_code == 409 and "editable copy" in response.json()["detail"]
    after = client.get(f"/api/v1/admin/competitions/{comp_id}").json()
    assert after["config"] == before["config"] and after["content_hash"] == before["content_hash"]


def test_stage_authoring_validation_and_student_permissions(stages):
    client, _session, identity, comp_id, _part_id, original = stages
    identity["id"] = 1
    for change in ("single", "practice", "story", "duplicate"):
        body = copy.deepcopy(original)
        if change == "single":
            body["config"]["missions"] = body["config"]["missions"][:1]
        elif change == "practice":
            body["config"].update(practice=True, leaderboard=False, time_tiebreak=False)
        elif change == "story":
            body["description"] = " "
        else:
            body["config"]["missions"][1] = body["config"]["missions"][0]
        assert client.post("/api/v1/admin/competitions", json=body).status_code == 422
    identity["id"] = 2
    assert client.post("/api/v1/admin/competitions", json=original).status_code == 403
    assert client.put(f"/api/v1/admin/competitions/{comp_id}", json=original).status_code == 403


def test_retry_respects_window_and_owner(stages):
    client, _session, identity, comp_id, part_id, _body = stages
    submit(client, part_id, 0, verdict="correct")
    identity["id"] = 3
    assert client.post(stage_url(part_id, 0) + "/retry").status_code == 404
    identity["id"] = 1
    client.put(f"/api/v1/admin/competitions/{comp_id}/window", json={"closes_at": "2020-01-01T00:00:00Z"})
    identity["id"] = 2
    assert client.post(stage_url(part_id, 0) + "/retry").status_code == 403


def test_regular_competitions_do_not_allow_stage_retry(published):
    client, _session, _identity, _comp_id, part_id = published
    assert client.post(stage_url(part_id, 0) + "/retry").status_code == 403
