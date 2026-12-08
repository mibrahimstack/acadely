"""Internal planning-agent endpoints (service token required; see app/main.py).

The worker calls these. They hold no application data: they return a plan, and the worker
stores it. Only LangGraph's checkpoints are written here.
"""

from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from langgraph.checkpoint.base import BaseCheckpointSaver
from pymongo.errors import PyMongoError

from app.agent.checkpoint import get_checkpointer
from app.agent.runner import NothingToResume, ThreadNotFound, resume_plan, run_plan
from app.config import Settings, get_settings
from app.schemas.plan import PlanResumeRequest, PlanRunRequest, PlanRunResult
from app.services.llm import LlmError, LlmModelMissing, OllamaClient

router = APIRouter(prefix="/v1/agent")
log = structlog.get_logger()


def checkpointer() -> BaseCheckpointSaver[Any]:
    return get_checkpointer()


def _llm(settings: Settings, model: str | None) -> OllamaClient:
    chosen = model or settings.ai_model
    if not chosen:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "model_not_configured",
                "message": "No AI model is configured (set AI_MODEL).",
            },
        )
    return OllamaClient(settings.ollama_url, chosen, timeout_s=settings.ai_timeout_s)


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, ThreadNotFound):
        return HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail={"code": "thread_not_found", "message": "No such planning run."},
        )
    if isinstance(exc, NothingToResume):
        return HTTPException(
            status.HTTP_409_CONFLICT,
            detail={
                "code": "nothing_to_resume",
                "message": "This run isn't waiting for a decision.",
            },
        )
    if isinstance(exc, LlmModelMissing):
        return HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": exc.category, "message": str(exc)},
        )
    if isinstance(exc, LlmError):
        code = (
            status.HTTP_503_SERVICE_UNAVAILABLE
            if exc.category == "llm_unavailable"
            else status.HTTP_502_BAD_GATEWAY
        )
        return HTTPException(code, detail={"code": exc.category, "message": str(exc)})
    if isinstance(exc, PyMongoError):
        # Checkpoints unavailable: retryable, and the run continues from its last checkpoint.
        return HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "checkpoint_store_unavailable", "message": "Can't reach MongoDB."},
        )
    raise exc


def _log(event: str, result: PlanRunResult) -> None:
    log.info(
        event,
        thread_id=result.thread_id,
        status=result.status,
        tasks=len(result.tasks),
        required=sum(t.task_type == "required" for t in result.tasks),
        steps=[s.node for s in result.steps],
        model=result.model,
    )


@router.post("/plan/run", response_model=PlanRunResult)
async def plan_run(
    body: PlanRunRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    saver: Annotated[BaseCheckpointSaver[Any], Depends(checkpointer)],
) -> PlanRunResult:
    llm = _llm(settings, body.model)
    try:
        result = await run_in_threadpool(run_plan, body, llm, saver)
    except (ThreadNotFound, LlmError, PyMongoError) as exc:
        raise _http_error(exc) from exc
    _log("plan.run", result)
    return result


@router.post("/plan/resume", response_model=PlanRunResult)
async def plan_resume(
    body: PlanResumeRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    saver: Annotated[BaseCheckpointSaver[Any], Depends(checkpointer)],
) -> PlanRunResult:
    llm = _llm(settings, None)
    try:
        result = await run_in_threadpool(resume_plan, body, llm, saver)
    except (ThreadNotFound, NothingToResume, LlmError, PyMongoError) as exc:
        raise _http_error(exc) from exc
    _log("plan.resume", result)
    return result
