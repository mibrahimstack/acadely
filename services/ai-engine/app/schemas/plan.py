"""Contracts for the planning agent (Phase 6).

The model proposes tasks (ModelPlan). Code validates them against the verified requirements and
decides what is required, what is only a suggestion, and the order (PlannedTask).
"""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.analysis import RequirementType

ObjectIdStr = Field(pattern=r"^[a-f0-9]{24}$")
# Constrains decoding only: small models otherwise emit empty strings (see analysis.py).
_NON_EMPTY: dict[str, Any] = {"minLength": 1}


class PlanRequirement(BaseModel):
    """A verified requirement from the latest analysis. Only these can make a task required."""

    id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=600)
    type: RequirementType


class ExistingPlan(BaseModel):
    """The student's current plan, so replacing it can ask first if it holds their progress."""

    tasks: int = Field(ge=0)
    done: int = Field(ge=0)


class PlanRunRequest(BaseModel):
    thread_id: str = ObjectIdStr  # the agent execution's id; one checkpoint thread per run
    user_id: str = ObjectIdStr
    assignment_id: str = ObjectIdStr
    title: str = Field(max_length=300)
    requirements: list[PlanRequirement] = Field(min_length=1, max_length=60)
    existing_plan: ExistingPlan | None = None
    model: str | None = None


class PlanResumeRequest(BaseModel):
    thread_id: str = ObjectIdStr
    user_id: str = ObjectIdStr
    decision: Literal["approved", "rejected"]


# --- model output (schema-constrained) ---


class ProposedTask(BaseModel):
    title: str = Field(
        description="Short imperative phrase, under 12 words.",
        max_length=200,
        json_schema_extra=_NON_EMPTY,
    )
    requirements: list[str] = Field(
        description='Labels of the requirements this task works toward, like "R2". Empty for an optional suggestion.',
        max_length=20,
    )
    after: list[int] = Field(
        description="Numbers of earlier tasks that must be done first.", max_length=10
    )
    kind: Literal["required", "suggestion"]


class ModelPlan(BaseModel):
    tasks: list[ProposedTask] = Field(max_length=30)


# --- result ---


class PlannedTask(BaseModel):
    title: str
    requirement_ids: list[str]
    depends_on: list[int]  # indexes of earlier tasks in this plan
    task_type: Literal["required", "suggestion"]
    # "model": proposed by the model and validated; "coverage": added by code for a requirement
    # the model's plan left out.
    origin: Literal["model", "coverage"]


class AgentStep(BaseModel):
    node: str
    summary: str
    ms: int


class ApprovalPrompt(BaseModel):
    kind: Literal["replace_plan"]
    message: str
    done: int
    total: int
    new_tasks: int


class PlanRunResult(BaseModel):
    thread_id: str
    status: Literal["succeeded", "interrupted", "kept_existing"]
    tasks: list[PlannedTask]
    approval: ApprovalPrompt | None
    steps: list[AgentStep]
    notes: list[str]
    model: str
    prompt_version: str
