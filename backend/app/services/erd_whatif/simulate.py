"""Design-level probes: does a requirement change really break this ERD? Pure.

The generator proposes, for each scenario, the places it believes the student's
design will fail. A proposal is a claim about structure, and structure is
something the canonical model states exactly, so every claim is checked here
and the ones the model does not bear out are dropped before anything reaches
the student. The generator cannot invent a flaw the design does not have.

PROBE KINDS AND WHAT CONFIRMS THEM
  key_collision           {target_id, distinguishing}   the target's identity (its key, or for a
                          relationship its participants' keys plus its own key attributes)
                          does not include the distinguishing fact, so two facts differing only
                          in it collide
  cardinality_overflow    {relationship_id, entity_id}  that endpoint's maximum is 1
  participation_violation {relationship_id, entity_id}  that endpoint's participation is total
  missing_attribute       {name, owner_id?}             no attribute (or entity) of that name on the
                          owner or on a relationship the owner takes part in
  missing_entity          {name}                        no entity or relationship of that name
  missing_relationship    {participant_ids, name?}      no relationship joins all those entities

CARDINALITY READING
An endpoint's bounds count how many times one entity at that end takes part in
the relationship. That is the reading erd_tutor/derivation.py computes
(participation comes from the minimum at the same endpoint), so "a course can
now have two instructors" overflows the (Teaches, Course) endpoint when its
maximum is 1.
"""

from typing import Optional

from app.services.erd_tutor.name_matching import normalize_label

PROBE_KINDS = ("key_collision", "cardinality_overflow", "participation_violation",
               "missing_attribute", "missing_entity", "missing_relationship")

_MAX_ONE = {"1", "0..1", "1..1"}
_MAX_MANY = {"N", "M", "0..N", "1..N"}
_MIN_ONE = {"1", "1..1", "1..N"}


class Model:
    """Read-only lookups over a canonical ERD dict."""

    def __init__(self, canonical: Optional[dict]):
        c = canonical or {}
        self.entities = {e["id"]: e for e in c.get("entities") or [] if e.get("id")}
        self.relationships = {r["id"]: r for r in c.get("relationships") or [] if r.get("id")}
        self.attributes = [a for a in c.get("attributes") or [] if a.get("id")]
        self.cardinalities = c.get("cardinalities") or []
        self.participation = c.get("participation") or []

    @staticmethod
    def name(item: Optional[dict]) -> str:
        if not item:
            return ""
        return normalize_label(item.get("normalized_name") or item.get("raw_name"))

    @staticmethod
    def label(item: Optional[dict]) -> str:
        return (item or {}).get("raw_name") or (item or {}).get("normalized_name") or ""

    def get(self, element_id: str) -> Optional[dict]:
        return self.entities.get(element_id) or self.relationships.get(element_id)

    def attrs_of(self, owner_id: str) -> list:
        return [a for a in self.attributes if a.get("owner_id") == owner_id]

    def key_names(self, owner_id: str) -> set:
        return {self.name(a) for a in self.attrs_of(owner_id) if a.get("attribute_kind") == "key"}

    def participants(self, rel_id: str) -> list:
        return list((self.relationships.get(rel_id) or {}).get("participant_entity_ids") or [])

    def relationships_of(self, entity_id: str) -> list:
        return [r for r in self.relationships.values() if entity_id in (r.get("participant_entity_ids") or [])]

    def endpoint(self, rel_id: str, entity_id: str) -> tuple:
        card = next((c.get("normalized_cardinality") for c in self.cardinalities
                     if c.get("relationship_id") == rel_id and c.get("entity_id") == entity_id), None)
        part = next((p.get("participation_type") for p in self.participation
                     if p.get("relationship_id") == rel_id and p.get("entity_id") == entity_id), None)
        return card, part

    def find_by_name(self, name: str) -> Optional[dict]:
        n = normalize_label(name)
        if not n:
            return None
        for item in list(self.entities.values()) + list(self.relationships.values()):
            if self.name(item) == n:
                return item
        return None

    def has_attribute_named(self, name: str, owner_ids: Optional[set] = None) -> bool:
        n = normalize_label(name)
        return any(self.name(a) == n and (owner_ids is None or a.get("owner_id") in owner_ids)
                   for a in self.attributes)


def max_of(card: Optional[str]) -> Optional[str]:
    """'1' | 'N' | None (unknown)."""
    if card in _MAX_ONE:
        return "1"
    if card in _MAX_MANY:
        return "N"
    return None


# ---- one check per kind: (applies, reason). applies=None means the target is gone.

def _key_collision(m: Model, p: dict):
    target = m.get(p.get("target_id"))
    if not target:
        return None, "target not in the model"
    fact = normalize_label(p.get("distinguishing"))
    if not fact:
        return False, "no distinguishing fact given"
    if p.get("target_id") in m.entities:
        keys = m.key_names(target["id"])
        if not keys:
            # No declared key: the ERD states no identity to collide on. The
            # SQL layer may still show a silent accept.
            return False, "entity has no key"
        return fact not in keys, "key includes it" if fact in keys else "key omits it"
    identity = set(m.key_names(target["id"]))
    for eid in m.participants(target["id"]):
        identity.add(m.name(m.entities.get(eid)))
        identity |= m.key_names(eid)
    if len(m.participants(target["id"])) < 2 and not m.key_names(target["id"]):
        return False, "relationship has no identity to collide on"
    return fact not in identity, "identity includes it" if fact in identity else "identity omits it"


