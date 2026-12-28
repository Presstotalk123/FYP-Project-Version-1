"""Construct a staff-only example using the existing normalization rules."""
from uuid import uuid4

from app.core.normalization.engine import FD, candidate_keys, minimal_cover, projected_dependencies, relation_evaluation
from app.core.normalization.schemas import RelationInput
from app.services.normalization import questions, submissions
from app.schemas.normalization import SubmissionInput


def build(question):
    attrs = set(question.attributes)
    fds = [FD(frozenset(fd["lhs"]), frozenset(fd["rhs"])) for fd in question.approved_fds]

    def card(attributes, index):
        return {"node_id": "root" if index == 0 else f"model-{index}",
                "name": question.relation_name if index == 0 else f"R{index}",
                "attributes": [a for a in question.attributes if a in attributes],
                "primary_key": sorted(candidate_keys(set(attributes), fds)[0])}

    root = card(attrs, 0)
    leaves = [root]
    steps = []
    already_normalized = relation_evaluation(RelationInput(**root), fds, question.target_normal_form).satisfies_target
    if already_normalized:
        return {"payload": submission(question, root, steps, leaves).model_dump(mode="json"),
                "valid": True, "already_normalized": True}
    if question.target_normal_form == "3NF":
        groups = {}
        for fd in minimal_cover(fds):
            groups.setdefault(fd.lhs, set(fd.lhs)).update(fd.rhs)
        schemas = list(groups.values())
        key = set(root["primary_key"])
        if not any(key <= schema for schema in schemas):
            schemas.append(key)
        unique = list(dict.fromkeys(frozenset(schema) for schema in schemas))
        schemas = [schema for schema in unique if not any(schema < other for other in unique)]
        if len(schemas) > 1:
            leaves = [card(schema, i + 1) for i, schema in enumerate(schemas)]
            steps = [{"step_id": "model-step-1", "parent_node_id": "root", "children": leaves}]
    else:
        next_index = 1
        pending = [root]
        while pending and len(steps) < 49:
            parent = pending.pop(0)
            attributes = set(parent["attributes"])
            keys = candidate_keys(attributes, fds)
            violation = next((fd for fd in projected_dependencies(attributes, fds)
                              if not any(key <= fd.lhs for key in keys)), None)
            if violation is None:
                continue
            children = [card(violation.lhs | violation.rhs, next_index),
                        card(attributes - violation.rhs, next_index + 1)]
            next_index += 2
            pending.extend(children)
            leaves = [leaf for leaf in leaves if leaf != parent] + children
            steps.append({"step_id": f"model-step-{len(steps) + 1}",
                          "parent_node_id": parent["node_id"], "children": children})
    payload = submission(question, root, steps, leaves)
    data = questions.snapshot(question)
    data["semantic_judge_enabled"] = False
    result, _ = submissions.evaluate("model-preview", data, payload)
    return {"payload": payload.model_dump(mode="json"), "valid": result["normalization_evaluation"]["meets_requirements"],
            "already_normalized": False}


def submission(question, root, steps, leaves):
    return SubmissionInput(exercise_id=str(question.id), exercise_version=str(question.version),
        target_normal_form=question.target_normal_form, functional_dependencies=question.approved_fds,
        relations=leaves, process={"workflow": "recursive_decomposition", "root": root, "steps": steps},
        request_key=uuid4())
