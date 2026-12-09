"""Text embeddings from Ollama's /api/embed, with each model's documented input prompts.

The prompts come from the model cards (checked 2026-12-09):
- nomic-embed-text v1.5: "search_query: " for queries, "search_document: " for documents.
- embeddinggemma 300m: "task: search result | query: " for queries and
  "title: {title} | text: " for documents ("none" when there is no title).
- all-minilm (all-MiniLM-L6-v2): no prompt.
Ollama doesn't add these itself, so they're added here. A model not listed gets no prompt.
"""

from dataclasses import dataclass
from typing import Protocol

import httpx2 as httpx

from app.services.llm import LlmModelMissing, LlmUnavailable

BATCH = 32


@dataclass(frozen=True)
class PromptProfile:
    query: str
    document: str  # may contain "{title}"


PROFILES: dict[str, PromptProfile] = {
    "nomic-embed-text": PromptProfile("search_query: ", "search_document: "),
    "embeddinggemma": PromptProfile("task: search result | query: ", "title: {title} | text: "),
    "all-minilm": PromptProfile("", ""),
}
_NO_PROMPT = PromptProfile("", "")


def profile_for(model: str) -> PromptProfile:
    return PROFILES.get(model.split(":", 1)[0], _NO_PROMPT)


class Embedder(Protocol):
    @property
    def model(self) -> str: ...

    def embed_documents(self, docs: list[tuple[str | None, str]]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class OllamaEmbedder:
    def __init__(self, base_url: str, model: str, *, timeout_s: float = 120.0) -> None:
        self._base = base_url.rstrip("/")
        self._model = model
        self._timeout = timeout_s
        self._profile = profile_for(model)

    @property
    def model(self) -> str:
        return self._model

    def embed_documents(self, docs: list[tuple[str | None, str]]) -> list[list[float]]:
        """`docs` are (title, text) pairs; the title is used only by models whose prompt has one."""
        inputs = [
            self._profile.document.replace("{title}", title or "none") + text
            for title, text in docs
        ]
        out: list[list[float]] = []
        for i in range(0, len(inputs), BATCH):
            out.extend(self._embed(inputs[i : i + BATCH]))
        return out

    def embed_query(self, text: str) -> list[float]:
        return self._embed([self._profile.query + text])[0]

    def _embed(self, inputs: list[str]) -> list[list[float]]:
        try:
            res = httpx.post(
                f"{self._base}/api/embed",
                json={"model": self._model, "input": inputs},
                timeout=self._timeout,
            )
        except httpx.TransportError as exc:
            raise LlmUnavailable(f"Ollama isn't reachable at {self._base}") from exc
        if res.status_code == 404 and "not found" in res.text.lower():
            raise LlmModelMissing(
                f'Embedding model "{self._model}" isn\'t installed (run: ollama pull {self._model})'
            )
        res.raise_for_status()
        vectors = res.json().get("embeddings")
        if not isinstance(vectors, list) or len(vectors) != len(inputs):
            raise LlmUnavailable("Ollama returned no embeddings")
        return [[float(x) for x in v] for v in vectors]
