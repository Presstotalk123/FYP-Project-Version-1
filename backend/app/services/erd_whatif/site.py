"""The live site: the student's tables, shown as the public website they power.

A What-If season is a run of events (headlines). Each one is written into the
student's tables, and the site shows what the tables now hold: a player page
lists the facts the database kept about that player. A fact the database
refused, or had nowhere to keep, is missing from the page, and that gap is an
incident the student has to fix. Whether an incident is fixed is decided by
running the records again, never by a model reading the diagram.

THE SITE SPEC (one LLM call per run, from the brief alone)
{name, tagline, accent, slug, pages: [{type, label, title_fact}]}: the page types
are domain words ("Player", "Club"), never table names, so the same site works
for every schema the student tries. Records say which pages they appear on
(``about``); a record without that (one written before the site existed) is
placed by its facts: a fact named like a page's title fact names the page.

RENDERING (pure)
Entries show the values of the rows the database stored for the record, so the
site really is the tables: a value the mapper had to assume is marked, and a
fact with nowhere to go appears as a gap. In an audit season the injected bad
rows are rendered exactly like real ones until the student has looked for them,
and every entry carries the live row keys it came from, so picking an entry on
the site is picking its rows.
"""

import json
import re
from typing import Optional

from app.services.erd_whatif import ai, prompts
from app.services.erd_whatif.baseline import from_facts
from app.services.erd_whatif.schemas import SiteSpec

DEFAULT_ACCENT = "#2a78d6"
MAX_CHIPS = 8
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

GLITCH = {
    "key_collision": "Not saved: it clashes with an entry already there",
    "not_null": "Not saved: {cols} cannot be left empty",
    "fk": "Not saved: it refers to something that is not there",
    "check": "Not saved: a rule refused it",
    "unstorable": "Nowhere to keep {facts}",
}
SKIPPED = ("unmapped", "mapping_error", "timeout")
INJECTION_LABEL = {
    "workaround_key": "An entry bent to fit",
    "overwritten_history": "An older value was overwritten",
    "stuffed_field": "Two facts squeezed into one value",
    "duplicate_entity": "Listed twice",
    "invalid_value": "A value that cannot be right",
    "orphan": "Refers to something that is gone",
}


def _norm(text) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())


def _humanize(column: str) -> str:
    words = re.sub(r"[_\s]+", " ", str(column)).strip()
    return words[:1].upper() + words[1:].lower() if words else str(column)


# ---- the spec

def fallback_site(records: Optional[list] = None) -> dict:
    """A site with no LLM: one page type per fact name that several records share."""
    counts = {}
    for r in records or []:
        for f in r.get("facts") or []:
            counts.setdefault(f["name"], set()).add(f["value"])
    shared = sorted((n for n, values in counts.items() if len(values) > 1),
                    key=lambda n: -len(counts[n]))[:3]
    pages = [{"type": n.title(), "label": f"{n.title()}s", "title_fact": n} for n in shared]
    return {"name": "The live site", "tagline": "Everything your tables hold", "accent": DEFAULT_ACCENT,
            "slug": "site", "pages": pages}


def clean_site(data: dict, records: Optional[list] = None) -> dict:
    pages, seen = [], set()
    for p in (data or {}).get("pages") or []:
        t = str(p.get("type") or "").strip()
        fact = str(p.get("title_fact") or "").strip()
        if not t or not fact or _norm(t) in seen:
            continue
        seen.add(_norm(t))
        pages.append({"type": t, "label": str(p.get("label") or f"{t}s").strip(), "title_fact": fact})
    if not pages:
        return fallback_site(records)
    accent = str(data.get("accent") or "").strip()
    slug = re.sub(r"[^a-z0-9-]+", "", str(data.get("slug") or "").lower())[:20] or "site"
    return {"name": str(data.get("name") or "The live site").strip()[:40],
            "tagline": str(data.get("tagline") or "").strip()[:80],
            "accent": accent if _HEX.match(accent) else DEFAULT_ACCENT,
            "slug": slug, "pages": pages[:4]}


