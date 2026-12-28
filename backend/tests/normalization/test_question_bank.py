from itertools import combinations

import pytest

from app.services.normalization.submissions import overall_score
from tests.normalization.normalization_edge_cases import EDGE_CASE_QUESTIONS
from tests.normalization.test_integration import BASE, create, payload, send, table


def cards(*specifications):
    return [table(name, attributes.split(), key.split()) for name, attributes, key in specifications]


def answer_for(question, attributes, fds, groups):
    root = table("root", attributes, "")
    leaves = {"root": root}
    steps = []
    for parent, children in groups:
        steps.append({"step_id": parent, "parent_node_id": parent, "children": children})
        del leaves[parent]
        leaves.update((child["node_id"], child) for child in children)
    if not steps:
        root["primary_key"] = fds[0]["lhs"]
    return payload(
        question, target_normal_form=question["target_normal_form"], functional_dependencies=fds,
        canvas_positions=[],
        relations=[{k: v for k, v in node.items() if k != "node_id"} for node in leaves.values()],
        process={"workflow": "recursive_decomposition", "root": root, "steps": steps, "keep_original": not steps},
    )


@pytest.mark.parametrize("seed", EDGE_CASE_QUESTIONS, ids=lambda item: item["id"])
def test_question_bank_preview_publish_submit_and_reopen(api, seed):
    attrs, fds = seed["attributes"], seed["fds"]
    question = create(api, attributes=attrs, approved_fds=fds, title=seed["title"],
                      difficulty=seed["difficulty"], scenario=seed["scenario"], statements=seed["statements"],
                      sample_rows=[], target_normal_form=seed["target_normal_forms"][0])
    slug = seed["id"]
    groups = []
    if slug == "edge-bike":
        groups = [("root", cards(("STATION", "StationID StationName", "StationID"),
                                 ("RENTALS", "RentalID StationID", "RentalID")))]
    elif slug == "edge-coaching-bcnf":
        groups = [("root", cards(("TOPICS", "CoachID TopicID", "CoachID"),
                                 ("ASSIGNMENTS", "LearnerID CoachID", "LearnerID CoachID")))]
    elif slug == "edge-branch":
        groups = [
            ("root", cards(("ROUTE_DEPOT", "RouteID DepotID", "RouteID"),
                           ("ROUTES", "RouteID RegionID DispatchDay", "RouteID DispatchDay"))),
            ("ROUTES", cards(("ROUTE_REGION", "RouteID RegionID", "RouteID"),
                             ("ROUTE_DAY", "RouteID DispatchDay", "RouteID DispatchDay"))),
        ]
    elif slug == "edge-license":
        groups = [("root", cards(("SCENE", "SceneID RightsRegion", "SceneID"),
                                 ("CONTRACT", "ContractID RightsRegion", "ContractID"),
                                 ("RELEASE", "SceneID ContractID ReleaseID", "SceneID ContractID ReleaseID")))]
    elif slug == "edge-clinic":
        groups = [
            ("root", cards(("PATIENT", "PatientID PatientName", "PatientID"),
                           ("VISIT", "AppointmentID PatientID DoctorID DoctorName VisitDate VisitTime RoomNo", "AppointmentID"))),
            ("VISIT", cards(("DOCTOR", "DoctorID DoctorName", "DoctorID"),
                            ("APPOINTMENT", "AppointmentID PatientID DoctorID VisitDate VisitTime RoomNo", "AppointmentID"))),
        ]
    body = answer_for(question, attrs, fds, groups)
    client, headers, _ = api
    url = f"{BASE}/questions/{question['id']}"
    assert "approved_fds" not in client.get(url, headers=headers["student"]).json()
    assert client.get(url + "/authoring", headers=headers["student"]).status_code == 403
    preview = client.post(url + "/preview", headers=headers["staff"], json=body)
    assert preview.status_code == 200, preview.text
    assert preview.json()["result"]["score"]["overall_percent"] == 100
    assert client.get(url + "/submissions", headers=headers["student"]).json() == []

    attempt = send(api, question, body)
    result = attempt["result"]
    assert result["decision"] == "accepted"
    assert result["score"]["overall_percent"] == 100
    assert result["normalization_evaluation"]["dependency_preservation"] == (slug not in {"edge-coaching-bcnf", "edge-branch"})
    assert send(api, question, body)["id"] == attempt["id"]
    assert client.get(url + "/submissions", headers=headers["student"]).json()[0]["id"] == attempt["id"]
    assert client.get(f"{BASE}/submissions/{attempt['id']}", headers=headers["other"]).status_code == 404

    if slug == "edge-license":
        # A two-table split can meet 3NF and be lossless while dropping one rule.
        two_tables = [groups[0][1][0], *cards(
            ("RELEASE", "SceneID ContractID ReleaseID", "SceneID ContractID ReleaseID")
        )]
        rejected = send(api, question, answer_for(question, attrs, fds, [("root", two_tables)]))["result"]
        assert rejected["decision"] == "rejected"
        evaluation = rejected["normalization_evaluation"]
        assert evaluation["lossless_join"] and evaluation["relations_satisfy_target"]
        assert evaluation["unpreserved_dependencies"] == ["ContractID → RightsRegion"]
        assert rejected["score"]["normalization_percent"] == 83
    elif slug == "edge-branch":
        alternate = [
            ("root", cards(("DEPOTS", "DepotID RegionID", "DepotID"),
                           ("ROUTES", "RouteID DepotID DispatchDay", "RouteID DispatchDay"))),
            ("ROUTES", cards(("ROUTE_DEPOT", "RouteID DepotID", "RouteID"),
                             ("ROUTE_DAY", "RouteID DispatchDay", "RouteID DispatchDay"))),
        ]
        result = send(api, question, answer_for(question, attrs, fds, alternate))["result"]
        assert result["score"]["overall_percent"] == 100
        assert result["normalization_evaluation"]["dependency_preservation"]


