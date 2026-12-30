"""The one door to the LLM for What-If (HANDOFF §5.2).

Callers take an ``llm`` argument and fall back to ``default_llm(stage)``, so
every piece of logic around an LLM call can be tested with a fake that returns
fixed structured output, and nothing in this package imports LangChain at
module level. Callers reach these through the module (``ai.default_llm``), not
by importing the names, so a test can replace them in one place.
"""


def default_llm(stage: str):
    from app.services.erd_tutor.llm import make_llm
    return make_llm(stage)


async def structured(llm, schema, system: str, user: str):
    """One structured call. Messages are (role, text) tuples, which LangChain
    chat models accept directly."""
    return await llm.with_structured_output(schema).ainvoke([("system", system), ("human", user)])