async def generate_site(*, brief: str, records: Optional[list] = None, llm=None) -> dict:
    """The site for a run. Never raises: a failed call gives the fallback site."""
    try:
        llm = llm or ai.default_llm("whatif")
        out = await ai.structured(llm, SiteSpec, prompts.SITE_SYSTEM, prompts.SITE_USER.replace("[[BRIEF]]", brief or ""))
        data = out.model_dump() if hasattr(out, "model_dump") else out
        return clean_site(data, records)
    except Exception:
        return fallback_site(records)


# ---- placing records on pages

def attribute(record: dict, site: dict) -> list:
    """[(page type, key)] the record appears on, from its ``about`` or its facts."""
    types = {_norm(p["type"]): p["type"] for p in site.get("pages") or []}
    out = []
    for a in record.get("about") or []:
        t = types.get(_norm(a.get("page")))
        if t and str(a.get("key") or "").strip():
            out.append((t, str(a["key"]).strip()))
    if not out:
        for p in site.get("pages") or []:
            names = {_norm(p["title_fact"]), _norm(p["type"])}
            for f in record.get("facts") or []:
                if _norm(f["name"]) in names and f["value"]:
                    out.append((p["type"], f["value"]))
                    break
    seen, unique = set(), []
    for t, k in out:
        if (t, _norm(k)) not in seen:
            seen.add((t, _norm(k)))
            unique.append((t, k))
    return unique


def _injection_pages(inj: dict, site: dict, known: dict) -> list:
    """Where a bad row shows: where the fact it stood for would, else on the page
    of a thing its values name, else on a page of its own."""
    if inj.get("truth"):
        pages = attribute(inj["truth"], site)
        if pages:
            return pages
    for row in inj.get("rows") or []:
        for v in (row.get("values") or {}).values():
            hit = known.get(_norm(v))
            if hit:
                return [hit]
    pages = site.get("pages") or []
    if not pages:
        return []
    table = _norm((inj.get("rows") or [{}])[0].get("table"))
    page = next((p for p in pages if _norm(p["type"]) in table or table in _norm(p["label"])), pages[0])
    marker = next((m for m in inj.get("markers") or [] if str(m).strip()), "?")
    return [(page["type"], str(marker))]


def display_name(record: dict, page_type: str, key: str) -> Optional[str]:
    """A page keyed by a number ("1001") is titled by the name the record gives
    it ("Diego Marín"), when the record is about that thing and has one."""
    if not str(key).strip().isdigit():
        return None
    if not any(f["value"] == key for f in record.get("facts") or []):
        return None
    names = {"name", "fullname", _norm(page_type) + "name"}
    return next((f["value"] for f in record.get("facts") or [] if _norm(f["name"]) in names and f["value"]), None)


# ---- what an entry shows

def _surrogate(column: str, value) -> bool:
    """A numeric id ("student_id": 2): the tables' own bookkeeping, which a
    public page would not show. A code that means something ("CS101") stays."""
    c = str(column).lower()
    return (c == "id" or c.endswith("_id") or c.endswith("id") and len(c) > 2) and str(value).strip().isdigit()


def _chips(rows: list, assumed: list) -> list:
    assumed_set = {_norm(a) for a in assumed or []}
    out, seen = [], set()
    for row in rows or []:
        for col, v in (row.get("values") or {}).items():
            if v is None or str(v).strip() == "" or _surrogate(col, v):
                continue
            key = (_norm(col), str(v))
            if key in seen:
                continue
            seen.add(key)
            out.append({"label": _humanize(col), "value": str(v),
                        "assumed": _norm(f"{row.get('table')}.{col}") in assumed_set})
    return out[:MAX_CHIPS]


def _fact_chips(record: dict, skip: list = ()) -> list:
    skip_set = {_norm(s) for s in skip}
    return [{"label": _humanize(f["name"]), "value": f["value"], "assumed": False}
            for f in record.get("facts") or [] if f["value"] and _norm(f["name"]) not in skip_set][:MAX_CHIPS]


def status_of(outcome: Optional[dict]) -> tuple:
    """(status, kind, label) for one record's outcome."""
    if outcome is None:
        return "pending", None, ""
    kind = outcome.get("outcome")
    if kind == "stored":
        return "shown", None, ""
    if kind in SKIPPED:
        return "skipped", kind, "Akela could not place this one; it does not count"
    facts = ", ".join(outcome.get("unstorable_facts") or []) or "part of it"
    cols = ", ".join(outcome.get("columns") or []) or "a value"
    label = GLITCH.get(kind, "Not saved").format(facts=facts, cols=cols)
    return ("partial" if kind == "unstorable" else "missing"), kind, label


