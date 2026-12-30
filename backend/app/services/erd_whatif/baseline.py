"""Records the ORIGINAL brief allows: the data a student's tables must hold
before any change is introduced. One LLM call, once per run.

They are the floor every later replay stands on. A schema that rejects one of
them rejects data the brief itself describes, which is worth showing before any
What-If begins, and a schema that cannot hold the brief's data cannot meaningfully
be tested against a change to it.
"""

import json

from app.services.erd_whatif import prompts
from app.services.erd_whatif import ai
from app.services.erd_whatif.schemas import RecordSet
from app.services.erd_whatif.structure import summary

MIN_RECORDS = 6
MAX_RECORDS = 10


def normalize(records: list, prefix: str) -> list:
    """Unique, sequential ids (b1, b2, ...), at least one fact each."""
    out = []
    for r in records or []:
        facts = [{"name": str(f.get("name") or "").strip(), "value": str(f.get("value") or "").strip()}
                 for f in r.get("facts") or []]
        facts = [f for f in facts if f["name"]]
        if not facts:
            continue
        out.append({"id": f"{prefix}{len(out) + 1}", "summary": str(r.get("summary") or "").strip(),
                    "facts": facts})
    return out


async def generate(*, brief: str, canonical: dict, llm=None) -> list:
    llm = llm or ai.default_llm("whatif")
    system = prompts.BASELINE_SYSTEM.replace("[[MIN]]", str(MIN_RECORDS)).replace("[[MAX]]", str(MAX_RECORDS))
    user = prompts.BASELINE_USER.replace("[[BRIEF]]", brief or "") \
        .replace("[[DESIGN]]", json.dumps(summary(canonical or {}), ensure_ascii=False, indent=1))
    result = await ai.structured(llm, RecordSet, system, user)
    data = result.model_dump() if hasattr(result, "model_dump") else result
    return normalize(data.get("records") or [], "b")[:MAX_RECORDS]
