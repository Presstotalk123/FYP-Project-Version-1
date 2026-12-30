"""What the UI's ErdMap draws: the student's own diagram, addressable by canonical id. Pure.

The draw.io canvas cannot be clicked, highlighted or animated from outside its
iframe, so the What-If views draw the diagram themselves. They draw it where
the student put it (drawio_parser.layout gives the geometry) and as the grader
understood it (the canonical model gives what each shape means: a key, a weak
entity, the cardinality on each line). Every node carries the canonical id,
which is what probes, pins, consistency links and replay events refer to.

An element the canonical model has but the canvas does not (one the student
only described in words) is still returned, with no position; the UI places
it in a margin rather than pretending it was drawn.
"""

from typing import Optional

from app.services.erd_tutor.drawio_parser import layout
from app.services.erd_whatif.simulate import Model

_KIND = {"entity": "entity", "relationship": "relationship",
         "attribute": "attribute", "specialization": "isa"}


def build(xml_text: str, canonical: Optional[dict]) -> dict:
    """{nodes, edges, bounds}. Raises ValueError when the XML is unusable."""
    drawn = layout(xml_text)
    m = Model(canonical)
    attrs = {a["id"]: a for a in m.attributes}

    nodes, seen = [], set()
    for n in drawn["nodes"]:
        kind = _KIND[n["kind"]]
        node = {"id": n["id"], "kind": kind, "label": n["label"],
                "x": n["x"], "y": n["y"], "w": n["w"], "h": n["h"]}
        if kind == "entity":
            ent = m.entities.get(n["id"]) or {}
            node["weak"] = ent.get("entity_kind") == "weak" or n["double"]
        elif kind == "relationship":
            rel = m.relationships.get(n["id"]) or {}
            node["identifying"] = rel.get("relationship_kind") == "identifying" or n["double"]
        elif kind == "attribute":
            attr = attrs.get(n["id"]) or {}
            node["attribute_kind"] = attr.get("attribute_kind") or ("key" if n["underlined"] else "normal")
            node["owner_id"] = attr.get("owner_id")
        nodes.append(node)
        seen.add(n["id"])

    # Described but not drawn.
    for eid, ent in m.entities.items():
        if eid not in seen:
            nodes.append({"id": eid, "kind": "entity", "label": m.label(ent), "x": None, "y": None,
                          "w": None, "h": None, "weak": ent.get("entity_kind") == "weak", "drawn": False})
    for rid, rel in m.relationships.items():
        if rid not in seen:
            nodes.append({"id": rid, "kind": "relationship", "label": m.label(rel), "x": None, "y": None,
                          "w": None, "h": None, "identifying": rel.get("relationship_kind") == "identifying",
                          "drawn": False})

    kinds = {n["id"]: n["kind"] for n in nodes}
    edges = []
    for e in drawn["edges"]:
        a, b = e["from"], e["to"]
        pair = {kinds.get(a), kinds.get(b)}
        edge = {"id": e["cell_id"], "from": a, "to": b}
        if pair == {"entity", "relationship"}:
            rel, ent = (a, b) if kinds[a] == "relationship" else (b, a)
            card, part = m.endpoint(rel, ent)
            edge.update(kind="participant", relationship_id=rel, entity_id=ent,
                        cardinality=card if card and card != "unknown" else None,
                        participation=part if part and part != "unknown" else None)
        elif "attribute" in pair:
            edge["kind"] = "attribute"
        elif "isa" in pair:
            edge["kind"] = "isa"
        elif pair == {"entity"}:
            edge["kind"] = "bare"          # a line with no diamond: drawn, and wrong
        else:
            edge["kind"] = "other"
        edges.append(edge)

    placed = [n for n in nodes if n["x"] is not None]
    if placed:
        x0 = min(n["x"] for n in placed)
        y0 = min(n["y"] for n in placed)
        x1 = max(n["x"] + n["w"] for n in placed)
        y1 = max(n["y"] + n["h"] for n in placed)
        bounds = {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}
    else:
        bounds = {"x": 0, "y": 0, "w": 0, "h": 0}
    return {"nodes": nodes, "edges": edges, "bounds": bounds}
