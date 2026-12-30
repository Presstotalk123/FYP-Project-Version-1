"""Does the student's SQL implement the student's own ERD? Pure.

Compares the canonical ERD with the schema the sandbox introspected, and
returns two things:

  links  one per ERD element: the table that implements it (or None), drawn by
         the UI as a line between the two views
  hints  mismatches, each anchored to ERD ids and a table/column

Hints are never scored. The design rules taught in the course admit several
correct mappings, so every rule below accepts all of them and stays silent
when it cannot tell (ISA hierarchies are never flagged at all):

  entity              a table of the same name; its key attributes are the
                      primary key, or at least declared UNIQUE (a surrogate key)
  weak entity         its primary key also carries a foreign key to the owner
  attribute           a column of the same name (or prefixed with the entity
                      name: Student.name ~ student_name); a multivalued
                      attribute lives in a table of its own, not a column
  M:N relationship    a junction table with foreign keys to both sides,
                      whose key (or a UNIQUE set) covers both
  1:N relationship    a foreign key in the table of the entity whose endpoint
                      maximum is 1 (the "one at a time" side), or a junction
  1:1 relationship    a foreign key either way, declared UNIQUE
  ternary / recursive a table holding foreign keys to every participant
  relationship attr   a column in whichever table implements the relationship
  the other way       every table, and every column that is not a key or a
                      foreign key, is something the ERD shows (not_in_diagram):
                      without it a student could meet a change in SQL alone and
                      leave the diagram behind. Tables of multivalued
                      attributes and any design with an ISA hierarchy are exempt

Endpoint maxima use the same reading as simulate.py: how many times one entity
at that end takes part.
"""

from typing import Optional

from app.services.erd_tutor.name_matching import normalize_label
from app.services.erd_whatif.simulate import Model, max_of


def _n(text) -> str:
    return normalize_label(text)


class Schema:
    def __init__(self, state: Optional[dict]):
        self.tables = {t["name"]: t for t in (state or {}).get("tables") or []}
        self._by_norm = {_n(name): name for name in self.tables}
        self.matched = set()            # (table, column) pairs some ERD element accounts for

    def find(self, label: str) -> Optional[str]:
        return self._by_norm.get(_n(label))

    def columns(self, table: str) -> list:
        return [c["name"] for c in (self.tables.get(table) or {}).get("columns") or []]

    def column_for(self, table: str, attr_label: str, entity_label: str = "") -> Optional[str]:
        a, e = _n(attr_label), _n(entity_label)
        for col in self.columns(table):
            c = _n(col)
            if c == a or (e and c in (e + a, a + e)):
                self.matched.add((table, col))
                return col
        return None

    def pk(self, table: str) -> list:
        return list((self.tables.get(table) or {}).get("primary_key") or [])

    def unique_sets(self, table: str) -> list:
        t = self.tables.get(table) or {}
        sets = [list(u) for u in t.get("unique") or []]
        return ([self.pk(table)] if self.pk(table) else []) + sets

    def covered(self, table: str, columns: list) -> bool:
        """Some key or UNIQUE set of the table is contained in ``columns``:
        those columns identify a row."""
        cols = {_n(c) for c in columns}
        return any(s and {_n(c) for c in s} <= cols for s in self.unique_sets(table))

    def fks(self, table: str, to: Optional[str] = None) -> list:
        out = (self.tables.get(table) or {}).get("foreign_keys") or []
        return [fk for fk in out if to is None or _n(fk.get("ref_table")) == _n(to)]


def _hint(kind, erd_ids, table, message, column=None):
    return {"kind": kind, "erd_ids": [i for i in erd_ids if i], "table": table,
            "column": column, "message": message}


