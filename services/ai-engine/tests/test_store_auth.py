from typing import Any

import httpx
import pytest

from app.api.retrieval import store_for
from app.config import Settings


def capture(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def fake(method: str, url: str, **kw: Any) -> httpx.Response:
        calls.append({"url": url, "headers": kw.get("headers")})
        return httpx.Response(200, json={"result": {"collections": []}})

    monkeypatch.setattr("app.rag.store.httpx.request", fake)
    return calls


def settings(**env: str) -> Settings:
    return Settings.model_validate({"AI_ENGINE_TOKEN": "t" * 32, **env})


def test_the_api_key_is_sent_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = capture(monkeypatch)
    store_for(settings(QDRANT_URL="http://q:6333", QDRANT_API_KEY="k" * 40))._call(
        "GET", "/collections"
    )
    assert calls == [{"url": "http://q:6333/collections", "headers": {"api-key": "k" * 40}}]


def test_no_key_no_header(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = capture(monkeypatch)
    store_for(settings(QDRANT_URL="http://q:6333"))._call("GET", "/collections")
    assert calls[0]["headers"] == {}
