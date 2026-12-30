from uuid import uuid4

import pytest


BASE = "/api/v1/normalization"


def test_wide_question_can_be_authored_and_submitted(api):
    attributes = [f"A{i}" for i in range(10)]
    fd = {"lhs": attributes[:-1], "rhs": attributes[-1:]}
    question = create(api, attributes=attributes, approved_fds=[fd], sample_rows=[])
    root = {"name": "R", "attributes": attributes, "primary_key": attributes[:-1]}
    result = send(api, question, payload(question, functional_dependencies=[fd], relations=[root],
        process={"workflow": "recursive_decomposition", "root": {"node_id": "root", **root}, "steps": []}))
    assert result["result"]["score"]["fd_percent"] == 100


@pytest.mark.parametrize("target", ["3NF", "BCNF"])
def test_model_preview_is_staff_only_and_matches_the_grader(api, target):
    client, headers, _ = api
    question = create(api, attributes=["A", "B", "C"], sample_rows=[], target_normal_form=target)
    url = f"{BASE}/questions/{question['id']}"
    assert client.get(f"{url}/model-preview", headers=headers["student"]).status_code == 403
    response = client.get(f"{url}/model-preview", headers=headers["staff"])
    assert response.status_code == 200, response.text
    model = response.json()
    assert model["valid"]
    assert model["payload"]["process"]["steps"]
    evaluated = client.post(f"{url}/preview", headers=headers["staff"], json=model["payload"])
    assert evaluated.json()["result"]["decision"] == "accepted"


@pytest.mark.parametrize("target", ["3NF", "BCNF"])
def test_wide_unnormalized_question_can_be_previewed_and_graded(api, target):
    client, headers, _ = api
    shipment = ["ShipmentID", "CustomerID", "DepotID", "CarrierID", *(f"ShipmentField{i}" for i in range(17))]
    lookups = [("CustomerID", "CustomerName"), ("DepotID", "DepotName"), ("CarrierID", "CarrierName")]
    attributes = shipment + [name for _, name in lookups]
    fds = [{"lhs": ["ShipmentID"], "rhs": shipment[1:]}]
    fds.extend({"lhs": [identifier], "rhs": [name]} for identifier, name in lookups)
    question = create(api, attributes=attributes, approved_fds=fds, sample_rows=[], target_normal_form=target)

    url = f"{BASE}/questions/{question['id']}/model-preview"
    response = client.get(url, headers=headers["staff"])
    assert response.status_code == 200, response.text
    model = response.json()
    assert model["valid"] and not model["already_normalized"]
    assert model["payload"]["process"]["steps"]
    result = send(api, question, model["payload"])["result"]
    assert result["decision"] == "accepted"
    assert result["score"]["overall_percent"] == 100
    assert result["normalization_evaluation"]["dependency_preservation"]


def question_input(**overrides):
    return {
        "title": "Scoring policy question",
        "difficulty": "easy",
        "scenario": "Each A identifies one B.",
        "relation_name": "R",
        "attributes": ["A", "B"],
        "statements": [{"id": "S1", "text": "Each A identifies one B."}],
        "sample_rows": [{"A": "1", "B": "x"}, {"A": "2", "B": "y"}],
        "target_normal_form": "BCNF",
        "approved_fds": [{"lhs": ["A"], "rhs": ["B"]}],
        **overrides,
    }


def create(api, **overrides):
    client, headers, _ = api
    response = client.post(f"{BASE}/questions", headers=headers["staff"], json=question_input(**overrides))
    assert response.status_code == 201, response.text
    question = response.json()
    response = client.post(f"{BASE}/questions/{question['id']}/publish", headers=headers["staff"])
    assert response.status_code == 200, response.text
    return question