def check(canonical: dict, state: dict) -> dict:
    m, s = Model(canonical), Schema(state)
    links, hints = {}, []
    entity_table = {}
    # Every entity in an ISA hierarchy may legitimately have no table of its
    # own: single-table (subtypes folded into the supertype) and
    # subtype-tables-only are both taught mappings.
    in_hierarchy = set()
    for spec in (canonical or {}).get("specializations") or []:
        in_hierarchy.add(spec.get("supertype_entity_id"))
        in_hierarchy.update(spec.get("subtype_entity_ids") or [])

    # Entities, their attributes and keys.
    for eid, ent in m.entities.items():
        table = s.find(m.label(ent))
        entity_table[eid] = table
        links[eid] = table
        if table is None:
            if eid not in in_hierarchy:
                hints.append(_hint("missing_table", [eid], None,
                                   f"Your ERD has {m.label(ent)}, but no table implements it."))
            continue
        key_cols = []
        for attr in m.attrs_of(eid):
            kind = attr.get("attribute_kind")
            if kind in ("derived", "composite_part"):
                s.column_for(table, m.label(attr), m.label(ent))     # accounted for, if present
                continue
            col = s.column_for(table, m.label(attr), m.label(ent))
            if kind == "multivalued":
                if col:
                    hints.append(_hint("multivalued_in_column", [attr["id"], eid], table,
                                       f"{m.label(attr)} can hold several values, but {table}.{col} "
                                       f"holds one per row.", col))
                continue
            links[attr["id"]] = table if col else None
            if col is None:
                hints.append(_hint("missing_column", [attr["id"], eid], table,
                                   f"{m.label(ent)} has {m.label(attr)}, but {table} has no column for it."))
            elif kind == "key":
                key_cols.append(col)
        if key_cols and not s.covered(table, key_cols):
            if not s.pk(table):
                hints.append(_hint("no_primary_key", [eid], table,
                                   f"{table} has no primary key, so nothing stops two identical "
                                   f"{m.label(ent)} rows."))
            else:
                hints.append(_hint("key_not_identifying", [eid], table,
                                   f"Your ERD identifies {m.label(ent)} by {', '.join(key_cols)}, but "
                                   f"{table} lets two rows share it.", key_cols[0]))

    # Relationships.
    for rid, rel in m.relationships.items():
        parts = [p for p in rel.get("participant_entity_ids") or [] if p in m.entities]
        tables = [entity_table.get(p) for p in parts]
        if not parts or any(t is None for t in tables):
            links[rid] = None
            continue       # the missing entity table is already a hint
        impl = _relationship(m, s, rid, rel, parts, tables, hints)
        links[rid] = impl
        if rel.get("relationship_kind") == "identifying":
            _weak_owner(m, s, rid, parts, entity_table, hints)
        if impl:
            for attr in m.attrs_of(rid):
                if attr.get("attribute_kind") in ("derived",):
                    s.column_for(impl, m.label(attr))
                    continue
                col = s.column_for(impl, m.label(attr))
                links[attr["id"]] = impl if col else None
                if col is None:
                    hints.append(_hint("missing_column", [attr["id"], rid], impl,
                                       f"{m.label(rel)} has {m.label(attr)}, but {impl} has no column for it."))

    if not in_hierarchy:
        _not_in_diagram(m, s, links, entity_table, hints)
    return {"links": [{"erd_id": k, "table": v} for k, v in links.items()], "hints": hints}


def _not_in_diagram(m, s, links, entity_table, hints):
    """Tables and plain columns of the SQL that no ERD element accounts for.
    Keys and foreign keys are exempt (surrogate ids and link columns are the
    implementation's own), and so is a table holding a multivalued attribute."""
    linked = {t for t in links.values() if t}
    for eid, ent in m.entities.items():
        for attr in m.attrs_of(eid):
            if attr.get("attribute_kind") != "multivalued":
                continue
            home = entity_table.get(eid)
            for name in s.tables:
                if name != home and s.column_for(name, m.label(attr), m.label(ent)):
                    linked.add(name)
    by_table = {}
    for erd_id, table in links.items():
        if table:
            by_table.setdefault(table, []).append(erd_id)
    for name in s.tables:
        if name not in linked:
            hints.append(_hint("not_in_diagram", [], name,
                               f"Your tables have {name}, but your ERD shows nothing it stores."))
            continue
        exempt = {c.lower() for c in s.pk(name)} | {c.lower() for fk in s.fks(name)
                                                    for c in fk.get("columns") or []}
        owners = sorted(by_table.get(name, []), key=lambda i: (i[0] not in "ER", i))
        for col in s.columns(name):
            if col.lower() in exempt or (name, col) in s.matched:
                continue
            hints.append(_hint("not_in_diagram", owners[:1], name,
                               f"{name}.{col} is in your tables, but your ERD does not show it.", col))


def _junction(s: Schema, exclude: set, needs: list) -> Optional[str]:
    """A table other than ``exclude`` with a foreign key to every table in ``needs``
    (a table repeated in ``needs`` needs that many foreign keys to it)."""
    for name in s.tables:
        if name in exclude:
            continue
        if all(len(s.fks(name, to=t)) >= needs.count(t) for t in set(needs)):
            return name
    return None


def _fk_columns(s: Schema, table: str, to: str) -> list:
    return [c for fk in s.fks(table, to=to) for c in fk.get("columns") or []]


