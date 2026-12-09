"""Email deadline extraction (Phase 9): request, model output and verified result."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class CandidateAssignment(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(max_length=300)
    course: str | None = Field(default=None, max_length=200)


class EmailDeadlinesRequest(BaseModel):
    subject: str = Field(default="", max_length=1_000)
    plain: str | None = Field(default=None, max_length=200_000)
    html: str | None = Field(default=None, max_length=400_000)
    received_on: date
    assignments: list[CandidateAssignment] = Field(max_length=80)


class ModelDeadline(BaseModel):
    assignment_letter: str = Field(description="Letter of the assignment in the list")
    deadline_quote: str = Field(
        description="The email's sentence that gives the due date, copied word for word"
    )


class ModelEmailDeadlines(BaseModel):
    deadlines: list[ModelDeadline] = Field(max_length=10)


class EmailClaim(BaseModel):
    assignment_id: str
    assignment_quote: str
    deadline_quote: str
    date: date


class EmailDeadlinesResult(BaseModel):
    outcome: Literal["deadline_found", "no_deadline", "no_date"]
    claims: list[EmailClaim]
    proposed_count: int
    rejected: dict[str, int]
    injection_flagged: bool
    truncated: bool
    model: str | None
    prompt_version: str
    duration_ms: int
