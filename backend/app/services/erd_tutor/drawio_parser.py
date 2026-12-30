"""Parse draw.io (mxGraph) XML into the same ObservationJSON the vision stage produces.

WHY
The submit pipeline renders the student's diagram to a PNG and asks a vision model
to recover its structure. But for diagrams authored in the embedded draw.io editor
that structure is already exact and machine-readable: shape kinds, double borders,
edge connectivity, arrowhead styles and label text are all explicit in the XML.
Recovering them statistically from pixels is what produced every extraction defect
measured on this pipeline — phantom curves, ">=1" read as ">=0", marks binding to a
neighbouring connector, invisible thin arcs, and specializations detected in one run
and missed in the next.

So when the XML is available it is parsed here, deterministically, and the vision
stage is skipped. Image uploads (and any XML this parser cannot make sense of) still
go through vision — see ``nodes.observe_node``.

CONTRACT
``parse_drawio`` returns a dict matching ``schemas.ObservationJSON``, plus two keys
the vision stage has no equivalent for: ``bare_lines``, the lines that join two
entity boxes with no diamond between them (see the end of ``parse_drawio``), and
on a relationship endpoint carrying more than one distinct number,
``observed_text_markers``, all of them in reading order (``observed_text_marker``
stays the first). Everything downstream (normalize, grade, score) reads the rest
unchanged.

NOTATION MAPPING (mxGraph style -> ERD construct)
  rectangle                          -> entity
  shape=ext + double=1               -> weak entity (double border)
  shape=rhombus                      -> relationship
  shape=rhombus + double=1           -> identifying relationship
  ellipse                            -> attribute; <u>...</u> marks a key
  triangle                           -> specialization (ISA)
  shape=mxgraph.basic.arc            -> curved endpoint cue ("many")
  edge endArrow/startArrow=halfCircle-> curved endpoint cue ("many")
  edge endArrow/startArrow=open|...  -> sharp endpoint cue ("one")
  edgeLabel child / edge's own value / nearby text cell
                                     -> endpoint text marker (">=1", "0..1", ...)

UNATTACHED LINE ENDS
A line end that was never dropped onto a shape has no source/target reference,
only coordinates — to draw.io it links nothing, however exactly it touches.
Students do this constantly and a human marker still reads the connection, so
such an end is snapped to the nearest shape OUTLINE within ``_SNAP_LIMIT`` and
then counts fully. It is never a guess: a runner-up shape closer than
``_SNAP_MARGIN`` behind the winner leaves the end unconnected. Every inference,
and every end left unconnected, is reported in ``uncertain_items``.
Coordinates are taken as absolute, as for loose arcs and text: shapes nested
inside draw.io groups are not resolved.
"""

import html
import math
import re
import xml.etree.ElementTree as ET

_TAG = re.compile(r"<[^>]+>")


def _plain(value):
    """draw.io labels are HTML: unescape entities and strip tags.

    Order matters. Values are usually double-escaped ("&amp;gt;=1"), so one
    unescape reveals the real markup and a second reveals the text. Stripping
    tags must happen BETWEEN the two: doing both unescapes first turns "&lt;= 1"
    into "<= 1", which the tag regex then eats — that silently truncated
    ">=0 or <= 1" to ">=0 or".
    """
    if not value:
        return ""
    s = str(value)                         # ElementTree already unescaped once:
    s = s.replace("<br>", " ").replace("<br/>", " ").replace("<br />", " ")
    s = _TAG.sub("", s)                    # ...so this level IS the markup
    s = html.unescape(s)                   # and the content's entities come last
    return " ".join(s.split()).strip()


def _is_underlined(value):
    return bool(value) and "<u>" in html.unescape(str(value)).lower()


def _style_of(cell):
    return (cell.get("style") or "").lower()


def _has(style, *needles):
    return any(n in style for n in needles)