def _relationship(m, s, rid, rel, parts, tables, hints) -> Optional[str]:
    label = m.label(rel)
    named = s.find(label)

    # Ternary and recursive: one table must reference every participant.
    if len(parts) != 2 or parts[0] == parts[1]:
        needs = tables if len(parts) != 1 else tables * 2
        impl = named if named and all(len(s.fks(named, to=t)) >= needs.count(t) for t in set(needs)) \
            else _junction(s, set(), needs)
        if impl is None and len(set(tables)) == 1 and len(s.fks(tables[0], to=tables[0])) >= 1:
            impl = tables[0]          # a 1:N recursive relationship: a self-reference
        if impl is None:
            hints.append(_hint("missing_link", [rid] + parts, None,
                               f"No table records {label}: it needs a foreign key to each of "
                               f"{', '.join(dict.fromkeys(tables))}."))
        return impl

    (a, b), (ta, tb) = parts, tables
    max_a = max_of(m.endpoint(rid, a)[0])
    max_b = max_of(m.endpoint(rid, b)[0])
    junction = named if named not in (None, ta, tb) and s.fks(named, to=ta) and s.fks(named, to=tb) \
        else _junction(s, {ta, tb}, [ta, tb])
    a_to_b, b_to_a = s.fks(ta, to=tb), s.fks(tb, to=ta)

    if max_a == "N" and max_b == "N":
        if junction:
            # What identifies one instance: both participants, plus any
            # attribute the ERD marks as a key of the relationship itself (the
            # retake fix: term as a key of Enrols). A key wider than that lets
            # the pair repeat in a way the ERD does not show.
            rel_keys = [s.column_for(junction, m.label(x)) for x in m.attrs_of(rid)
                        if x.get("attribute_kind") == "key"]
            ident = _fk_columns(s, junction, ta) + _fk_columns(s, junction, tb) + [c for c in rel_keys if c]
            if not s.covered(junction, ident):
                pair = f"{m.label(m.entities[a])}–{m.label(m.entities[b])}"
                hints.append(_hint("junction_key", [rid], junction,
                                   f"{junction} has no key, so the same {pair} pair can be stored twice."
                                   if not s.unique_sets(junction) else
                                   f"{junction}'s key lets the same {pair} pair be stored more than "
                                   f"once, which your ERD does not show."))
            # The opposite mistake: a key made of one side's columns alone lets
            # each of that side's rows appear once, which is one-to-many.
            for side, table in ((a, ta), (b, tb)):
                side_cols = {c.lower() for c in _fk_columns(s, junction, table)}
                narrow = next((u for u in s.unique_sets(junction)
                               if u and {c.lower() for c in u} <= side_cols), None)
                if narrow:
                    ent = m.label(m.entities[side])
                    hints.append(_hint("junction_too_strict", [rid, side], junction,
                                       f"{junction}'s key is {', '.join(narrow)}, so each {ent} can appear in "
                                       f"{label} only once. Your ERD says many.", narrow[0]))
            return junction
        if a_to_b or b_to_a:
            holder = ta if a_to_b else tb
            other = tb if a_to_b else ta
            hints.append(_hint("mn_as_fk", [rid], holder,
                               f"Your ERD says {label} is many-to-many, but {holder} can point at "
                               f"only one {other}."))
            return holder
    elif max_a == "1" and max_b == "N" or max_a == "N" and max_b == "1":
        one_side, many_side = (ta, tb) if max_a == "1" else (tb, ta)
        if s.fks(one_side, to=many_side) or junction:
            return junction if not s.fks(one_side, to=many_side) else one_side
        if s.fks(many_side, to=one_side):
            hints.append(_hint("fk_wrong_side", [rid], many_side,
                               f"Each {one_side} takes part in {label} at most once, so the foreign "
                               f"key belongs in {one_side}. In {many_side} it allows only one "
                               f"{one_side} per {many_side}."))
            return many_side
    elif max_a == "1" and max_b == "1":
        for holder, other, fks in ((ta, tb, a_to_b), (tb, ta, b_to_a)):
            if fks:
                if not s.covered(holder, fks[0].get("columns") or []):
                    hints.append(_hint("one_to_one_not_unique", [rid], holder,
                                       f"{label} is one-to-one, but nothing stops two {holder} rows "
                                       f"pointing at the same {other}.", (fks[0].get("columns") or [None])[0]))
                return holder
        if junction:
            return junction
    else:
        # A maximum the model does not state: any implementation is accepted.
        if junction or a_to_b or b_to_a:
            return junction or (ta if a_to_b else tb)

    hints.append(_hint("missing_link", [rid, a, b], None,
                       f"No foreign key connects {ta} and {tb}, so {label} is not recorded."))
    return None


def _weak_owner(m, s, rid, parts, entity_table, hints):
    """A weak entity's key includes its owner's: the primary key must contain
    a foreign key to the owner's table."""
    weak = [p for p in parts if (m.entities[p].get("entity_kind") == "weak")]
    owners = [p for p in parts if p not in weak]
    for w in weak:
        wt = entity_table.get(w)
        for o in owners:
            ot = entity_table.get(o)
            if not wt or not ot:
                continue
            fk_cols = _fk_columns(s, wt, ot)
            if not fk_cols or not set(fk_cols) <= set(s.pk(wt)):
                hints.append(_hint("weak_key", [w, rid], wt,
                                   f"{m.label(m.entities[w])} is identified through "
                                   f"{m.label(m.entities[o])}, so {wt}'s primary key needs a "
                                   f"foreign key to {ot}."))
