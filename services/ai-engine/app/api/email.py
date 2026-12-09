"""Email deadline extraction endpoint (Phase 9; service token required)."""

from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool

from app.config import Settings, get_settings
from app.schemas.email import EmailDeadlinesRequest, EmailDeadlinesResult
from app.services.email_deadlines import extract_deadlines
from app.services.llm import LlmError, LlmModelMissing, OllamaClient

router = APIRouter()
log = structlog.get_logger()


@router.post("/v1/email/deadlines", response_model=EmailDeadlinesResult)
async def email_deadlines(
    body: EmailDeadlinesRequest, settings: Annotated[Settings, Depends(get_settings)]
) -> EmailDeadlinesResult:
    if not settings.ai_model:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "model_not_configured",
                "message": "No AI model is configured (set AI_MODEL).",
            },
        )
    llm = OllamaClient(settings.ollama_url, settings.ai_model, timeout_s=settings.ai_timeout_s)
    try:
        result = await run_in_threadpool(extract_deadlines, body, llm)
    except LlmModelMissing as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": exc.category, "message": str(exc)},
        ) from exc
    except LlmError as exc:
        code = (
            status.HTTP_503_SERVICE_UNAVAILABLE
            if exc.category == "llm_unavailable"
            else status.HTTP_502_BAD_GATEWAY
        )
        raise HTTPException(code, detail={"code": exc.category, "message": str(exc)}) from exc
    # Counts and outcome only; never email text.
    log.info(
        "email.deadlines",
        outcome=result.outcome,
        claims=len(result.claims),
        proposed=result.proposed_count,
        rejected=sum(result.rejected.values()),
        injection=result.injection_flagged,
        ms=result.duration_ms,
    )
    return result
