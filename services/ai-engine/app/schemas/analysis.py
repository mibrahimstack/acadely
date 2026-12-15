"""Analysis contracts: what callers send, what the model must return, what Acadely stores.

The model never decides what is true. It proposes requirements with verbatim quotes;
deterministic code (app/services/quotes.py) accepts only quotes that exist in a source.
"""

from typing import Any, Literal

from pydantic import BaseModel, Field

RequirementType = Literal[
    "deliverable",
    "format",
    "constraint",
    "grading_criterion",
    "deadline",
    "language",
    "resource",
    "other",
]


# ---------------------------------------------------------------- request


class PageSpan(BaseModel):
    page: int = Field(ge=1)
    char_start: int = Field(ge=0)
    char_end: int = Field(ge=0)


class SourceDocument(BaseModel):
    """One piece of source text the student's assignment is made of."""

    id: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=200)  # e.g. "Classroom description", "rubric.pdf"
    kind: Literal["description", "attachment"]
    text: str = Field(max_length=500_000)
    pages: list[PageSpan] | None = None


class StructuredDue(BaseModel):
    """Due date from the platform's structured field (never from the model)."""

    date: str
    time: str | None
    timezone: str
    instant: str | None


class AnalyzeRequest(BaseModel):
    assignment_id: str
    source_version_id: str
    title: str = Field(max_length=1_000)
    structured_due: StructuredDue | None
    sources: list[SourceDocument] = Field(max_length=20)
    # Attachments listed by the platform that were NOT provided as text (unread, inaccessible).
    unread_attachments: list[str] = Field(default_factory=list, max_length=50)


# ---------------------------------------------------------------- model output (JSON schema for constrained decoding)


# Constrains decoding only: small models otherwise emit empty quotes. Not enforced by Pydantic,
# so one empty quote is rejected on its own instead of failing the whole response.
_NON_EMPTY: dict[str, Any] = {"minLength": 1}


class ProposedRequirement(BaseModel):
    text: str = Field(description="The requirement in a few plain words.", max_length=300)
    type: RequirementType
    quote: str = Field(
        description="Exact words copied from the source that state this requirement.",
        max_length=600,
        json_schema_extra=_NON_EMPTY,
    )
    source_id: str = Field(description="id of the source the quote is copied from.")


class ProposedQuote(BaseModel):
    quote: str = Field(max_length=600, json_schema_extra=_NON_EMPTY)
    source_id: str


class ProposedAmbiguity(BaseModel):
    question: str = Field(
        description="What is unclear, as a question to the student.", max_length=300
    )
    quote: str = Field(
        description="Exact unclear words copied from the source.",
        max_length=600,
        json_schema_extra=_NON_EMPTY,
    )
    source_id: str


class ModelExtraction(BaseModel):
    """The only shape the model may produce (enforced by schema-constrained decoding)."""

    requirements: list[ProposedRequirement] = Field(max_length=40)
    deadline_mentions: list[ProposedQuote] = Field(
        description="Exact quotes where the text itself states a due date or time.", max_length=10
    )
    ambiguities: list[ProposedAmbiguity] = Field(max_length=10)


# ---------------------------------------------------------------- result


class Evidence(BaseModel):
    source_id: str
    source_label: str
    quote: str  # the exact text found in the source (original characters)
    char_start: int
    char_end: int
    page: int | None


class ValidatedRequirement(BaseModel):
    text: str
    type: RequirementType
    verification: Literal["verified", "rejected"]
    evidence: Evidence | None
    rejection_reason: str | None = None


class ValidatedAmbiguity(BaseModel):
    question: str
    evidence: Evidence


class MissingField(BaseModel):
    field: str
    label: str
    explanation: str


class ValidationCheck(BaseModel):
    name: str
    status: Literal["passed", "warning", "failed"]
    detail: str


class InjectionFinding(BaseModel):
    source_id: str
    source_label: str
    quote: str
    pattern: str


class AnalysisResult(BaseModel):
    assignment_id: str
    source_version_id: str
    # no_instructions: there was no text to read, so the model was never asked.
    verification_status: Literal[
        "analyzed", "needs_clarification", "no_instructions", "validation_failed"
    ]
    requirements: list[ValidatedRequirement]
    deadline_mentions: list[Evidence]
    ambiguities: list[ValidatedAmbiguity]
    missing_fields: list[MissingField]
    validation: list[ValidationCheck]
    injection_findings: list[InjectionFinding]
    model: str
    prompt_version: str
    duration_ms: int
    proposed_count: int
    rejected_count: int
