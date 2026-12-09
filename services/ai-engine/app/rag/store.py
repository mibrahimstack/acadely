"""Qdrant vector store (REST API), one collection per embedding model.

Every point carries `user_id`, and every search and delete filters on it: one student's
passages can never be returned to another. Point ids are derived from (source, chunk index),
so re-indexing a source replaces its points instead of duplicating them.
"""

import re
import uuid
from dataclasses import asdict, dataclass
from typing import Any

import httpx2 as httpx

_NAMESPACE = uuid.UUID("6f1c2a4e-3b7d-4e8a-9c0f-acade1700007")


class VectorStoreUnavailable(Exception):
    category = "vector_store_unavailable"


@dataclass(frozen=True)
class StoredChunk:
    """What is kept next to each vector: enough to cite the passage without another lookup."""

    user_id: str
    source_type: str
    source_id: str
    chunk_index: int
    label: str
    text: str
    char_start: int
    char_end: int
    page: int | None
    course_id: str | None
    assignment_id: str | None


@dataclass(frozen=True)
class Hit:
    score: float
    chunk: StoredChunk


def point_id(source_type: str, source_id: str, chunk_index: int) -> str:
    return str(uuid.uuid5(_NAMESPACE, f"{source_type}:{source_id}:{chunk_index}"))


def collection_name(model: str, dims: int) -> str:
    return f"chunks_{re.sub(r'[^a-z0-9]+', '_', model.lower()).strip('_')}_{dims}"


def _must(**fields: str | None) -> list[dict[str, Any]]:
    return [{"key": k, "match": {"value": v}} for k, v in fields.items() if v is not None]


class QdrantStore:
    def __init__(
        self, base_url: str, *, api_key: str | None = None, timeout_s: float = 30.0
    ) -> None:
        self._base = base_url.rstrip("/")
        # Qdrant's "api-key" header; required in production (docs/deployment.md).
        self._headers = {"api-key": api_key} if api_key else {}
        self._timeout = timeout_s
        self._ready: set[str] = set()

    def _call(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        *,
        missing_ok: bool = False,
    ) -> Any:
        try:
            res = httpx.request(
                method,
                f"{self._base}{path}",
                json=body,
                headers=self._headers,
                timeout=self._timeout,
            )
        except httpx.TransportError as exc:
            raise VectorStoreUnavailable(f"Qdrant isn't reachable at {self._base}") from exc
        if res.status_code == 404 and missing_ok:
            return None
        if res.status_code >= 400:
            raise VectorStoreUnavailable(f"Qdrant answered {res.status_code} for {path}")
        return res.json().get("result")

    def ensure_collection(self, name: str, dims: int) -> None:
        if name in self._ready:
            return
        try:
            exists = httpx.get(f"{self._base}/collections/{name}", timeout=self._timeout)
        except httpx.TransportError as exc:
            raise VectorStoreUnavailable(f"Qdrant isn't reachable at {self._base}") from exc
        if exists.status_code == 404:
            self._call(
                "PUT", f"/collections/{name}", {"vectors": {"size": dims, "distance": "Cosine"}}
            )
            for field in ("user_id", "source_id", "course_id"):
                self._call(
                    "PUT",
                    f"/collections/{name}/index?wait=true",
                    {"field_name": field, "field_schema": "keyword"},
                )
        elif exists.status_code >= 400:
            raise VectorStoreUnavailable(f"Qdrant answered {exists.status_code}")
        self._ready.add(name)

    def replace_source(
        self, name: str, user_id: str, source_id: str, items: list[tuple[StoredChunk, list[float]]]
    ) -> None:
        """Removes the source's previous passages, then stores the new ones."""
        self._call(
            "POST",
            f"/collections/{name}/points/delete?wait=true",
            {"filter": {"must": _must(user_id=user_id, source_id=source_id)}},
        )
        if not items:
            return
        points = [
            {
                "id": point_id(c.source_type, c.source_id, c.chunk_index),
                "vector": vector,
                "payload": asdict(c),
            }
            for c, vector in items
        ]
        self._call("PUT", f"/collections/{name}/points?wait=true", {"points": points})

    def delete(self, name: str, user_id: str, source_id: str | None = None) -> None:
        self._call(
            "POST",
            f"/collections/{name}/points/delete?wait=true",
            {"filter": {"must": _must(user_id=user_id, source_id=source_id)}},
            missing_ok=True,
        )

    def search(
        self, name: str, user_id: str, vector: list[float], k: int, course_id: str | None = None
    ) -> list[Hit]:
        result = self._call(
            "POST",
            f"/collections/{name}/points/query",
            {
                "query": vector,
                "filter": {"must": _must(user_id=user_id, course_id=course_id)},
                "limit": k,
                "with_payload": True,
            },
            missing_ok=True,  # nothing indexed yet with this model
        )
        points = result.get("points", []) if isinstance(result, dict) else []
        return [Hit(score=float(p["score"]), chunk=StoredChunk(**p["payload"])) for p in points]

    def collections(self) -> list[str]:
        result = self._call("GET", "/collections")
        return [c["name"] for c in result.get("collections", [])]
