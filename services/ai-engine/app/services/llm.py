"""Model provider interface and the Ollama implementation (local, default).

Extraction calls use schema-constrained decoding (Ollama `format` = JSON schema), so the
model can only emit the ModelExtraction shape. Content correctness is checked afterwards
by deterministic code, never trusted.
"""

import json
from typing import Any, Protocol

import httpx2 as httpx
from pydantic import BaseModel, ValidationError


class LlmError(Exception):
    """Base class. `category` is safe to show and log (no prompt or source text)."""

    category = "llm_error"


class LlmUnavailable(LlmError):
    category = "llm_unavailable"


class LlmModelMissing(LlmError):
    category = "model_not_installed"


class LlmBadOutput(LlmError):
    category = "llm_bad_output"


class LlmClient(Protocol):
    @property
    def model(self) -> str: ...

    def generate_structured[T: BaseModel](self, system: str, user: str, schema: type[T]) -> T: ...


class OllamaClient:
    def __init__(
        self, base_url: str, model: str, *, timeout_s: float = 600.0, num_ctx: int = 8192
    ) -> None:
        self._base = base_url.rstrip("/")
        self._model = model
        self._timeout = timeout_s
        self._num_ctx = num_ctx

    @property
    def model(self) -> str:
        return self._model

    def generate_structured[T: BaseModel](self, system: str, user: str, schema: type[T]) -> T:
        body: dict[str, Any] = {
            "model": self._model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "format": schema.model_json_schema(),
            "stream": False,
            # No reasoning trace: on a CPU it multiplied generation time ~25x (3,156 vs 116
            # tokens measured), and correctness comes from quote verification, not reasoning.
            "think": False,
            # Deterministic, and a context window that fits small models on 8 GB machines.
            "options": {"temperature": 0, "num_ctx": self._num_ctx},
        }
        last_error: Exception | None = None
        for _attempt in range(2):  # one retry for an output that fails schema validation
            try:
                res = httpx.post(f"{self._base}/api/chat", json=body, timeout=self._timeout)
            except httpx.TransportError as exc:
                raise LlmUnavailable(f"Ollama isn't reachable at {self._base}") from exc
            if res.status_code == 404 and "not found" in res.text.lower():
                raise LlmModelMissing(
                    f'Model "{self._model}" isn\'t installed (run: ollama pull {self._model})'
                )
            if res.status_code == 400 and "think" in res.text.lower() and "think" in body:
                # Some models reject the flag entirely; send the request without it.
                del body["think"]
                try:
                    res = httpx.post(f"{self._base}/api/chat", json=body, timeout=self._timeout)
                except httpx.TransportError as exc:
                    raise LlmUnavailable(f"Ollama isn't reachable at {self._base}") from exc
            if res.status_code >= 400:
                raise LlmError(f"Ollama returned HTTP {res.status_code}")
            content = res.json().get("message", {}).get("content", "")
            try:
                return schema.model_validate(json.loads(content))
            except (json.JSONDecodeError, ValidationError) as exc:
                last_error = exc
        raise LlmBadOutput("The model's output didn't match the required structure") from last_error


def list_ollama_models(base_url: str) -> list[dict[str, Any]]:
    """Installed models (name, size in bytes). Raises LlmUnavailable if Ollama isn't running."""
    try:
        res = httpx.get(f"{base_url.rstrip('/')}/api/tags", timeout=5.0)
        res.raise_for_status()
    except httpx.HTTPError as exc:
        raise LlmUnavailable(f"Ollama isn't reachable at {base_url}") from exc
    return [{"name": m.get("name"), "size": m.get("size")} for m in res.json().get("models", [])]
