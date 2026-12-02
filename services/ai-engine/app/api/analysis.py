"""Internal analysis endpoints (service token required; see app/main.py)."""

from typing import Annotated, Any, Literal

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.config import Settings, get_settings
from app.parsers.documents import MAX_BYTES, parse_document
from app.schemas.analysis import AnalysisResult, AnalyzeRequest, PageSpan
from app.services.analyze import analyze
from app.services.llm import LlmError, LlmModelMissing, OllamaClient, list_ollama_models

router = APIRouter()
log = structlog.get_logger()


class ParseResponse(BaseModel):
    status: Literal["processed", "unsupported", "failed"]
    kind: str
    text: str
    pages: list[PageSpan]
    reason: str | None
    truncated: bool


@router.post("/v1/parse", response_model=ParseResponse)
async def parse(request: Request) -> ParseResponse:
    """Raw file bytes in the body (any content type); the type is detected from the bytes."""
    data = await request.body()
    if len(data) > MAX_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail={"code": "PAYLOAD_TOO_LARGE", "message": "Max 20 MB."},
        )
    doc = await run_in_threadpool(parse_document, data)
    # Log the outcome only, never the text.
    log.info(
        "document.parsed",
        kind=doc.kind,
        status=doc.status,
        chars=len(doc.text),
        pages=len(doc.pages),
    )
    return ParseResponse(
        status=doc.status,
        kind=doc.kind,
        text=doc.text,
        pages=doc.pages,
        reason=doc.reason,
        truncated=doc.truncated,
    )


class RunAnalysisBody(AnalyzeRequest):
    model: str | None = None


@router.post("/v1/analysis/run", response_model=AnalysisResult)
async def run_analysis(
    body: RunAnalysisBody, settings: Annotated[Settings, Depends(get_settings)]
) -> AnalysisResult:
    model = body.model or settings.ai_model
    if not model:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "model_not_configured",
                "message": "No AI model is configured (set AI_MODEL).",
            },
        )
    llm = OllamaClient(settings.ollama_url, model, timeout_s=settings.ai_timeout_s)
    try:
        result = await run_in_threadpool(analyze, body, llm)
    except LlmModelMissing as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": exc.category, "message": str(exc)},
        ) from exc
    except LlmError as exc:
        # 503 for an unreachable runtime (retryable); 502 for bad model output.
        code = (
            status.HTTP_503_SERVICE_UNAVAILABLE
            if exc.category == "llm_unavailable"
            else status.HTTP_502_BAD_GATEWAY
        )
        raise HTTPException(code, detail={"code": exc.category, "message": str(exc)}) from exc
    log.info(
        "analysis.completed",
        assignment_id=body.assignment_id,
        status=result.verification_status,
        verified=sum(r.verification == "verified" for r in result.requirements),
        rejected=result.rejected_count,
        ms=result.duration_ms,
        model=result.model,
    )
    return result


@router.get("/v1/models")
def models(settings: Annotated[Settings, Depends(get_settings)]) -> dict[str, Any]:
    """Installed local models and the configured default."""
    try:
        installed = list_ollama_models(settings.ollama_url)
    except LlmError as exc:
        return {
            "available": False,
            "reason": exc.category,
            "default": settings.ai_model,
            "models": [],
        }
    return {"available": True, "default": settings.ai_model, "models": installed}
