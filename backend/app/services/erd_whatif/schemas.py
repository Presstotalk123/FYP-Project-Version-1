"""Structured outputs for the What-If LLM calls.

Shapes are fixed lists of small objects rather than free-form maps (a fact is
{name, value}, not {name: value}): structured output with arbitrary keys is not
reliably enforced, and these are read by code, not by people.
"""

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class Fact(BaseModel):
    name: str = Field(description="A plain domain word: student, course, grade, term. Never a table or column name.")
    value: str


class About(BaseModel):
    page: str = Field(description="One of the site's page types, exactly as listed.")
    key: str = Field(description="Which one: the value of that page's title fact, e.g. 'Harry Kane'.")


class Record(BaseModel):
    id: str
    summary: str = Field(description="One short sentence a student can read: 'Alice takes CS101 and gets an A.'")
    facts: List[Fact]
    headline: str = Field(default="", description="A news headline for this event, at most 12 words, past "
                                                  "tense, using only values in facts: 'Kane rejoins Spurs in 2025'.")
    about: List[About] = Field(default_factory=list, description="The site pages this record appears on.")
    complaint: str = Field(default="", description="What a site visitor would say if this record went missing, "
                                                   "one sentence, as a visitor: never how to fix it.")


class RecordSet(BaseModel):
    records: List[Record]


class MappedValue(BaseModel):
    column: str
    value: str = Field(description="The value as text; empty when kind is null.")
    kind: Literal["text", "integer", "real", "null"]


class MappedRow(BaseModel):
    table: str
    values: List[MappedValue]


class MappedRecord(BaseModel):
    record_id: str
    rows: List[MappedRow] = Field(description="Parent rows before the rows that reference them.")
    unstorable_facts: List[str] = Field(
        default_factory=list, description="Fact names the tables have no column or table for.")
    intended_nulls: List[str] = Field(
        default_factory=list, description='"Table.column" left empty because the record says the value is missing.')
    intended_missing_refs: bool = Field(
        default=False, description="True only when the record refers to something it says does not exist.")
    assumed: List[str] = Field(
        default_factory=list, description='"Table.column" filled with a plausible value no fact gave.')


class Mapping(BaseModel):
    records: List[MappedRecord]


ProbeKind = Literal["key_collision", "cardinality_overflow", "participation_violation",
                    "missing_attribute", "missing_entity", "missing_relationship"]


class Probe(BaseModel):
    """Where the generator expects the design to break. Checked by simulate.verify;
    only the fields its kind needs are read."""
    kind: ProbeKind
    target_id: Optional[str] = Field(default=None, description="key_collision: the entity or relationship id.")
    distinguishing: Optional[str] = Field(default=None, description="key_collision: the fact that now varies.")
    relationship_id: Optional[str] = Field(default=None, description="cardinality_overflow / participation_violation.")
    entity_id: Optional[str] = Field(default=None, description="cardinality_overflow / participation_violation.")
    name: Optional[str] = Field(default=None, description="missing_*: the missing thing's plain name.")
    owner_id: Optional[str] = Field(default=None, description="missing_attribute: the entity it belongs on.")
    participant_ids: List[str] = Field(default_factory=list, description="missing_relationship: entity ids.")
    explanation: str = Field(description="For staff only: why this breaks. Never shown to the student.")


class ScenarioGeneration(BaseModel):
    title: str = Field(description="At most 8 words, e.g. 'Students can retake a course'.")
    change: str = Field(description="One or two sentences, as the client would say it.")
    narrative: str = Field(description="Two or three sentences of context.")
    records: List[Record]
    probes: List[Probe]


InjectionKind = Literal["workaround_key", "overwritten_history", "stuffed_field", "duplicate_entity",
                        "invalid_value", "orphan"]


class Injection(BaseModel):
    """A bad row already in the student's tables. Checked by dirty.verify_injections."""
    kind: InjectionKind
    rows: List[MappedRow] = Field(description="The rows as stored, parents first, valid for the current schema. "
                                              "A workaround often needs more than one (a fake course, then its "
                                              "enrolment).")
    markers: List[str] = Field(description="Values in this row that only the corrupt form contains, e.g. 'CS101-R'.")
    truth: Optional[Record] = Field(default=None, description="The real-world record this row stood for, if any.")
    explanation: str = Field(description="For staff only: how this row came to be. Never shown to the student.")


class MigrationGeneration(BaseModel):
    title: str = Field(description="At most 8 words, e.g. 'A year of workarounds'.")
    change: str = Field(description="One or two sentences: what the organisation now needs, as they would say it.")
    narrative: str = Field(description="Two or three sentences on how the bad data got in.")
    injections: List[Injection]


class SitePage(BaseModel):
    type: str = Field(description="A thing the site has one page per: 'Player'. A plain domain word, singular.")
    label: str = Field(description="The nav label, plural: 'Players'.")
    title_fact: str = Field(description="The fact name that names one page: 'player'.")


class SiteSpec(BaseModel):
    name: str = Field(description="The site's name, 2 to 4 words: 'Premier Football Hub'.")
    tagline: str = Field(description="At most 8 words.")
    accent: str = Field(description="One hex colour that suits the site, e.g. '#1f6feb'.")
    slug: str = Field(description="A short lowercase web name: 'league'.")
    pages: List[SitePage] = Field(description="2 to 4 page types, the main things the brief is about.")


class Readback(BaseModel):
    record_id: str
    sql: str = Field(description="One SQLite SELECT returning a row that holds every listed value of the record.")


class ReadbackSet(BaseModel):
    readbacks: List[Readback]
