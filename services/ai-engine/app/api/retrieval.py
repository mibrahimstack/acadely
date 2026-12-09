"""Indexing and assistant endpoints (service token required; see app/main.py).

The worker calls /v1/index/* after it stores or removes a source; the web app calls
/v1/assistant/answer. user_id comes from the caller's authenticated session, never the
student's input, and every vector search is filtered by it.
"""

from dataclasses import asdict
from datetime import date
from typing import Annotated, Literal

import structlog
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.config import Settings, get_settings
from app.rag.answer import Answer, answer
from app.rag.chunking import Page, chunk_text
from app.rag.embeddings import OllamaEmbedder
from app.rag.store import QdrantStore, StoredChunk, VectorStoreUnavailable, collection_name
from app.schemas.analysis import PageSpan
from app.services.llm import LlmError, LlmModelMissing, OllamaClient

router = APIRouter()
log = structlog.get_logger()

SourceType = Literal["assignment", "course_post", "document"]
MAX_SOURCE_CHARS = 2_000_000


class IndexSourceBody(BaseModel):
    user_id: str = Field(min_length=1)
    source_type: SourceType
    source_id: str = Field(min_length=1)
    course_id: str | None = None
    assignment_id: str | None = None
    label: str = Field(min_length=1, max_length=300)
    text: str = Field(max_length=MAX_SOURCE_CHARS)
    pages: list[PageSpan] = []


class ChunkOut(BaseModel):
    index: int
    text: str
    char_start: int
    char_end: int
    page: int | None


class IndexSourceResult(BaseModel):
    embedding_model: str
    chunks: list[ChunkOut]


class DeleteBody(BaseModel):
    user_id: str = Field(min_length=1)
    source_id: str | None = None  # None: every passage of the user


class AnswerBody(BaseModel):
    user_id: str = Field(min_length=1)
    question: str = Field(min_length=1, max_length=2000)
    course_id: str | None = None
    k: int = Field(default=5, ge=1, le=10)
    # The student's local date, so dated passages are not read as current.
    today: date | None = None


class CitationOut(BaseModel):
    source_type: str
    source_id: str
    chunk_index: int
    label: str
    quote: str
    char_start: int
    char_end: int
    page: int | None
    course_id: str | None
    assignment_id: str | None
    score: float


class SegmentOut(BaseModel):
    text: str
    citations: list[CitationOut]


class AnswerResult(BaseModel):
    status: Literal["answered", "not_in_materials"]
    message: str
    segments: list[SegmentOut]
    retrieved: int
    rejected_citations: int
    model: str | None
    embedding_model: str
    prompt_version: str
    duration_ms: int


def _embed_model(settings: Settings) -> str:
    if not settings.embed_model:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "embedding_model_not_configured",
                "message": "No embedding model is configured (set EMBED_MODEL).",
            },
        )
    return settings.embed_model


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, LlmModelMissing):
        return HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": exc.category, "message": str(exc)},
        )
    if isinstance(exc, VectorStoreUnavailable) or (
        isinstance(exc, LlmError) and exc.category == "llm_unavailable"
    ):
        category = getattr(exc, "category", "unavailable")
        return HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail={"code": category, "message": str(exc)}
        )
    category = getattr(exc, "category", "error")
    return HTTPException(
        status.HTTP_502_BAD_GATEWAY, detail={"code": category, "message": str(exc)}
    )


def _index(body: IndexSourceBody, store: QdrantStore, embedder: OllamaEmbedder) -> list[ChunkOut]:
    pages = [Page(p.page, p.char_start, p.char_end) for p in body.pages]
    chunks = chunk_text(body.text, pages)
    stored = [
        StoredChunk(
            user_id=body.user_id,
            source_type=body.source_type,
            source_id=body.source_id,
            chunk_index=c.index,
            label=body.label,
            text=c.text,
            char_start=c.char_start,
            char_end=c.char_end,
            page=c.page,
            course_id=body.course_id,
            assignment_id=body.assignment_id,
        )
        for c in chunks
    ]
    vectors = embedder.embed_documents([(body.label, c.text) for c in chunks]) if chunks else []
    if vectors:
        name = collection_name(embedder.model, len(vectors[0]))
        store.ensure_collection(name, len(vectors[0]))
        store.replace_source(
            name, body.user_id, body.source_id, list(zip(stored, vectors, strict=True))
        )
    else:
        # Empty text: remove any passages left from an earlier version of the source.
        prefix = collection_name(embedder.model, 0).removesuffix("0")
        for name in store.collections():
            if name.startswith(prefix):
                store.delete(name, body.user_id, body.source_id)
    return [ChunkOut(**asdict(c)) for c in chunks]