def _geom(cell):
    g = cell.find("mxGeometry")
    if g is None:
        return None
    try:
        x = float(g.get("x") or 0.0)
        y = float(g.get("y") or 0.0)
        w = float(g.get("width") or 0.0)
        h = float(g.get("height") or 0.0)
    except (TypeError, ValueError):
        return None
    return (x, y, w, h)


def _centre(geom):
    x, y, w, h = geom
    return (x + w / 2.0, y + h / 2.0)


def _dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


class _Cell:
    __slots__ = ("id", "value", "style", "geom", "centre", "source", "target",
                 "is_edge", "parent", "source_point", "target_point")

    def __init__(self, el):
        self.id = el.get("id")
        self.value = el.get("value") or ""
        self.style = _style_of(el)
        self.geom = _geom(el)
        self.centre = _centre(self.geom) if self.geom else None
        self.source = el.get("source")
        self.target = el.get("target")
        self.is_edge = el.get("edge") == "1"
        self.parent = el.get("parent")
        # Where an end sits when it is NOT attached to a shape.
        self.source_point = self.target_point = None
        geometry = el.find("mxGeometry")
        for pt in (geometry.findall("mxPoint") if geometry is not None else ()):
            role = {"sourcePoint": "source_point", "targetPoint": "target_point"}.get(pt.get("as"))
            if role:
                try:
                    setattr(self, role, (float(pt.get("x") or 0.0), float(pt.get("y") or 0.0)))
                except (TypeError, ValueError):
                    pass


def _classify(cell):
    s = cell.style
    if cell.is_edge:
        return "edge"
    if "edgelabel" in s:
        return "edgelabel"
    if "mxgraph.basic.arc" in s or ("shape=arc" in s):
        return "arc"
    if "triangle" in s:
        return "specialization"
    if "rhombus" in s:
        return "relationship"
    if "ellipse" in s:
        return "attribute"
    if s.startswith("text;") or "text;html=1" in s:
        return "text"
    if "shape=ext" in s:
        return "entity"          # weak entity: double border
    if s.strip() in ("", None):
        return "skip"
    if _has(s, "whitespace=wrap"):
        return "entity"
    return "skip"


def _style_num(style, key):
    """Read a numeric style property ("exitx=0.25" -> 0.25). None if absent."""
    m = re.search(rf"(?:^|;){key}=(-?[\d.]+)", style)
    if not m:
        return None
    try:
        return float(m.group(1))
    except ValueError:
        return None


def _arrow_kind(style, which):
    """which: 'end' or 'start'. Returns 'curved' | 'sharp' | None.

    ``style`` is already lowercased, so draw.io's ``halfCircle`` arrives as
    ``halfcircle``.
    """
    m = re.search(rf"{which}arrow=([a-z]+)", style)
    if not m:
        # draw.io default endArrow is a filled block arrow when unspecified,
        # but every ERD template used here sets it explicitly; treat absence
        # on the START side as "no arrow".
        return "sharp" if which == "end" and "endarrow" not in style else None
    kind = m.group(1)
    # "erdpad" is the curved connector's END marker: a name draw.io does not
    # draw, there only so the palette thumbnail gets a usable bounding box.
    if kind in ("none", "erdpad"):
        return None
    # The palette's curved connector draws the "many" curve as the line's own
    # marker, so it cannot be misplaced the way a loose Arc shape can.
    return "curved" if kind == "halfcircle" else "sharp"


_SNAP_LIMIT = 30.0    # px from a shape's outline within which a loose line end still connects
_SNAP_MARGIN = 10.0   # px the runner-up must trail the winner by, or the end is not guessed
_NODE_KINDS = ("entity", "relationship", "attribute", "specialization")


def _segment_distance(p, a, b):
    ax, ay = b[0] - a[0], b[1] - a[1]
    length2 = ax * ax + ay * ay
    t = 0.0 if not length2 else max(0.0, min(1.0, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / length2))
    return math.hypot(p[0] - (a[0] + t * ax), p[1] - (a[1] + t * ay))