def _live_keys(live: Optional[dict], rows: list) -> list:
    """The live row keys of ``rows``: the live row whose values all match."""
    if not live:
        return []
    tables = {t["name"].lower(): t for t in live.get("tables") or []}
    out = []
    for row in rows or []:
        t = tables.get(str(row.get("table", "")).lower())
        if not t:
            continue
        vals = {k: v for k, v in (row.get("values") or {}).items() if v is not None}
        for r in t.get("rows") or []:
            if all(str(r.get(k)) == str(v) for k, v in vals.items()):
                out.append({"table": t["name"], "row_key": str(r.get("__rowid__", json.dumps(r, sort_keys=True,
                                                                                               default=str)))})
                break
    return out


def _anchors(outcome: dict, links: Optional[list]) -> dict:
    table = outcome.get("table") or next((r.get("table") for r in reversed(outcome.get("rows") or [])
                                          if r.get("table")), None)
    erd_ids = [lk["erd_id"] for lk in links or []
               if table and str(lk.get("table") or "").lower() == table.lower() and lk["erd_id"][:1] in "ER"]
    return {"table": table, "columns": list(outcome.get("columns") or []), "erd_ids": erd_ids[:3],
            "facts": list(outcome.get("unstorable_facts") or [])}


def render(site: dict, records: list, outcomes: list, *, season_ids=(), revealed=None, mapping=None,
           injections=None, reveal_injections: bool = False, cleaned=(), found=None, live=None,
           links=None, show_headlines: bool = True) -> dict:
    """The site as the tables now stand.

    records      every record in play, in order (the brief's, earlier seasons', this season's)
    outcomes     a replay's outcome per record (classify), with the rows it tried
    season_ids   this season's record ids; ``revealed`` (a set, or None for all) are
                 the ones already played: the rest are pending, nothing about them shown
    mapping      the mapper's entries, for values it had to assume
    injections   an audit season's bad rows, shown like real entries until
                 ``reveal_injections``; ``cleaned`` are the ids the clean-up removed
    found        after a migration: {record_id: bool}, whether a verified readback
                 still finds the record (the rows were reshaped, so facts are shown)
    live         the live tables (dirty.live_view), for row keys
    links        consistency links, to anchor incidents on the diagram

    Returns {site, pages, incidents, stability, counts}.
    """
    site = site or fallback_site(records)
    by_outcome = {o.get("record_id"): o for o in outcomes or []}
    season = set(season_ids or ())
    mapping = mapping or {}
    pages = {p["type"]: {"type": p["type"], "label": p["label"], "instances": {}} for p in site.get("pages") or []}
    known = {}
    incidents, shown_ids, open_ids = [], set(), set()

    def instance(page_type: str, key: str, record: Optional[dict] = None) -> dict:
        page = pages[page_type]
        inst = page["instances"].get(_norm(key))
        if inst is None:
            inst = {"key": key, "title": key, "entries": [], "open": 0}
            page["instances"][_norm(key)] = inst
            known.setdefault(_norm(key), (page_type, key))
        if record is not None and inst["title"] == key:
            name = display_name(record, page_type, key)
            if name:
                inst["title"] = name
                known.setdefault(_norm(name), (page_type, key))
        return inst

    for r in records or []:
        for t, k in attribute(r, site):
            instance(t, k, r)

    for r in records or []:
        rid = r["id"]
        pending = rid in season and revealed is not None and rid not in revealed
        outcome = None if pending else by_outcome.get(rid)
        entry_map = mapping.get(rid) or {}
        if found is not None and rid in found:
            status, kind, label = ("shown", None, "") if found[rid] else \
                ("lost", "lost", "Lost in the migration: the tables no longer hold this")
            chips = _fact_chips(r)
        else:
            status, kind, label = status_of(outcome) if not pending else ("pending", None, "")
            if status == "shown":
                chips = _chips((outcome or {}).get("rows") or [], entry_map.get("assumed"))
            elif status == "partial":
                chips = _chips((outcome or {}).get("rows") or [], entry_map.get("assumed"))
            else:
                chips = _fact_chips(r) if status != "pending" else []
        if outcome is None and not pending and found is None:
            status, kind, label = "pending", None, ""
        gaps = list((outcome or {}).get("unstorable_facts") or []) if status == "partial" else []
        for t, k in attribute(r, site):
            inst = instance(t, k)
            inst["entries"].append({
                "id": f"{rid}@{_norm(t)}:{_norm(k)}", "record_id": rid,
                "headline": (r.get("headline") or r.get("summary") or "") if show_headlines else "",
                "status": status, "kind": kind, "label": label, "chips": chips, "gaps": gaps,
                "season": rid in season,
                "rows": _live_keys(live, (outcome or {}).get("rows") or (entry_map.get("rows") or [])),
            })
            if status in ("missing", "partial", "lost"):
                inst["open"] += 1
        if status == "shown":
            shown_ids.add(rid)
        elif status in ("missing", "partial", "lost"):
            open_ids.add(rid)
            incidents.append({
                "id": rid, "record_id": rid, "headline": r.get("headline") or r.get("summary") or "",
                "complaint": r.get("complaint") or "", "kind": kind, "label": label,
                "season": rid in season,
                "pages": [{"type": t, "key": k} for t, k in attribute(r, site)],
                "anchors": _anchors(outcome or {}, links) if outcome else {"table": None, "columns": [],
                                                                            "erd_ids": [], "facts": []},
                "conflicts_with": ((outcome or {}).get("conflicts_with") or {}).get("record_id"),
            })

    for inj in injections or []:
        if inj.get("id") in set(cleaned or ()) or inj.get("rejected"):
            continue
        rows = [{"table": rk["table"], "row_key": str(rk["key"])} for rk in inj.get("row_keys") or []]
        for t, k in _injection_pages(inj, site, known):
            inst = instance(t, k)
            inst["entries"].append({
                "id": f"row:{(rows or [{'table': '', 'row_key': inj.get('id')}])[0]['table']}:"
                      f"{(rows or [{'row_key': inj.get('id')}])[0]['row_key']}",
                "record_id": None, "headline": "",
                "status": "glitch" if reveal_injections else "shown",
                "kind": inj.get("kind") if reveal_injections else None,
                "label": INJECTION_LABEL.get(inj.get("kind"), "Bad data") if reveal_injections else "",
                "chips": _chips(inj.get("rows") or [], []), "gaps": [], "season": True, "rows": rows,
                "injection_id": inj.get("id") if reveal_injections else None,
            })
            if reveal_injections:
                inst["open"] += 1
        if reveal_injections:
            open_ids.add(f"inj:{inj.get('id')}")
            incidents.append({
                "id": f"inj:{inj.get('id')}", "record_id": None, "headline": INJECTION_LABEL.get(inj.get("kind"), ""),
                "complaint": "", "kind": inj.get("kind"), "label": INJECTION_LABEL.get(inj.get("kind"), "Bad data"),
                "season": True, "pages": [{"type": t, "key": k} for t, k in _injection_pages(inj, site, known)],
                "anchors": {"table": (inj.get("rows") or [{}])[0].get("table"), "columns": [], "erd_ids": [],
                            "facts": []},
                "conflicts_with": None,
            })

    out_pages = []
    for p in site.get("pages") or []:
        page = pages[p["type"]]
        insts = sorted(page["instances"].values(), key=lambda i: str(i["title"]).lower())
        for inst in insts:
            if not show_headlines:
                # Before Find, real and bad entries must not differ by their order.
                inst["entries"].sort(key=lambda e: json.dumps(e["chips"], sort_keys=True))
        out_pages.append({"type": page["type"], "label": page["label"], "instances": insts,
                          "open": sum(i["open"] for i in insts)})
    total = len(shown_ids) + len(open_ids)
    return {
        "site": {k: site.get(k) for k in ("name", "tagline", "accent", "slug")},
        "pages": out_pages,
        "incidents": sorted(incidents, key=lambda i: (not i["season"], str(i["id"]))),
        "stability": round(100 * len(shown_ids) / total) if total else 100,
        "counts": {"shown": len(shown_ids), "open": len(open_ids),
                   "pending": sum(1 for r in records or [] if r["id"] in season and revealed is not None
                                  and r["id"] not in revealed)},
    }


def headline_of(record: dict) -> str:
    return record.get("headline") or record.get("summary") or from_facts(record.get("facts") or [])
