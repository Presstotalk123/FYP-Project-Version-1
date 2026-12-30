"""Dirty-data steps: generate the bad rows, and judge a clean-up + migration.

Generation: one LLM call proposes the injections; dirty.verify_injections keeps
only those the current schema really accepts and whose markers never appear in
clean data. Fewer than two kept after one retry and the step is not a dirty-data
step at all (the caller writes an ordinary change instead).

A dry run rebuilds the live database (the run's records with the injections
interleaved, the same every time), runs the student's clean-up and migration on
it, and reports what the rows did. The migrate dry run then answers four
questions:

  cleaned     no injected row survives in its corrupt form (dirty.corruption_left)
  preserved   every real fact is still readable (verified readbacks, below)
  re-entered  the facts the bad rows stood for, where the clean-up removed them,
              fit the new tables (placed and replayed like any record)
  links       no foreign key points nowhere

VERIFIED READBACKS
"Is the fact still there?" cannot be answered by comparing rows: a migration
reshapes tables and renumbers ids. So the mapper places every true record into a
REFERENCE database built from the student's final schema, an LLM writes one
SELECT per record, and a lookup counts only if it finds its record in that
reference. A lookup that cannot find its own record there is the LLM's mistake,
and that record is left unjudged rather than reported lost.

Each sandbox has one time budget, so no database is held open across an LLM
call: phase 1 runs the scripts and reads the final schema; the LLM work happens;
phase 2 rebuilds the same live database (deterministic) and checks it.
"""

import asyncio
import json
from dataclasses import asdict
from typing import Optional

from app.services.erd_whatif import ai, prompts
from app.services.erd_whatif import dirty
from app.services.erd_whatif.baseline import normalize, pages_for_prompt
from app.services.erd_whatif.classify import REAL_OUTCOMES, classify
from app.services.erd_whatif.consistency import check as consistency_check
from app.services.erd_whatif.implement import _remember, place
from app.services.erd_whatif.mapper import _typed, schema_digest, schema_key
from app.services.erd_whatif.replay import counts
from app.services.erd_whatif.sandbox import Sandbox, results_as_dicts
from app.services.erd_whatif.schemas import MigrationGeneration, ReadbackSet
from app.services.erd_whatif.structure import from_xml, with_ids

MIN_INJECTIONS = 2
MAX_INJECTIONS = 4


def _records_for_prompt(records: list) -> list:
    return [{"summary": r.get("summary"), "facts": {f["name"]: f["value"] for f in r.get("facts") or []}}
            for r in records]


def _injections(data: dict, step_index: int) -> list:
    out = []
    for i, inj in enumerate(data.get("injections") or [], 1):
        rows = [{"table": r.get("table"), "values": {v["column"]: _typed(v) for v in r.get("values") or []
                                                     if v.get("column")}}
                for r in inj.get("rows") or [] if r.get("table")]
        truth_list = normalize([inj["truth"]], "t") if inj.get("truth") else []
        truth_rec = {**truth_list[0], "id": f"s{step_index}t{i}"} if truth_list else None
        out.append({"id": f"i{i}", "kind": inj.get("kind"), "rows": rows,
                    "markers": [str(m) for m in inj.get("markers") or [] if str(m).strip()],
                    "truth": truth_rec, "explanation": inj.get("explanation", "")})
    return out


