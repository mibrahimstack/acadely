"""Runs and resumes planning threads. One thread per agent execution (thread_id = its id).

`run_plan` is safe to call again with the same thread_id (the worker retries after a failure):
- no checkpoint yet          -> start from the beginning
- unfinished, not paused     -> continue from the last checkpoint (e.g. the engine was killed)
- paused for approval        -> report the pending approval again; nothing re-runs
- finished                   -> return the stored result
"""

from typing import Any

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.types import Command, StateSnapshot

from app.agent.plan_graph import PLAN_PROMPT_VERSION, build_plan_graph
from app.schemas.plan import (
    AgentStep,
    ApprovalPrompt,
    PlannedTask,
    PlanResumeRequest,
    PlanRunRequest,
    PlanRunResult,
)
from app.services.llm import LlmClient


class ThreadNotFound(Exception):
    """No such thread for this user. Deliberately the same error for both cases."""


class NothingToResume(Exception):
    """The thread isn't waiting for a decision."""


def _config(thread_id: str) -> RunnableConfig:
    return {"configurable": {"thread_id": thread_id}}


def _owned(snapshot: StateSnapshot, user_id: str) -> bool:
    return bool(snapshot.values) and snapshot.values.get("user_id") == user_id


def _result(thread_id: str, snapshot: StateSnapshot) -> PlanRunResult:
    values = snapshot.values
    pending = [i.value for i in snapshot.interrupts]
    steps = [AgentStep.model_validate(s) for s in values.get("steps", [])]
    common: dict[str, Any] = {
        "thread_id": thread_id,
        "steps": steps,
        "notes": values.get("notes", []),
        "model": values.get("model", ""),
        "prompt_version": PLAN_PROMPT_VERSION,
    }
    tasks = [PlannedTask.model_validate(t) for t in values.get("plan", [])]
    if pending:
        return PlanRunResult(
            status="interrupted",
            tasks=tasks,
            approval=ApprovalPrompt.model_validate(pending[0]),
            **common,
        )
    if values.get("decision") == "rejected":
        return PlanRunResult(status="kept_existing", tasks=[], approval=None, **common)
    return PlanRunResult(status="succeeded", tasks=tasks, approval=None, **common)


def run_plan(
    req: PlanRunRequest, llm: LlmClient, checkpointer: BaseCheckpointSaver[Any]
) -> PlanRunResult:
    graph = build_plan_graph(llm, checkpointer)
    config = _config(req.thread_id)
    snapshot = graph.get_state(config)
    if snapshot.values:
        if not _owned(snapshot, req.user_id):
            raise ThreadNotFound
        if snapshot.next and not snapshot.interrupts:
            graph.invoke(None, config)  # continue from the last checkpoint
    else:
        graph.invoke(
            {
                "user_id": req.user_id,
                "assignment_id": req.assignment_id,
                "title": req.title,
                "model": llm.model,
                "requirements": [r.model_dump() for r in req.requirements],
                "existing_plan": req.existing_plan.model_dump() if req.existing_plan else None,
                "steps": [],
            },
            config,
        )
    return _result(req.thread_id, graph.get_state(config))


def resume_plan(
    req: PlanResumeRequest, llm: LlmClient, checkpointer: BaseCheckpointSaver[Any]
) -> PlanRunResult:
    graph = build_plan_graph(llm, checkpointer)
    config = _config(req.thread_id)
    snapshot = graph.get_state(config)
    if not _owned(snapshot, req.user_id):
        raise ThreadNotFound
    if snapshot.interrupts:
        graph.invoke(Command(resume=req.decision), config)
    elif snapshot.next:
        raise NothingToResume  # still running (or crashed before pausing); not a decision point
    # Finished already (a retried resume): return the stored result.
    return _result(req.thread_id, graph.get_state(config))