@router.post("/v1/index/source", response_model=IndexSourceResult)
async def index_source(
    body: IndexSourceBody, settings: Annotated[Settings, Depends(get_settings)]
) -> IndexSourceResult:
    model = _embed_model(settings)
    store = store_for(settings)
    embedder = OllamaEmbedder(settings.ollama_url, model)
    try:
        chunks = await run_in_threadpool(_index, body, store, embedder)
    except (LlmError, VectorStoreUnavailable) as exc:
        raise _http_error(exc) from exc
    log.info("index.source", source_type=body.source_type, chunks=len(chunks), model=model)
    return IndexSourceResult(embedding_model=model, chunks=chunks)


@router.post("/v1/index/delete")
async def delete_passages(
    body: DeleteBody, settings: Annotated[Settings, Depends(get_settings)]
) -> dict[str, int]:
    store = store_for(settings)
    try:
        names = [n for n in await run_in_threadpool(store.collections) if n.startswith("chunks_")]
        for name in names:
            await run_in_threadpool(store.delete, name, body.user_id, body.source_id)
    except VectorStoreUnavailable as exc:
        raise _http_error(exc) from exc
    return {"collections": len(names)}


def _out(a: Answer) -> AnswerResult:
    return AnswerResult(
        status="answered" if a.status == "answered" else "not_in_materials",
        message=a.message,
        segments=[
            SegmentOut(
                text=s.text,
                citations=[
                    CitationOut(
                        source_type=c.chunk.source_type,
                        source_id=c.chunk.source_id,
                        chunk_index=c.chunk.chunk_index,
                        label=c.chunk.label,
                        quote=c.quote,
                        char_start=c.char_start,
                        char_end=c.char_end,
                        page=c.chunk.page,
                        course_id=c.chunk.course_id,
                        assignment_id=c.chunk.assignment_id,
                        score=round(c.score, 4),
                    )
                    for c in s.citations
                ],
            )
            for s in a.segments
        ],
        retrieved=len(a.retrieved),
        rejected_citations=a.rejected_citations,
        model=a.model,
        embedding_model=a.embedding_model,
        prompt_version=a.prompt_version,
        duration_ms=a.duration_ms,
    )


@router.post("/v1/assistant/answer", response_model=AnswerResult)
async def assistant_answer(
    body: AnswerBody, settings: Annotated[Settings, Depends(get_settings)]
) -> AnswerResult:
    embed_model = _embed_model(settings)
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
        result = await run_in_threadpool(
            lambda: answer(
                body.question,
                user_id=body.user_id,
                course_id=body.course_id,
                store=store_for(settings),
                embedder=OllamaEmbedder(settings.ollama_url, embed_model),
                llm=llm,
                k=body.k,
                today=body.today.isoformat() if body.today else None,
            )
        )
    except (LlmError, VectorStoreUnavailable) as exc:
        raise _http_error(exc) from exc
    log.info(
        "assistant.answer",
        status=result.status,
        retrieved=len(result.retrieved),
        segments=len(result.segments),
        rejected=result.rejected_citations,
        ms=result.duration_ms,
    )
    return _out(result)


@router.get("/v1/index/info")
def index_info(settings: Annotated[Settings, Depends(get_settings)]) -> dict[str, str | None]:
    """The configured embedding model. The worker re-indexes sources built with another one."""
    return {"embedding_model": settings.embed_model or None}


def store_for(settings: Settings) -> QdrantStore:
    key = settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else None
    return QdrantStore(settings.qdrant_url, api_key=key)