def _cardinality_overflow(m: Model, p: dict):
    rel, ent = p.get("relationship_id"), p.get("entity_id")
    if rel not in m.relationships or ent not in m.participants(rel):
        return None, "endpoint not in the model"
    card, _ = m.endpoint(rel, ent)
    mx = max_of(card)
    if mx is None:
        return False, "endpoint maximum unknown"
    return mx == "1", f"endpoint maximum is {mx}"


def _participation_violation(m: Model, p: dict):
    rel, ent = p.get("relationship_id"), p.get("entity_id")
    if rel not in m.relationships or ent not in m.participants(rel):
        return None, "endpoint not in the model"
    card, part = m.endpoint(rel, ent)
    total = part == "total" or (part in (None, "unknown") and card in _MIN_ONE)
    return total, "participation is total" if total else "participation is not total"


def _missing_attribute(m: Model, p: dict):
    name = p.get("name")
    if not normalize_label(name):
        return False, "no name given"
    owner = p.get("owner_id")
    if owner and m.get(owner):
        owners = {owner} | {r["id"] for r in m.relationships_of(owner)}
        related = {m.name(m.entities.get(e)) for r in m.relationships_of(owner)
                   for e in r.get("participant_entity_ids") or []}
        present = m.has_attribute_named(name, owners) or normalize_label(name) in related
    else:
        present = m.has_attribute_named(name) or m.find_by_name(name) is not None
    return not present, "present" if present else "absent"


def _missing_entity(m: Model, p: dict):
    if not normalize_label(p.get("name")):
        return False, "no name given"
    present = m.find_by_name(p.get("name")) is not None
    return not present, "present" if present else "absent"


def _missing_relationship(m: Model, p: dict):
    wanted = [e for e in p.get("participant_ids") or [] if e]
    if not wanted or any(e not in m.entities for e in wanted):
        return None, "participants not in the model"
    if p.get("name") and m.find_by_name(p["name"]) is not None:
        return False, "present by name"
    need = set(wanted)
    recursive = len(need) == 1
    for r in m.relationships.values():
        parts = r.get("participant_entity_ids") or []
        if recursive:
            if parts and all(e in need for e in parts):
                return False, "a recursive relationship exists"
        elif need <= set(parts):
            return False, "a relationship joins them"
    return True, "absent"


_CHECKS = {
    "key_collision": _key_collision,
    "cardinality_overflow": _cardinality_overflow,
    "participation_violation": _participation_violation,
    "missing_attribute": _missing_attribute,
    "missing_entity": _missing_entity,
    "missing_relationship": _missing_relationship,
}


def _anchors(m: Model, p: dict) -> list:
    """The ERD element ids the UI highlights for this probe."""
    ids = [p.get("target_id"), p.get("relationship_id"), p.get("entity_id"), p.get("owner_id")]
    ids += list(p.get("participant_ids") or [])
    return [i for i in dict.fromkeys(ids) if i and m.get(i)]


def _target_label(m: Model, p: dict) -> str:
    for key in ("target_id", "relationship_id", "owner_id"):
        if p.get(key) and m.get(p[key]):
            return m.label(m.get(p[key]))
    return p.get("name") or ""


def verify(probes: list, canonical: dict) -> tuple:
    """Split proposed probes into (kept, rejected).

    Kept probes gain ``erd_ids`` (for anchoring) and ``target_label`` (so a
    later recheck can find the target by name when the student restructures it).
    """
    m = Model(canonical)
    kept, rejected = [], []
    for p in probes or []:
        check = _CHECKS.get((p or {}).get("kind"))
        if check is None:
            rejected.append({**(p or {}), "reason": "unknown kind"})
            continue
        applies, reason = check(m, p)
        if applies:
            kept.append({**p, "erd_ids": _anchors(m, p), "target_label": _target_label(m, p)})
        else:
            rejected.append({**p, "reason": reason})
    return kept, rejected


def _relocate(m: Model, p: dict) -> Optional[dict]:
    """Point a probe at the revised model: by id first, then by the label it had."""
    for key in ("target_id", "relationship_id"):
        if p.get(key) and not m.get(p[key]):
            found = m.find_by_name(p.get("target_label") or "")
            if not found:
                return None
            return {**p, key: found["id"]}
    return p


def recheck(probes: list, canonical: dict) -> dict:
    """Status of each kept probe against the revised model.

    resolved      the target is there and the break no longer holds
    still_broken  the target is there and it still holds
    restructured  the target is gone (say, a relationship became an entity):
                  the structure cannot tell, so the step's rubric checks decide
    """
    m = Model(canonical)
    status = {}
    for p in probes or []:
        moved = _relocate(m, p)
        if moved is None:
            status[p.get("id")] = "restructured"
            continue
        applies, _ = _CHECKS[p["kind"]](m, moved)
        if applies is None:
            status[p.get("id")] = "restructured"
        else:
            status[p.get("id")] = "still_broken" if applies else "resolved"
    return status
