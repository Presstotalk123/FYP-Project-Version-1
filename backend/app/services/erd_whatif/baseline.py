"""Records the ORIGINAL brief allows: the data a student's tables must hold
before any change is introduced. One LLM call, once per run.

They are the floor every later replay stands on. A schema that rejects one of
them rejects data the brief itself describes, which is worth showing before any
What-If begins, and a schema that cannot hold the brief's data cannot meaningfully
be tested against a change to it.
"""

import json
import re

from app.services.erd_whatif import prompts
from app.services.erd_whatif import ai
from app.services.erd_whatif.schemas import RecordSet
from app.services.erd_whatif.structure import summary

MIN_RECORDS = 6
MAX_RECORDS = 10


_NUMBER = re.compile(r"\d+")


def is_remark(value: str) -> bool:
    """A sentence about the data ("the team has more than one player"), not a
    value. The prompts forbid these; this makes sure, because a remark stored as
    a fact would be shown as data the student's tables lost."""
    words = value.split()
    return len(words) > 6 or (len(words) >= 4 and value.rstrip().endswith("."))


def honest(text: str, facts: list) -> bool:
    """Every number in ``text`` is one of the facts' values (or inside one).
    A headline that says "in 2012" when no fact holds 2012 shows the student a
    value their tables were never given."""
    values = " ".join(f["value"] for f in facts)
    return all(n in values for n in _NUMBER.findall(text or ""))


def from_facts(facts: list) -> str:
    return ", ".join(f["value"] for f in facts if f["value"])[:140]


def normalize(records: list, prefix: str) -> list:
    """Unique, sequential ids (b1, b2, ...), at least one fact each, no remarks
    as facts, and a summary and headline that state only the facts' values."""
    out = []
    for r in records or []:
        facts = [{"name": str(f.get("name") or "").strip(), "value": str(f.get("value") or "").strip()}
                 for f in r.get("facts") or []]
        facts = [f for f in facts if f["name"] and not is_remark(f["value"])]
        if not facts:
            continue
        summary = str(r.get("summary") or "").strip()
        if not summary or not honest(summary, facts):
            summary = from_facts(facts)
        headline = str(r.get("headline") or "").strip()
        if not headline or not honest(headline, facts):
            headline = summary
        about = [{"page": str(a.get("page") or "").strip(), "key": str(a.get("key") or "").strip()}
                 for a in r.get("about") or [] if isinstance(a, dict)]
        out.append({"id": f"{prefix}{len(out) + 1}", "summary": summary, "facts": facts,
                    "headline": headline, "about": [a for a in about if a["page"] and a["key"]],
                    "complaint": str(r.get("complaint") or "").strip()})
    return out


def pages_for_prompt(site: dict) -> str:
    pages = (site or {}).get("pages") or []
    if not pages:
        return "none: leave about empty"
    return json.dumps([{"page": p["type"], "named_by_fact": p["title_fact"]} for p in pages], ensure_ascii=False)


async def generate(*, brief: str, canonical: dict, site: dict = None, llm=None) -> list:
    llm = llm or ai.default_llm("whatif")
    system = (prompts.BASELINE_SYSTEM.replace("[[MIN]]", str(MIN_RECORDS)).replace("[[MAX]]", str(MAX_RECORDS))
              + prompts.SITE_RECORD_RULES)
    user = prompts.BASELINE_USER.replace("[[BRIEF]]", brief or "") \
        .replace("[[DESIGN]]", json.dumps(summary(canonical or {}), ensure_ascii=False, indent=1)) \
        + prompts.PAGES_USER.replace("[[PAGES]]", pages_for_prompt(site))
    result = await ai.structured(llm, RecordSet, system, user)
    data = result.model_dump() if hasattr(result, "model_dump") else result
    return normalize(data.get("records") or [], "b")[:MAX_RECORDS]