async def generate_migration(*, brief: str, canonical: dict, schema_sql: str, state: dict, prior_records: list,
                             history: list, step_index: int, guidance: str = "", cache: Optional[dict] = None,
                             llm=None, llm_map=None, site: Optional[dict] = None,
                             earlier_probes: Optional[list] = None) -> Optional[dict]:
    """A dirty-data step, or None when not enough bad rows could be verified.
    ``site`` gives the page types the true records go on; ``earlier_probes``
    is accepted for the same call shape as generator.generate_change."""
    llm = llm or ai.default_llm("whatif")
    placed = await place(brief=brief, schema_sql=schema_sql, state=state, records=prior_records, cache=cache,
                         purpose=f"upto{step_index - 1}", llm_map=llm_map)
    cache = placed["cache"]
    mapping = cache[schema_key(state)][f"upto{step_index - 1}"]

    system = (prompts.MIGRATION_SYSTEM.replace("[[MIN]]", str(MIN_INJECTIONS))
              .replace("[[MAX]]", str(MAX_INJECTIONS))
              .replace("[[GUIDANCE]]", f"\nInstructor guidance (follow it):\n{guidance.strip()}" if guidance.strip()
                       else "")
              + prompts.SITE_RECORD_RULES.replace("Each record is", "Each truth record is"))
    base_user = (prompts.MIGRATION_USER.replace("[[BRIEF]]", brief or "")
                 .replace("[[DESIGN]]", json.dumps(with_ids(canonical), ensure_ascii=False, indent=1))
                 .replace("[[TABLES]]", json.dumps(schema_digest(state), ensure_ascii=False, indent=1))
                 .replace("[[RECORDS]]", json.dumps(_records_for_prompt(prior_records), ensure_ascii=False, indent=1))
                 .replace("[[HISTORY]]", json.dumps(history, ensure_ascii=False) if history else "none")
                 + prompts.PAGES_USER.replace("[[PAGES]]", pages_for_prompt(site)))
    retry, result = "", None
    for attempt in (1, 2):
        out = await ai.structured(llm, MigrationGeneration, system, base_user.replace("[[RETRY]]", retry))
        data = out.model_dump() if hasattr(out, "model_dump") else out
        injections = _injections(data, step_index)[:MAX_INJECTIONS]
        kept, rejected = await asyncio.to_thread(dirty.verify_injections, schema_sql, prior_records, mapping,
                                                 injections, step_index)
        result = {"data": data, "kept": kept, "rejected": rejected, "attempts": attempt}
        if len(kept) >= MIN_INJECTIONS:
            break
        retry = prompts.MIGRATION_RETRY.replace(
            "[[WHY]]", "; ".join(f"{r.get('kind')} in {r.get('table')}: {r.get('reason')}" for r in rejected)[:800])
    if len(result["kept"]) < MIN_INJECTIONS:
        return None

    kept = result["kept"]
    sb, placed_rows = await asyncio.to_thread(dirty.build_live, schema_sql, prior_records, mapping, kept, step_index)
    try:
        live = await asyncio.to_thread(dirty.live_view, sb)
        state_live = await asyncio.to_thread(sb.introspect)
    finally:
        sb.close()
    injections = [p for p in placed_rows if "rejected" not in p]
    data = result["data"]
    return {
        "scenario": {"title": str(data.get("title") or "").strip(), "change": str(data.get("change") or "").strip(),
                     "narrative": str(data.get("narrative") or "").strip(), "handles_it": False},
        "injections": injections,
        "rejected_injections": result["rejected"],
        "truths": [i["truth"] for i in injections if i.get("truth")],
        "live": live,
        "state": state_live,
        "cache": cache,
        "attempts": result["attempts"],
    }


# ---- dry runs

def _phase(schema_sql, prior_records, mapping, injections, step_index, clean_sql, migrate_sql):
    """Build the live database, run the scripts, and read what happened."""
    sb, _ = dirty.build_live(schema_sql, prior_records, mapping, injections, step_index)
    try:
        before = dirty.snapshot(sb)
        scripts = dirty.run_scripts(sb, clean_sql, migrate_sql)
        after = dirty.snapshot(sb)
        return {
            "scripts": {k: results_as_dicts(v) for k, v in scripts.items()},
            "ok": dirty.scripts_ok(scripts),
            "diff": dirty.row_diff(before, after),
            "left": dirty.corruption_left(sb, injections),
            "live": dirty.live_view(sb),
            "ddl": dirty.final_ddl(sb),
            "state": sb.introspect(),
            "fk": sb.foreign_key_violations(),
        }
    finally:
        sb.close()


def _touched(diff: dict, injections: list) -> tuple:
    """(injections whose row the scripts removed or changed, real rows deleted per table)."""
    touched = []
    inj_keys = {(rk["table"].lower(), str(rk["key"])) for i in injections for rk in i.get("row_keys") or []}
    real_deleted = {}
    for table, d in diff["tables"].items():
        changed = set(d["deleted"]) | {u["key"] for u in d["updated"]}
        for i in injections:
            if i["id"] not in touched and any(rk["table"].lower() == table.lower() and str(rk["key"]) in changed
                                              for rk in i.get("row_keys") or []):
                touched.append(i["id"])
        real = [k for k in d["deleted"] if (table.lower(), str(k)) not in inj_keys]
        if real:
            real_deleted[table] = len(real)
    return touched, real_deleted


