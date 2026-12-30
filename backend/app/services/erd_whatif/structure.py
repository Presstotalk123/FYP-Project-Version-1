"""The design a What-If run reasons about, read straight from the draw.io XML. Pure.

The grading pipeline turns a submission into a canonical model through an LLM
(nodes.normalize_node), and that model is what the grade is decided on. The
simulation needs something different: the exact structure the student drew, the
same every time it is read, with ids that match the shapes on screen. The
parser and derivation.derive already compute exactly that, without an LLM:

  entities, relationships, attributes   drawio_parser.parse_drawio (ids E1/R1/A1)
  key attributes                        the underlined labels the parser reads
  cardinality and participation         derivation.derive, from the drawn marks

So probes are verified, and ERD↔SQL consistency checked, against this model.
Grading a revised design still goes through the full grader with its rubric.
What this model cannot know (multivalued or derived attributes, which the
parser does not read from shapes) stays "normal", which can only make a probe
or a consistency hint less likely, never invent one.
"""

from app.services.erd_tutor.derivation import derive
from app.services.erd_tutor.drawio_parser import parse_drawio


def from_xml(xml_text: str) -> dict:
    """A canonical-shaped dict. Raises ValueError when the XML has no ERD."""
    observation = parse_drawio(xml_text)
    cards, parts = derive(observation)
    return {
        "source_mode": "xml",
        "target_notation": "Chen",
        "entities": observation.get("entities") or [],
        "relationships": observation.get("relationships") or [],
        "attributes": [
            {**a, "attribute_kind": a.get("attribute_kind_observed") or "normal"}
            for a in observation.get("attributes") or []
        ],
        "cardinalities": cards,
        "participation": parts,
        "specializations": observation.get("specializations") or [],
        "bare_lines": observation.get("bare_lines") or [],
        "uncertain_items": observation.get("uncertain_items") or [],
        "unclassified_labels": observation.get("unclassified_labels") or [],
    }


def summary(canonical: dict) -> dict:
    """The design in names only, for prompts: what the student drew, without
    ids, evidence or confidence."""
    ents = {e["id"]: e.get("raw_name") or e.get("normalized_name") for e in canonical.get("entities") or []}
    rels = {r["id"]: r.get("raw_name") or r.get("normalized_name") for r in canonical.get("relationships") or []}
    owners = {**ents, **rels}
    cards = {(c.get("relationship_id"), c.get("entity_id")): c.get("normalized_cardinality")
             for c in canonical.get("cardinalities") or []}
    return {
        "entities": [
            {"name": name, "weak": next((e.get("entity_kind") == "weak" for e in canonical["entities"]
                                         if e["id"] == eid), False),
             "attributes": [a.get("raw_name") + (" (key)" if a.get("attribute_kind") == "key" else "")
                            for a in canonical.get("attributes") or [] if a.get("owner_id") == eid]}
            for eid, name in ents.items()
        ],
        "relationships": [
            {"name": name,
             "between": [{"entity": ents.get(p, p), "cardinality": cards.get((rid, p)) or "unknown"}
                         for p in r.get("participant_entity_ids") or []],
             "attributes": [a.get("raw_name") for a in canonical.get("attributes") or [] if a.get("owner_id") == rid]}
            for r in canonical.get("relationships") or [] for rid, name in [(r["id"], rels[r["id"]])]
        ],
        "hierarchies": [
            {"supertype": owners.get(s.get("supertype_entity_id")),
             "subtypes": [owners.get(x) for x in s.get("subtype_entity_ids") or []]}
            for s in canonical.get("specializations") or []
        ],
    }


def with_ids(canonical: dict) -> dict:
    """The design with its canonical ids, for the scenario generator, whose
    probes must name the elements they claim break."""
    cards = {(c.get("relationship_id"), c.get("entity_id")): c.get("normalized_cardinality")
             for c in canonical.get("cardinalities") or []}
    parts = {(p.get("relationship_id"), p.get("entity_id")): p.get("participation_type")
             for p in canonical.get("participation") or []}
    return {
        "entities": [{"id": e["id"], "name": e.get("raw_name"), "weak": e.get("entity_kind") == "weak"}
                     for e in canonical.get("entities") or []],
        "relationships": [
            {"id": r["id"], "name": r.get("raw_name"),
             "endpoints": [{"entity_id": p, "cardinality": cards.get((r["id"], p)) or "unknown",
                            "participation": parts.get((r["id"], p)) or "unknown"}
                           for p in r.get("participant_entity_ids") or []]}
            for r in canonical.get("relationships") or []
        ],
        "attributes": [{"id": a["id"], "name": a.get("raw_name"), "owner_id": a.get("owner_id"),
                        "key": a.get("attribute_kind") == "key"}
                       for a in canonical.get("attributes") or []],
        "hierarchies": [{"supertype_id": s.get("supertype_entity_id"), "subtype_ids": s.get("subtype_entity_ids")}
                        for s in canonical.get("specializations") or []],
        "cardinality_reading": "An endpoint's cardinality counts how many times one entity at that "
                               "end takes part in the relationship.",
    }