def _outline_distance(cell, kind, point):
    """Distance from a point to the shape as DRAWN; 0 when the point is inside it.

    A diamond or ellipse fills only part of its bounding box: the box's corners
    are empty space up to ~33px from a 120x80 diamond, further than the snap
    limit. Measuring to the box would connect lines that visibly touch nothing.
    """
    x, y, w, h = cell.geom
    cx, cy = x + w / 2.0, y + h / 2.0
    dx, dy = point[0] - cx, point[1] - cy
    if kind == "relationship" and w and h:
        if abs(dx) / (w / 2.0) + abs(dy) / (h / 2.0) <= 1.0:
            return 0.0
        corners = [(cx, y), (x + w, cy), (cx, y + h), (x, cy)]
        return min(_segment_distance(point, corners[i], corners[(i + 1) % 4]) for i in range(4))
    if kind == "attribute" and w and h:
        r = math.hypot(dx / (w / 2.0), dy / (h / 2.0))
        # Measured along the ray from the centre: exact on the axes, a slight
        # overestimate elsewhere — which errs toward not connecting.
        return 0.0 if r <= 1.0 else (1.0 - 1.0 / r) * math.hypot(dx, dy)
    return math.hypot(max(x - point[0], 0.0, point[0] - (x + w)),
                      max(y - point[1], 0.0, point[1] - (y + h)))


def _snap_loose_ends(edges, nodes):
    """Attach each unattached line end to the one shape it clearly meets.

    ``nodes`` is [(cell, kind)]. Sets ``source``/``target`` on the edge cells it
    resolves, so everything downstream reads them like any attached line, and
    returns one note per loose end: (edge, side, point, chosen, candidates)
    where ``chosen`` is (cell, distance) or None and ``candidates`` lists the
    shapes that were in range when none could be chosen.
    """
    notes = []
    for edge in edges:
        for side in ("source", "target"):
            if getattr(edge, side):
                continue
            point = getattr(edge, side + "_point")
            other_end = edge.target if side == "source" else edge.source
            in_range = sorted(
                ((d, cell) for cell, kind in nodes if cell.id != other_end
                 for d in [_outline_distance(cell, kind, point)] if d <= _SNAP_LIMIT),
                key=lambda t: t[0]) if point else []
            clear = in_range and (len(in_range) == 1 or in_range[1][0] - in_range[0][0] >= _SNAP_MARGIN)
            if clear:
                setattr(edge, side, in_range[0][1].id)
                notes.append((edge, side, point, (in_range[0][1], in_range[0][0]), []))
            else:
                notes.append((edge, side, point, None, [cell for _d, cell in in_range]))
    return notes


def _loose_end_note(note, output_id):
    edge, side, point, chosen, candidates = note
    where = f"its {side} end at ({point[0]:.0f},{point[1]:.0f})" if point else f"its {side} end"
    name = lambda cell: _plain(cell.value) or cell.id
    if chosen:
        reason = (f"the line is not attached at {where}; it sits {chosen[1]:.0f}px from "
                  f"{name(chosen[0])}, so the connection was inferred from proximity")
        owners = [chosen[0]]
    elif candidates:
        reason = (f"the line is not attached at {where}, and "
                  f"{' and '.join(name(c) for c in candidates)} are too close to tell apart, "
                  f"so no connection was assumed")
        owners = candidates
    else:
        reason = (f"the line is not attached at {where} and no shape lies within "
                  f"{_SNAP_LIMIT:.0f}px of it, so it connects nothing")
        owners = []
    return {
        "raw_text": _plain(edge.value) or f"line {edge.id}",
        "suspected_type": "unattached_connector",
        "possible_owner_ids": [output_id.get(c.id, c.id) for c in owners],
        "reason": reason,
        "evidence": f"draw.io edge {edge.id}, style {edge.style[:60]}",
    }