async def write_readbacks(*, state: dict, records: list, expected: dict, llm=None) -> dict:
    llm = llm or ai.default_llm("whatif_readback")
    recs = [{"record_id": r["id"], "values": expected.get(r["id"], [])} for r in records if expected.get(r["id"])]
    if not recs:
        return {}
    user = (prompts.READBACK_USER.replace("[[TABLES]]", json.dumps(schema_digest(state), ensure_ascii=False, indent=1))
            .replace("[[RECORDS]]", json.dumps(recs, ensure_ascii=False, indent=1)))
    out = await ai.structured(llm, ReadbackSet, prompts.READBACK_SYSTEM, user)
    data = out.model_dump() if hasattr(out, "model_dump") else out
    return {r["record_id"]: r["sql"] for r in data.get("readbacks") or [] if r.get("record_id") and r.get("sql")}


def _expected(record: dict, entry: Optional[dict]) -> list:
    skip = set((entry or {}).get("unstorable_facts") or [])
    return [f["value"] for f in record.get("facts") or [] if f["name"] not in skip and str(f["value"]).strip()]


def _check(ddl, schema_sql, prior_records, prior_mapping, injections, step_index, clean_sql, migrate_sql,
           truth_records, truth_mapping, readbacks, expected, tray_ids):
    """Phase 2: verify readbacks on the reference, then judge the migrated database."""
    with Sandbox() as ref:
        ref.run_script(ddl)
        for r in truth_records:
            dirty.insert_record_rows(ref, r["id"], (truth_mapping.get(r["id"]) or {}).get("rows") or [])
        valid = {rid: sql for rid, sql in readbacks.items()
                 if dirty.readback_finds(ref, sql, expected.get(rid, []))}

    sb, _ = dirty.build_live(schema_sql, prior_records, prior_mapping, injections, step_index)
    try:
        dirty.run_scripts(sb, clean_sql, migrate_sql)
        before_reentry = {rid: dirty.readback_finds(sb, sql, expected.get(rid, [])) for rid, sql in valid.items()}
        reentry = []
        for rid in tray_ids:
            if before_reentry.get(rid):
                continue                    # the migration already carried it across
            entry = truth_mapping.get(rid) or {}
            # A parent the fact needs may already be there (the bad row's own
            # student survives the clean-up): the same fact twice, not a clash.
            rows = [r for r in entry.get("rows") or [] if sb.find_row(r["table"], r["values"]) is None]
            res = sb.insert_record(rid, rows) if rows else None
            outcome = classify(asdict(res) if res else {"record_id": rid, "stored": True}, entry)
            outcome["rows"] = entry.get("rows") or []
            reentry.append(outcome)
        found = {rid: dirty.readback_finds(sb, sql, expected.get(rid, [])) for rid, sql in valid.items()}
        return {
            "valid_readbacks": sorted(valid),
            "found": found,
            "reentry": reentry,
            "left": dirty.corruption_left(sb, injections),
            "fk": sb.foreign_key_violations(),
            "state": sb.introspect(),
        }
    finally:
        sb.close()


