"""The implement stage: the student's SQL, built and filled with the brief's data.

No app database here: the router loads the run, calls these, and saves what
comes back. Sandbox work runs in a worker thread (asyncio.to_thread): it is
milliseconds normally, but a hostile script runs until the sandbox's time
budget, and that must not stall the event loop.
"""

import asyncio
from typing import Optional

from app.services.erd_whatif import baseline as baseline_records
from app.services.erd_whatif.classify import finalize, needs_remap
from app.services.erd_whatif.consistency import check as consistency_check
from app.services.erd_whatif.mapper import fit_to_schema, map_records, remap_errors, schema_key, scrub
from app.services.erd_whatif.replay import counts, replay
from app.services.erd_whatif.sandbox import Sandbox, results_as_dicts, schema_ok

# Mappings kept per run: the current schema plus a few recent ones, so a
# student who reverts an edit does not pay for the same mapping twice.
CACHE_KEEP = 4


def _build(schema_sql: str) -> dict:
    with Sandbox() as sb:
        statements = sb.run_script(schema_sql or "")
        return {"statements": results_as_dicts(statements), "schema_ok": schema_ok(statements),
                "state": sb.introspect()}


async def build(schema_sql: str, canonical: dict) -> dict:
    """Build the script; report statements, the resulting tables and ERD↔SQL consistency."""
    built = await asyncio.to_thread(_build, schema_sql)
    built["consistency"] = consistency_check(canonical, built["state"])
    return built


def _remember(cache: dict, key: str, purpose: str, mapping: dict) -> dict:
    cache = dict(cache or {})
    entry = dict(cache.pop(key, {}))
    entry[purpose] = mapping
    cache[key] = entry                      # most recent last
    while len(cache) > CACHE_KEEP:
        cache.pop(next(iter(cache)))
    return cache


async def place(*, brief: str, schema_sql: str, state: dict, records: list, cache: Optional[dict],
                purpose: str, llm_map=None) -> dict:
    """Map ``records`` into the schema (cached per schema and purpose), replay
    them in order, and re-map once if the mapper, not the design, caused a
    failure. Returns {run, outcomes, cache}; ``outcomes`` are final (a mapping
    error still left after the re-map is "unmapped")."""
    key = schema_key(state)
    mapping = ((cache or {}).get(key) or {}).get(purpose)
    if mapping is None:
        mapping = await map_records(brief=brief, state=state, records=records, llm=llm_map)
    mapping = scrub(fit_to_schema(mapping, state), records)
    run = await asyncio.to_thread(replay, schema_sql, [{"records": records, "mapping": mapping}])
    if needs_remap(run["outcomes"]):
        errors = remap_errors(run["outcomes"], mapping)
        mapping = await map_records(brief=brief, state=state, records=records, llm=llm_map,
                                    previous=mapping, errors=errors)
        mapping = scrub(fit_to_schema(mapping, state), records)
        run = await asyncio.to_thread(replay, schema_sql, [{"records": records, "mapping": mapping}])
    return {"run": run, "outcomes": finalize(run["outcomes"]), "cache": _remember(cache, key, purpose, mapping)}


async def load_baseline(*, brief: str, schema_sql: str, canonical: dict, records: Optional[list],
                        cache: Optional[dict], site: Optional[dict] = None, llm_generate=None,
                        llm_map=None) -> dict:
    """Fill the student's tables with the brief's records.

    Returns {result, records, cache}: ``result`` is what the UI shows (outcomes,
    counts, state, consistency, schema_ok); ``records`` and ``cache`` are to be
    saved on the run so neither LLM call repeats for the same inputs.
    """
    built = await build(schema_sql, canonical)
    if not built["schema_ok"]:
        return {"result": {**built, "outcomes": [], "counts": counts([]), "passed": False},
                "records": records, "cache": cache}

    if not records:
        records = await baseline_records.generate(brief=brief, canonical=canonical, site=site, llm=llm_generate)

    placed = await place(brief=brief, schema_sql=schema_sql, state=built["state"], records=records,
                         cache=cache, purpose="baseline", llm_map=llm_map)
    outcomes, run = placed["outcomes"], placed["run"]
    tally = counts(outcomes)
    result = {
        "schema_ok": True,
        "statements": built["statements"],
        "state": run["state"],
        "consistency": consistency_check(canonical, run["state"]),
        "outcomes": outcomes,
        "counts": tally,
        # The brief's data must fit before any change is introduced. A record
        # that could not be mapped is ours, not the student's, so it does not
        # hold them back.
        "passed": tally["real"] == 0 and tally["stored"] > 0,
    }
    return {"result": result, "records": records, "cache": placed["cache"]}