def parse_drawio(xml_text: str) -> dict:
    """Return an ObservationJSON-shaped dict, or raise ValueError if unusable."""
    if not xml_text or not xml_text.strip():
        raise ValueError("empty XML")
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ValueError(f"not valid XML: {exc}") from exc

    cells = [_Cell(el) for el in root.iter("mxCell")]
    by_id = {c.id: c for c in cells}
    kinds = {c.id: _classify(c) for c in cells}

    entities, relationships, arcs, texts, specs, edges, edgelabels = [], [], [], [], [], [], []
    for c in cells:
        k = kinds[c.id]
        if k == "entity" and c.geom:
            entities.append(c)
        elif k == "relationship" and c.geom:
            relationships.append(c)
        elif k == "arc" and c.geom:
            arcs.append(c)
        elif k == "text" and c.geom:
            texts.append(c)
        elif k == "specialization" and c.geom:
            specs.append(c)
        elif k == "edge":
            edges.append(c)
        elif k == "edgelabel":
            edgelabels.append(c)

    if not entities or not relationships:
        raise ValueError(f"no ERD structure found "
                         f"({len(entities)} entities, {len(relationships)} relationships)")

    # Before anything reads source/target: see UNATTACHED LINE ENDS above.
    loose_ends = _snap_loose_ends(
        edges, [(c, kinds[c.id]) for c in cells if kinds[c.id] in _NODE_KINDS and c.geom])
    inferred = {}
    for edge, side, _point, chosen, _candidates in loose_ends:
        if chosen:
            inferred.setdefault(edge.id, []).append((side, chosen[0], chosen[1]))

    # ---- ids -------------------------------------------------------------
    ent_id, rel_id = {}, {}
    entities.sort(key=lambda c: (_plain(c.value).lower(), c.id or ""))
    relationships.sort(key=lambda c: (_plain(c.value).lower(), c.id or ""))
    for i, c in enumerate(entities, 1):
        ent_id[c.id] = f"E{i}"
    for i, c in enumerate(relationships, 1):
        rel_id[c.id] = f"R{i}"

    out_entities = [{
        "id": ent_id[c.id],
        "raw_name": _plain(c.value),
        "normalized_name": _plain(c.value),
        "entity_kind": "weak" if "double=1" in c.style else "strong",
        "evidence": f"{'Double-bordered' if 'double=1' in c.style else 'Single-bordered'} "
                    f"rectangle in the draw.io source (cell {c.id}).",
        "confidence": "high",
    } for c in entities]

    # ---- relationship participants ---------------------------------------
    def endpoints_of(rel):
        """Entities this relationship connects to, with the edge that connects them."""
        found = []
        for e in edges:
            if e.source == rel.id and e.target in ent_id:
                found.append((e.target, e, "target"))
            elif e.target == rel.id and e.source in ent_id:
                found.append((e.source, e, "source"))
        return found

    out_relationships, participants = [], {}
    for c in relationships:
        eps = endpoints_of(c)
        participants[c.id] = eps
        out_relationships.append({
            "id": rel_id[c.id],
            "raw_name": _plain(c.value),
            "normalized_name": _plain(c.value),
            "relationship_kind": "identifying" if "double=1" in c.style else "normal",
            "participant_entity_ids": [ent_id[t] for t, _, _ in eps],
            "evidence": f"{'Double' if 'double=1' in c.style else 'Single'} diamond in the "
                        f"draw.io source (cell {c.id}).",
            "confidence": "high",
        })

    # ---- attributes ------------------------------------------------------
    owners = {c.id: (ent_id.get(c.id) or rel_id.get(c.id)) for c in entities + relationships}
    out_attributes = []
    attr_cells = [c for c in cells if kinds[c.id] == "attribute" and c.geom]
    attr_cells.sort(key=lambda c: (_plain(c.value).lower(), c.id or ""))
    attr_id = {c.id: f"A{i}" for i, c in enumerate(attr_cells, 1)}
    for i, c in enumerate(attr_cells, 1):
        owner_cell = None
        for e in edges:
            if e.source == c.id and e.target in owners:
                owner_cell = e.target
                break
            if e.target == c.id and e.source in owners:
                owner_cell = e.source
                break
        owner = owners.get(owner_cell) if owner_cell else None
        out_attributes.append({
            "id": f"A{i}",
            "raw_name": _plain(c.value),
            "normalized_name": _plain(c.value),
            "owner_id": owner or "",
            "owner_type": ("entity" if owner and owner.startswith("E")
                           else "relationship" if owner else "unknown"),
            "attribute_kind_observed": "key" if _is_underlined(c.value) else "normal",
            "evidence": f"Ellipse in the draw.io source (cell {c.id})"
                        + (" with an underlined label." if _is_underlined(c.value) else "."),
            "confidence": "high",
        })

    # ---- endpoint marks --------------------------------------------------
    def attach_point(edge, ent_cell, side):
        """Where this connector actually meets the entity box, if draw.io says so.

        Recorded as exitX/exitY (fractions of the source box) and entryX/entryY
        (of the target). This is the only thing that separates the two endpoints
        of a self-relationship: they share both centres, so a centre-derived
        anchor gives them the same point and their marks cannot be told apart.
        """
        prefix = "exit" if side == "source" else "entry"
        fx = _style_num(edge.style, prefix + "x")
        fy = _style_num(edge.style, prefix + "y")
        if fx is None or fy is None:
            return None
        x, y, w, h = ent_cell.geom
        return (x + fx * w, y + fy * h)

    def anchor(rel, ent_cell, edge, side):
        point = attach_point(edge, ent_cell, side)
        if point is not None:
            return point
        # Nothing explicit: a point just outside the entity, on the line toward
        # the relationship.
        rc, ec = rel.centre, ent_cell.centre
        return (ec[0] + 0.30 * (rc[0] - ec[0]), ec[1] + 0.30 * (rc[1] - ec[1]))

    anchors = []
    for rel in relationships:
        for tgt_id, edge, side in participants[rel.id]:
            ent_cell = by_id[tgt_id]
            anchors.append((rel, ent_cell, edge, anchor(rel, ent_cell, edge, side)))

    def box_distance(cell, point):
        """Point-to-rectangle distance (0 when inside).

        Label boxes are wide and their text is not centred in them, so
        centre-to-point distance mis-binds a wide label to a neighbouring
        connector. Distance to the box itself is what matches the eye.
        """
        x, y, w, h = cell.geom
        dx = max(x - point[0], 0.0, point[0] - (x + w))
        dy = max(y - point[1], 0.0, point[1] - (y + h))
        return math.hypot(dx, dy)

    def assign(cands, limit):
        """Globally greedy: shortest (mark, anchor) distance wins, then both are
        consumed. First-come binding let one wide label claim an anchor a nearer
        label needed, dropping the second mark entirely.

        Keyed by EDGE id, not (relationship, entity): a self-relationship reaches
        the same entity twice, so that pair collides and one endpoint's mark
        silently overwrote the other's.
        """
        pairs = sorted(
            ((box_distance(m, a[3]), i, j) for i, m in enumerate(cands)
             for j, a in enumerate(anchors) if box_distance(m, a[3]) <= limit),
            key=lambda t: t[0])
        used_m, used_a, out = set(), set(), {}
        for _d, i, j in pairs:
            if i in used_m or j in used_a:
                continue
            used_m.add(i)
            used_a.add(j)
            out[anchors[j][2].id] = cands[i]
        return out

    def marker_text(v):
        t = _plain(v)
        # The lecture slides write bounds with the real glyphs ("≥ 1");
        # derivation normalises them to ">=" / "<=".
        return t if re.search(r"[<>=≥≤]|\.\.|^\s*[0-9NnMm]\s*$", t) else ""

    # Everything below is keyed by edge id — one key per endpoint, including
    # both endpoints of a self-relationship.

    # Free-floating arcs -> curved cue at their endpoint.
    arc_at = {k: c.id for k, c in assign(arcs, limit=90.0).items()}

    # The first number bound to an end is its marker; every distinct number
    # bound to it is kept too. A second number at one end used to be dropped,
    # so the grade depended on which label came first in the file; staff
    # (2026-11-05) grade two different numbers at one end as wrong, and that is
    # decided where the meaning is read (deterministic_checks).
    marker_at, written_at = {}, {}

    def bind(edge_id, text):
        marker_at.setdefault(edge_id, text)
        written = written_at.setdefault(edge_id, [])
        if text not in written:
            written.append(text)

    # Edge labels bind to their own edge (exact, no geometry needed).
    for lab in edgelabels:
        parent = by_id.get(lab.parent)
        text = marker_text(lab.value)
        if not parent or not parent.is_edge or not text:
            continue
        bind(parent.id, text)

    # Text typed straight onto a connector (double-click mid-line) is the
    # edge's own value, not a child cell. One edge has one entity endpoint, so
    # it binds as exactly as a child label does.
    for e in edges:
        text = marker_text(e.value)
        if text:
            bind(e.id, text)

    # Free-floating text markers -> nearest endpoint.
    free = [t for t in texts if marker_text(t.value)]
    for edge_id, cell in assign(free, limit=120.0).items():
        bind(edge_id, marker_text(cell.value))

    out_endpoints = []
    for rel in relationships:
        for tgt_id, edge, side in participants[rel.id]:
            # The edge's own marker is a cue at the end it sits on: a
            # halfCircle is the curved "many", any other named arrow is sharp.
            cue = "no_arrow_visible"
            if edge.id in arc_at:
                cue = "curved_arrowhead"
            else:
                which = "end" if side == "target" else "start"
                kind = _arrow_kind(edge.style, which)
                if kind == "curved":
                    cue = "curved_arrowhead"
                elif kind == "sharp":
                    cue = "sharp_arrowhead"
            written = written_at.get(edge.id, [])
            out_endpoints.append({
                "relationship_id": rel_id[rel.id],
                "entity_id": ent_id[tgt_id],
                "observed_text_marker": marker_at.get(edge.id, ""),
                **({"observed_text_markers": written} if len(written) > 1 else {}),
                "observed_endpoint_cue": cue,
                "evidence": "Read from the draw.io source: "
                            + (f"arc cell {arc_at[edge.id]} at this endpoint"
                               if edge.id in arc_at
                               else f"edge {edge.id} style {edge.style[:60]}")
                            + "".join(
                                f" The line was not attached at its {s} end; it sits {d:.0f}px from "
                                f"{_plain(shape.value) or shape.id}, so the connection was inferred."
                                for s, shape, d in inferred.get(edge.id, [])),
                "confidence": "medium" if edge.id in inferred else "high",
            })

    # ---- specializations --------------------------------------------------
    out_specs = []
    for i, tri in enumerate(specs, 1):
        linked = [e.target if e.source == tri.id else e.source
                  for e in edges if tri.id in (e.source, e.target)]
        linked = [x for x in linked if x in ent_id]
        if not linked:
            continue
        # The supertype sits above the triangle; subtypes below.
        above = [x for x in linked if by_id[x].centre[1] < tri.centre[1]]
        below = [x for x in linked if by_id[x].centre[1] >= tri.centre[1]]
        sup = above[0] if above else linked[0]
        subs = below or [x for x in linked if x != sup]
        label = ""
        for t in texts:
            if _dist(t.centre, tri.centre) <= 60 and _plain(t.value):
                label = _plain(t.value)
                break
        out_specs.append({
            "id": f"S{i}",
            "supertype_entity_id": ent_id[sup],
            "subtype_entity_ids": [ent_id[x] for x in subs],
            "raw_label": label,
            "disjointness": "unknown",
            "completeness": "unknown",
            "evidence": f"Triangle in the draw.io source (cell {tri.id}).",
            "confidence": "high",
        })

    # ---- bare lines ---------------------------------------------------------
    # A line that joins two entity boxes with nothing between them is not an ER
    # construct: a relationship is a diamond. Nothing above reads such a line, a
    # human marker still sees it, and it is wrong. It is reported so that the
    # grader can charge it as an extra (extras.bare_line_extras). A snapped end
    # counts, as everywhere else.
    out_bare_lines = []
    for e in edges:
        if e.source in ent_id and e.target in ent_id:
            out_bare_lines.append({
                "id": f"L{len(out_bare_lines) + 1}",
                "raw_name": _plain(e.value),
                "participant_entity_ids": [ent_id[e.source], ent_id[e.target]],
                "evidence": f"line (cell {e.id}) joins {_plain(by_id[e.source].value) or e.source} "
                            f"and {_plain(by_id[e.target].value) or e.target} with no "
                            f"relationship diamond between them",
                "confidence": "medium" if e.id in inferred else "high",
            })

    return {
        "source_mode": "xml",     # parsed from source, not read from pixels
        "stage": "observation_extraction",
        "entities": out_entities,
        "relationships": out_relationships,
        "attributes": out_attributes,
        "relationship_endpoints": out_endpoints,
        "specializations": out_specs,
        "bare_lines": out_bare_lines,
        "uncertain_items": [_loose_end_note(n, {**ent_id, **rel_id, **attr_id}) for n in loose_ends],
        # Cells this parser could not place. Surfacing them keeps a coverage gap
        # visible downstream instead of silently dropping structure the student
        # actually drew — the failure mode that would make XML-first worse than
        # vision rather than better.
        "unclassified_labels": [
            {"raw_text": _plain(c.value) or f"<{c.style.split(';')[0]}>",
             "evidence": f"draw.io cell {c.id}, style {c.style[:70]}",
             "reason": "shape not recognised as an ERD construct by the draw.io parser"}
            for c in cells
            if kinds[c.id] == "skip" and c.geom and (c.style or _plain(c.value))
        ],
    }