async def dry_run(*, brief: str, schema_sql: str, prior_records: list, injections: list, step_index: int,
                  clean_sql: str, migrate_sql: str = "", stage: str = "clean", xml: Optional[str] = None,
                  fallback_canonical: Optional[dict] = None, cache: Optional[dict] = None,
                  llm_map=None, llm_readback=None) -> dict:
    """Run the student's scripts on the live database. ``stage`` "clean" stops after
    the clean-up; "migrate" runs both and checks the result. Returns {result, cache}."""
    with Sandbox() as probe:
        probe.run_script(schema_sql)
        state_before = probe.introspect()
    placed = await place(brief=brief, schema_sql=schema_sql, state=state_before, records=prior_records,
                         cache=cache, purpose=f"upto{step_index - 1}", llm_map=llm_map)
    cache = placed["cache"]
    prior_mapping = cache[schema_key(state_before)][f"upto{step_index - 1}"]

    phase = await asyncio.to_thread(_phase, schema_sql, prior_records, prior_mapping, injections, step_index,
                                    clean_sql, migrate_sql if stage == "migrate" else "")
    touched, real_deleted = _touched(phase["diff"], injections)
    tray = sorted((i["truth"] for i in injections if i["id"] in touched and i.get("truth")), key=lambda t: t["id"])
    result = {
        "stage": stage,
        "scripts": phase["scripts"],
        "scripts_ok": phase["ok"],
        "diff": phase["diff"],
        "live": phase["live"],
        "cleaned": not phase["left"],
        "left": [{"kind": x["kind"], "where": x["where"]} for x in phase["left"]],
        "left_ids": [x["id"] for x in phase["left"]],
        "real_deleted": real_deleted,
        "tray": tray,
    }
    if stage != "migrate" or not phase["ok"]:
        return {"result": result, "cache": cache}

    # Phase "LLM": where the true records go in the final schema, and how to read them back.
    final_state = phase["state"]
    truth_records = list(prior_records) + [i["truth"] for i in injections if i.get("truth")]
    ref = await place(brief=brief, schema_sql=phase["ddl"], state=final_state, records=truth_records,
                      cache=cache, purpose=f"truth{step_index}", llm_map=llm_map)
    cache = ref["cache"]
    key = schema_key(final_state)
    truth_mapping = cache[key][f"truth{step_index}"]
    expected = {r["id"]: _expected(r, truth_mapping.get(r["id"])) for r in truth_records}
    readbacks = (cache.get(key) or {}).get(f"readback{step_index}")
    if readbacks is None:
        readbacks = await write_readbacks(state=final_state, records=truth_records, expected=expected,
                                          llm=llm_readback)
        cache = _remember(cache, key, f"readback{step_index}", readbacks)

    tray_ids = [t["id"] for t in tray]
    checked = await asyncio.to_thread(_check, phase["ddl"], schema_sql, prior_records, prior_mapping, injections,
                                      step_index, clean_sql, migrate_sql, truth_records, truth_mapping, readbacks,
                                      expected, tray_ids)
    prior_ids = {r["id"] for r in prior_records}
    lost = [rid for rid in checked["valid_readbacks"] if rid in prior_ids and not checked["found"].get(rid)]
    truth_missing = [i["truth"]["id"] for i in injections if i.get("truth")
                     and i["truth"]["id"] in checked["valid_readbacks"] and not checked["found"].get(i["truth"]["id"])]
    reentry = checked["reentry"]
    unstorable = [t for t in truth_records if (truth_mapping.get(t["id"]) or {}).get("unstorable_facts")]
    canonical = fallback_canonical or {}
    erd_error = None
    if xml and xml.strip():
        try:
            canonical = from_xml(xml)
        except ValueError as exc:
            erd_error = str(exc)
    result.update({
        "ddl": phase["ddl"],
        "state": checked["state"],
        "consistency": consistency_check(canonical, checked["state"]),
        "canonical": canonical,
        "xml_error": erd_error,
        "reentry": reentry,
        "reentry_counts": counts(reentry),
        "lost": lost,
        "truth_missing": truth_missing,
        "unstorable": [{"record_id": t["id"], "facts": truth_mapping[t["id"]]["unstorable_facts"]} for t in unstorable],
        "unjudged": len(truth_records) - len(checked["valid_readbacks"]),
        # Per record, whether its verified readback still finds it (unjudged ones
        # are left out): the live site shows a lost fact as a gap.
        "found": {rid: bool(checked["found"].get(rid)) for rid in checked["valid_readbacks"]},
        "checks": {
            "cleaned": not checked["left"],
            "preserved": not lost,
            "reentered": not truth_missing and not unstorable
                         and not any(o["outcome"] in REAL_OUTCOMES for o in reentry),
            "links": not checked["fk"],
        },
    })
    result["cleaned"] = result["checks"]["cleaned"]
    result["left"] = [{"kind": x["kind"], "where": x["where"]} for x in checked["left"]]
    result["left_ids"] = [x["id"] for x in checked["left"]]
    result["passed"] = all(result["checks"].values())
    return {"result": result, "cache": cache}