def test_redundant_dependencies_cannot_pad_a_rejected_score(api):
    attrs = list("ABCDEFGH")
    fds = [{"lhs": ["A"], "rhs": list("BCDEFGH")}]
    question = create(api, attributes=attrs, sample_rows=[], approved_fds=fds)
    extras = [{"lhs": ["A", *other], "rhs": [dependent]}
              for dependent in attrs[1:] for size in (1, 2)
              for other in combinations([a for a in attrs[1:] if a != dependent], size)]
    submitted = [*fds, *extras[:62], {"lhs": ["B"], "rhs": ["A"]}]
    body = answer_for(question, attrs, submitted, [])
    attempt = send(api, question, body)
    compact = answer_for(question, attrs, [*fds, {"lhs": ["B"], "rhs": ["A"]}], [])
    assert send(api, question, compact)["result"]["score"] == attempt["result"]["score"]
    assert attempt["result"]["decision"] == "rejected"
    assert attempt["result"]["score"] == {
        "fd_percent": 93, "normalization_percent": 100, "overall_percent": 96, "scoring_policy": "partial_fd_v1",
    }
    client, headers, _ = api
    review = client.post(f"{BASE}/submissions/{attempt['id']}/review", headers=headers["staff"],
                         json={"decision": "rejected", "reason": "B does not determine A.", "version": 0})
    assert review.status_code == 200, review.text
    assert review.json()["result"]["score"]["overall_percent"] == 96
    assert overall_score(99, 100, "rejected") == 99


def test_structural_errors_and_repeat_requests(api):
    fds = [{"lhs": ["A"], "rhs": ["B"]}]
    question = create(api, attributes=list("ABC"), sample_rows=[], approved_fds=fds)
    children = cards(("AB", "A B", "A"), ("AC", "A C", "A C"))
    body = answer_for(question, list("ABC"), fds, [("root", children)])
    client, headers, _ = api
    route = f"{BASE}/questions/{question['id']}/submissions"
    for changed, status in [
        ({**body, "exercise_version": "999"}, 409),
        ({**body, "target_normal_form": "3NF"}, 422),
        ({**body, "canvas_positions": [{"node_id": "unrelated", "x": 0, "y": 0}]}, 422),
        ({**body, "process": {**body["process"], "keep_original": True}}, 422),
    ]:
        response = client.post(route, headers=headers["student"], json=changed)
        assert response.status_code == status, response.json()

    for children, error in [
        (cards(("COPY", "A B C", "A C"), ("AB", "A B", "A")), "proper subset"),
        (cards(("AB", "A B", "A"), ("A", "A", "A")), "contain every attribute"),
        (cards(("AB", "A B", "A"), ("AB2", "A B", "A")), "different attribute sets"),
    ]:
        invalid = answer_for(question, list("ABC"), fds, [("root", children)])
        result = send(api, question, invalid)["result"]
        assert error in " ".join(result["normalization_evaluation"]["process_evaluation"]["errors"])
        assert result["score"]["normalization_percent"] == 0

    assert send(api, question, body)["result"]["decision"] == "accepted"
    assert client.post(route, headers=headers["student"], json={**body, "assumption": "different payload"}).status_code == 409