def payload(question, **overrides):
    relation = {"name": "R", "attributes": ["A", "B"], "primary_key": ["A"]}
    return {
        "exercise_id": str(question["id"]),
        "exercise_version": str(question["version"]),
        "target_normal_form": "BCNF",
        "functional_dependencies": [{"lhs": ["A"], "rhs": ["B"]}],
        "assumption": "",
        "relations": [relation],
        "process": {
            "workflow": "recursive_decomposition",
            "root": {"node_id": "root", **relation},
            "steps": [],
        },
        "canvas_positions": [{"node_id": "root", "x": 20, "y": 40}],
        "request_key": str(uuid4()),
        **overrides,
    }


def send(api, question, body=None):
    client, headers, _ = api
    response = client.post(
        f"{BASE}/questions/{question['id']}/submissions",
        headers=headers["student"],
        json=body or payload(question),
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_equivalent_fd_score_is_full_but_untouched_normalization_is_zero(api):
    client, headers, _ = api
    question = create(api)
    attempt = send(api, question)

    assert attempt["result"]["decision"] == "rejected"
    assert attempt["result"]["score"] == {
        "fd_percent": 100,
        "normalization_percent": 0,
        "overall_percent": 50,
        "scoring_policy": "partial_fd_v1",
    }
    assert client.get(f"{BASE}/submissions/{attempt['id']}", headers=headers["student"]).json()["result"]["score"]["overall_percent"] == 50


def test_normalization_credit_requires_valid_workflow(api):
    question = create(api)
    untouched = send(api, question, payload(question))
    assert untouched["result"]["score"]["normalization_percent"] == 0
    assert untouched["result"]["normalization_evaluation"]["normalization_status"] == "not_started"

    invalid_step = {
        "step_id": "invalid",
        "parent_node_id": "root",
        "selected_fd": {"lhs": ["A"], "rhs": ["B"]},
        "children": [
            {"node_id": "left", "name": "AB", "attributes": ["A", "B"], "primary_key": ["A"]},
            {"node_id": "right", "name": "A", "attributes": ["A"], "primary_key": ["A"]},
        ],
    }
    invalid = send(api, question, payload(question, process={
        "workflow": "recursive_decomposition",
        "root": {"node_id": "root", "name": "R", "attributes": ["A", "B"], "primary_key": ["A"]},
        "steps": [invalid_step],
    }))
    assert invalid["result"]["score"]["normalization_percent"] == 0
    assert invalid["result"]["normalization_evaluation"]["normalization_status"] == "invalid"



def test_partial_fd_score_uses_coverage_and_soundness(api):
    question = create(api, approved_fds=[
        {"lhs": ["A"], "rhs": ["B"]},
        {"lhs": ["B"], "rhs": ["A"]},
    ])
    attempt = send(api, question)
    assert attempt["result"]["fd_evaluation"]["formal_evidence"]["reference_coverage"] == 0.5
    assert attempt["result"]["fd_evaluation"]["formal_evidence"]["submission_soundness"] == 1.0
    assert attempt["result"]["score"]["fd_percent"] == 67


def test_staff_rejection_preserves_deterministic_partial_fd_grade(api):
    client, headers, _ = api
    question = create(api, approved_fds=[
        {"lhs": ["A"], "rhs": ["B"]},
        {"lhs": ["B"], "rhs": ["A"]},
    ])
    attempt = send(api, question)
    assert attempt["result"]["score"]["fd_percent"] == 67
    assert client.post(
        f"{BASE}/submissions/{attempt['id']}/review-request",
        headers=headers["student"],
        json={"reason": "Please review the FD interpretation."},
    ).status_code == 200

    response = client.post(
        f"{BASE}/submissions/{attempt['id']}/review",
        headers=headers["staff"],
        json={"decision": "rejected", "reason": "The approved interpretation remains authoritative.", "version": 0},
    )
    assert response.status_code == 200, response.text
    reviewed = response.json()
    assert reviewed["result"]["decision"] == "rejected"
    assert reviewed["result"]["score"]["fd_percent"] == 67


def table(name, attributes, key):
    return {"node_id": name, "name": name, "attributes": list(attributes), "primary_key": list(key)}


def tree_submission(question, attributes, fds, steps, leaves, target, *, keep_original=False):
    return payload(
        question, target_normal_form=target, functional_dependencies=fds,
        relations=[{k: v for k, v in leaf.items() if k != "node_id"} for leaf in leaves],
        process={
            "workflow": "recursive_decomposition", "root": table("root", attributes, ""),
            "steps": steps, "keep_original": keep_original,
        },
    )


def test_multi_table_step_is_lossless_and_preserving_for_3nf(api):
    fds = [{"lhs": ["A"], "rhs": ["B"]}, {"lhs": ["C"], "rhs": ["B"]}]
    question = create(api, attributes=list("ABCD"), sample_rows=[], approved_fds=fds, target_normal_form="3NF")
    ab = table("AB", "AB", "A")
    bc = table("BC", "BC", "C")
    acd = table("ACD", "ACD", "ACD")
    for tail, expected in [(acd, True), (table("CD", "CD", "CD"), False)]:
        leaves = [ab, bc, tail]
        steps = [{"step_id": "one", "parent_node_id": "root", "children": leaves}]
        body = tree_submission(question, "ABCD", fds, steps, leaves, "3NF")
        result = send(api, question, body)["result"]
        evaluation = result["normalization_evaluation"]
        assert evaluation["process_evaluation"]["valid"] is expected
        assert evaluation["lossless_join"] is expected
        assert evaluation["dependency_preservation"]
        assert result["score"]["overall_percent"] == (100 if expected else 50)
    # Final-key selections must come from the same cards that the tree shows.
    leaves = [ab, bc, acd]
    body = tree_submission(question, "ABCD", fds, [{"step_id": "one", "parent_node_id": "root", "children": leaves}], leaves, "3NF")
    body["relations"][0]["primary_key"] = ["B"]
    assert not send(api, question, body)["result"]["normalization_evaluation"]["process_evaluation"]["valid"]


def test_bcnf_steps_use_implied_fds_without_an_extra_student_fd(api):
    fds = [{"lhs": ["A"], "rhs": ["B"]}, {"lhs": ["B"], "rhs": ["C"]}]
    question = create(api, attributes=list("ABCD"), sample_rows=[], approved_fds=fds)
    ab = table("AB", "AB", "A")
    acd = table("ACD", "ACD", "AD")
    ac = table("AC", "AC", "A")
    ad = table("AD", "AD", "AD")
    steps = [
        {"step_id": "one", "parent_node_id": "root", "children": [ab, acd]},
        {"step_id": "two", "parent_node_id": "ACD", "children": [ac, ad]},
    ]
    body = tree_submission(question, "ABCD", fds, steps, [ab, ac, ad], "BCNF")
    result = send(api, question, body)["result"]
    assert result["decision"] == "accepted"
    assert result["score"]["overall_percent"] == 100
    assert result["normalization_evaluation"]["unpreserved_dependencies"] == ["B → C"]


def test_explicitly_keeping_the_original_requires_target_and_valid_key(api):
    question = create(api)
    for key, expected in [("A", 100), ("B", 0)]:
        body = payload(question)
        body["process"]["keep_original"] = True
        body["process"]["root"]["primary_key"] = [key]
        body["relations"][0]["primary_key"] = [key]
        result = send(api, question, body)["result"]
        assert result["score"]["normalization_percent"] == expected

    fds = [{"lhs": ["A"], "rhs": ["B"]}]
    question = create(api, attributes=list("ABC"), sample_rows=[], approved_fds=fds)
    root = table("root", "ABC", "AC")
    body = tree_submission(question, "ABC", fds, [], [root], "BCNF", keep_original=True)
    body["process"]["root"] = root
    result = send(api, question, body)["result"]
    assert result["score"]["normalization_percent"] == 0
    assert not result["normalization_evaluation"]["relations_satisfy_target"]
