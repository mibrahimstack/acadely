from typing import Any

import httpx2 as httpx
import pytest

from app.rag.embeddings import BATCH, OllamaEmbedder, profile_for
from app.services.llm import LlmModelMissing, LlmUnavailable


def capture(monkeypatch: pytest.MonkeyPatch, dims: int = 3) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        sent.append(json)
        req = httpx.Request("POST", url)
        return httpx.Response(
            200, json={"embeddings": [[0.1] * dims for _ in json["input"]]}, request=req
        )

    monkeypatch.setattr(httpx, "post", fake_post)
    return sent


def test_model_card_prompts_are_added(monkeypatch: pytest.MonkeyPatch) -> None:
    sent = capture(monkeypatch)
    OllamaEmbedder("http://o", "nomic-embed-text:latest").embed_query("When is the quiz?")
    OllamaEmbedder("http://o", "nomic-embed-text").embed_documents([("Lab", "Bring a laptop.")])
    OllamaEmbedder("http://o", "embeddinggemma:300m").embed_query("When is the quiz?")
    OllamaEmbedder("http://o", "embeddinggemma:300m").embed_documents([(None, "Bring a laptop.")])
    OllamaEmbedder("http://o", "all-minilm").embed_query("When is the quiz?")
    assert [s["input"][0] for s in sent] == [
        "search_query: When is the quiz?",
        "search_document: Bring a laptop.",
        "task: search result | query: When is the quiz?",
        "title: none | text: Bring a laptop.",
        "When is the quiz?",
    ]


def test_unknown_models_get_no_prompt() -> None:
    assert profile_for("some-new-embedder:1b").query == ""


def test_documents_are_sent_in_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    sent = capture(monkeypatch)
    vectors = OllamaEmbedder("http://o", "all-minilm").embed_documents(
        [(None, f"t{i}") for i in range(BATCH + 5)]
    )
    assert len(vectors) == BATCH + 5
    assert [len(s["input"]) for s in sent] == [BATCH, 5]


def test_missing_model_and_unreachable_ollama(monkeypatch: pytest.MonkeyPatch) -> None:
    def missing(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        return httpx.Response(404, text="model not found", request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", missing)
    with pytest.raises(LlmModelMissing):
        OllamaEmbedder("http://o", "all-minilm").embed_query("q")

    def down(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(httpx, "post", down)
    with pytest.raises(LlmUnavailable):
        OllamaEmbedder("http://o", "all-minilm").embed_query("q")
