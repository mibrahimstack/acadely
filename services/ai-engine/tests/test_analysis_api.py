"""HTTP contract of the analysis endpoints, with Ollama replaced at the HTTP boundary."""

import json
from collections.abc import Iterator
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from tests.conftest import TEST_TOKEN

AUTH = {"Authorization": f"Bearer {TEST_TOKEN}"}
DESCRIPTION = "Implement a scheduler in C. Submit a PDF report."


@pytest.fixture
def model_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("AI_ENGINE_TOKEN", TEST_TOKEN)
    monkeypatch.setenv("AI_MODEL", "test-model:1b")
    from app.config import get_settings

    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c
    get_settings.cache_clear()


def body(**over: Any) -> dict[str, Any]:
    b: dict[str, Any] = {
        "assignment_id": "a1",
        "source_version_id": "v1",
        "title": "Lab 4",
        "structured_due": None,
        "sources": [
            {
                "id": "description",
                "label": "Classroom description",
                "kind": "description",
                "text": DESCRIPTION,
            }
        ],
    }
    b.update(over)
    return b


def ollama_reply(extraction: dict[str, Any]) -> httpx.Response:
    req = httpx.Request("POST", "http://ollama/api/chat")
    return httpx.Response(200, json={"message": {"content": json.dumps(extraction)}}, request=req)


EXTRACTION = {
    "requirements": [
        {
            "text": "Implement a scheduler",
            "type": "deliverable",
            "quote": "Implement a scheduler in C",
            "source_id": "description",
        },
        {
            "text": "Use Rust",
            "type": "language",
            "quote": "Write it in Rust",
            "source_id": "description",
        },
    ],
    "deadline_mentions": [],
    "ambiguities": [],
}


def test_endpoints_require_the_service_token(client: TestClient) -> None:
    assert client.post("/v1/parse", content=b"hello").status_code == 401
    assert client.post("/v1/analysis/run", json=body()).status_code == 401


def test_parse_detects_type_from_bytes(client: TestClient) -> None:
    ok = client.post("/v1/parse", content=b"Submit a notebook.", headers=AUTH)
    assert ok.status_code == 200
    assert ok.json()["status"] == "processed" and ok.json()["kind"] == "txt"
    png = client.post("/v1/parse", content=b"\x89PNG\r\n\x1a\n\x00\x00", headers=AUTH)
    assert png.json()["status"] == "unsupported" and png.json()["text"] == ""


def test_no_model_configured_is_a_clear_error(client: TestClient) -> None:
    res = client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "model_not_configured"


def test_analysis_keeps_only_quotes_found_in_the_source(
    model_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        sent.append(json)
        return ollama_reply(EXTRACTION)

    monkeypatch.setattr(httpx, "post", fake_post)
    res = model_client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 200
    data = res.json()
    assert [(r["text"], r["verification"]) for r in data["requirements"]] == [
        ("Implement a scheduler", "verified"),
        ("Use Rust", "rejected"),
    ]
    assert data["model"] == "test-model:1b" and data["prompt_version"] == "extract-v3"
    # Constrained decoding: the request carries the output schema; temperature 0.
    assert sent[0]["format"]["title"] == "ModelExtraction"
    assert sent[0]["options"]["temperature"] == 0
    assert sent[0]["think"] is False  # no reasoning trace: ~25x slower on a CPU
    assert sent[0]["model"] == "test-model:1b"


def test_model_that_rejects_the_think_flag_is_asked_again_without_it(
    model_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        sent.append(dict(json))
        if "think" in json:
            req = httpx.Request("POST", "http://ollama/api/chat")
            return httpx.Response(400, json={"error": "think value not supported"}, request=req)
        return ollama_reply(EXTRACTION)

    monkeypatch.setattr(httpx, "post", fake_post)
    res = model_client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 200
    assert ["think" in b for b in sent] == [True, False]


def test_ollama_down_is_retryable(
    model_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(*_: Any, **__: Any) -> httpx.Response:
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(httpx, "post", down)
    res = model_client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "llm_unavailable"


def test_missing_model_says_how_to_install_it(
    model_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def missing(*_: Any, **__: Any) -> httpx.Response:
        req = httpx.Request("POST", "http://ollama/api/chat")
        return httpx.Response(404, json={"error": "model 'test-model:1b' not found"}, request=req)

    monkeypatch.setattr(httpx, "post", missing)
    res = model_client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "model_not_installed"
    assert "ollama pull test-model:1b" in res.json()["detail"]["message"]


def test_malformed_model_output_is_retried_once_then_reported(
    model_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = 0

    def garbage(*_: Any, **__: Any) -> httpx.Response:
        nonlocal calls
        calls += 1
        req = httpx.Request("POST", "http://ollama/api/chat")
        return httpx.Response(200, json={"message": {"content": "not json"}}, request=req)

    monkeypatch.setattr(httpx, "post", garbage)
    res = model_client.post("/v1/analysis/run", json=body(), headers=AUTH)
    assert res.status_code == 502
    assert res.json()["detail"]["code"] == "llm_bad_output"
    assert calls == 2