def layout(xml_text: str) -> dict:
    """Where each ERD element sits on the student's canvas, under the ids
    ``parse_drawio`` gives it, so a picture of the student's own diagram can be
    drawn and every element in it addressed by its canonical id.

    The ids are not stored anywhere in the XML; parse_drawio derives them by
    ordering cells (entities, relationships and attributes by label then cell
    id; specializations in document order). This repeats exactly that ordering,
    and the loose-end snapping that decides which shapes a line joins, so the
    two must stay in step: tests/erd_whatif/test_erd_view.py compares them.

    Returns {"nodes": [...], "edges": [...]} with absolute coordinates (shapes
    inside draw.io groups are not resolved, as everywhere in this module).
    Raises ValueError on unusable XML, like parse_drawio.
    """
    if not xml_text or not xml_text.strip():
        raise ValueError("empty XML")
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ValueError(f"not valid XML: {exc}") from exc

    cells = [_Cell(el) for el in root.iter("mxCell")]
    kinds = {c.id: _classify(c) for c in cells}
    edges = [c for c in cells if kinds[c.id] == "edge"]
    _snap_loose_ends(edges, [(c, kinds[c.id]) for c in cells if kinds[c.id] in _NODE_KINDS and c.geom])

    def ordered(kind):
        return sorted((c for c in cells if kinds[c.id] == kind and c.geom),
                      key=lambda c: (_plain(c.value).lower(), c.id or ""))

    out_id = {}
    for prefix, kind in (("E", "entity"), ("R", "relationship"), ("A", "attribute")):
        for i, c in enumerate(ordered(kind), 1):
            out_id[c.id] = f"{prefix}{i}"
    for i, c in enumerate((c for c in cells if kinds[c.id] == "specialization" and c.geom), 1):
        out_id[c.id] = f"S{i}"

    nodes = []
    for c in cells:
        if c.id not in out_id:
            continue
        x, y, w, h = c.geom
        nodes.append({
            "id": out_id[c.id], "cell_id": c.id, "kind": kinds[c.id], "label": _plain(c.value),
            "x": x, "y": y, "w": w, "h": h,
            "double": "double=1" in c.style,
            "underlined": _is_underlined(c.value),
        })
    out_edges = [{"cell_id": e.id, "from": out_id[e.source], "to": out_id[e.target]}
                 for e in edges if e.source in out_id and e.target in out_id]
    return {"nodes": nodes, "edges": out_edges}
