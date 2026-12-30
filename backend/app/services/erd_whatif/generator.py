"""Write a requirement change for one student's design, and prove where it breaks.

One LLM call proposes the change, its new records and its probes (where it
expects the design to break). Nothing it claims is trusted:

  probes   checked against the design's structure (simulate.verify); the ones
           the structure does not bear out are dropped
  records  placed into the student's actual tables, together with every record
           already in them, and replayed (implement.place); what fails is what
           the database itself refused

A change that breaks nothing in either layer gets one retry, told why. If the
retry breaks nothing too, the step is kept as "Does your design already handle
this?": predicting "nothing breaks" is a correct answer and still worth asking.
"""

import json
from typing import Optional

from app.services.erd_whatif import ai, prompts
from app.services.erd_whatif.baseline import normalize
from app.services.erd_whatif.classify import REAL_OUTCOMES
from app.services.erd_whatif.implement import place
from app.services.erd_whatif.schemas import ScenarioGeneration
from app.services.erd_whatif.simulate import verify
from app.services.erd_whatif.structure import with_ids

MIN_RECORDS = 2
MAX_RECORDS = 5


def _records_for_prompt(records: list) -> list:
    return [{"summary": r.get("summary"), "facts": {f["name"]: f["value"] for f in r.get("facts") or []}}
            for r in records]


def _why_nothing_broke(rejected: list, new_outcomes: list) -> str:
    reasons = [f"{p.get('kind')} on {p.get('target_id') or p.get('relationship_id') or p.get('name')}: "
               f"{p.get('reason')}" for p in rejected][:4]
    stored = sum(1 for o in new_outcomes if o.get("outcome") == "stored")
    return (f"every one of the {stored} new records was stored by their tables"
            + (f", and the design already handles: {'; '.join(reasons)}" if reasons else "") + ".")


async def generate_change(*, brief: str, canonical: dict, schema_sql: str, state: dict,
                          prior_records: list, history: list, step_index: int, guidance: str = "",
                          cache: Optional[dict] = None, llm=None, llm_map=None,
                          min_records: int = MIN_RECORDS, max_records: int = MAX_RECORDS) -> dict:
    """Generate step ``step_index``.

    ``prior_records`` are every record already in the tables (baseline, then
    earlier steps), in order. ``history`` is the earlier steps' {title, change}.

    Returns {scenario, records, probes, rejected_probes, outcomes, all_outcomes,
    state, cache, handles_it, attempts}. ``outcomes`` covers the new records
    only; ``all_outcomes`` the full replay.
    """
    llm = llm or ai.default_llm("whatif")
    system = (prompts.SCENARIO_SYSTEM.replace("[[MIN]]", str(min_records)).replace("[[MAX]]", str(max_records))
              .replace("[[GUIDANCE]]", f"\nInstructor guidance (follow it):\n{guidance.strip()}" if guidance.strip()
                       else ""))
    base_user = (prompts.SCENARIO_USER.replace("[[BRIEF]]", brief or "")
                 .replace("[[DESIGN]]", json.dumps(with_ids(canonical), ensure_ascii=False, indent=1))
                 .replace("[[RECORDS]]", json.dumps(_records_for_prompt(prior_records), ensure_ascii=False, indent=1))
                 .replace("[[HISTORY]]", json.dumps(history, ensure_ascii=False) if history else "none"))

    retry_note, last = "", None
    for attempt in (1, 2):
        result = await ai.structured(llm, ScenarioGeneration, system, base_user.replace("[[RETRY]]", retry_note))
        data = result.model_dump() if hasattr(result, "model_dump") else result
        records = normalize(data.get("records") or [], f"s{step_index}r")[:max_records]
        kept, rejected = verify(data.get("probes") or [], canonical)
        kept = [{**p, "id": f"p{i}"} for i, p in enumerate(kept, 1)]
        # New records always need a new mapping: a retry reuses the record ids
        # (s1r1, ...), so a cached one would place the last attempt's facts.
        purpose = f"upto{step_index}"
        cache = {k: {p: m for p, m in v.items() if p != purpose} for k, v in (cache or {}).items()}
        placed = await place(brief=brief, schema_sql=schema_sql, state=state, records=prior_records + records,
                             cache=cache, purpose=f"upto{step_index}", llm_map=llm_map)
        cache = placed["cache"]
        new_ids = {r["id"] for r in records}
        new_outcomes = [o for o in placed["outcomes"] if o["record_id"] in new_ids]
        breaks = bool(kept) or any(o["outcome"] in REAL_OUTCOMES for o in new_outcomes)
        last = {
            "scenario": {"title": str(data.get("title") or "").strip(),
                         "change": str(data.get("change") or "").strip(),
                         "narrative": str(data.get("narrative") or "").strip(),
                         "handles_it": not breaks},
            "records": records,
            "probes": kept,
            "rejected_probes": rejected,
            "outcomes": new_outcomes,
            "all_outcomes": placed["outcomes"],
            "state": placed["run"]["state"],
            "cache": cache,
            "handles_it": not breaks,
            "attempts": attempt,
        }
        if breaks or not records:
            break
        retry_note = prompts.SCENARIO_RETRY.replace("[[WHY]]", _why_nothing_broke(rejected, new_outcomes))
    return last
