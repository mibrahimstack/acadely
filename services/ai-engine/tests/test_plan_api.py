"""HTTP contract of the planning endpoints: Ollama replaced at the HTTP boundary, checkpoints
in memory (the MongoDB checkpointer is covered by test_plan_kill_resume.py)."""

import json
from collections.abc import Iterator
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from app.api.agent import checkpointer
from tests.conftest import TEST_TOKEN

AUTH = {"Authorization": f"Bearer {TEST_TOKEN}"}
USER = "a" * 24
THREAD = "d" * 24
PLAN = {
    "tasks": [
        {"title": "Write the report", "requirements": ["R1"], "after": [], "kind": "required"}
    ]
}


@pytest.fixture
def agent_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("AI_ENGINE_TOKEN", TEST_TOKEN)
    monkeypatch.setenv("AI_MODEL", "test-model:1b")
    from app.config import get_settings

    get_settings.cache_clear()
    from app.main import create_app

    app = create_app()
    saver = InMemorySaver()
    app.dependency_overrides[checkpointer] = lambda: saver
    with TestClient(app) as c:
        yield c
    get_settings.cache_clear()


def run_body(**over: Any) -> dict[str, Any]:
    b: dict[str, Any] = {
        "thread_id": THREAD,
        "user_id": USER,
        "assignment_id": "c" * 24,
        "title": "Report",
        "requirements": [{"id": "r1", "text": "A complete report", "type": "deliverable"}],
        "existing_plan": None,
    }
    b.update(over)
    return b


def reply(content: dict[str, Any]) -> httpx.Response:
    req = httpx.Request("POST", "http://ollama/api/chat")
    return httpx.Response(200, json={"message": {"content": json.dumps(content)}}, request=req)


def test_agent_endpoints_require_the_service_token(agent_client: TestClient) -> None:
    assert agent_client.post("/v1/agent/plan/run", json=run_body()).status_code == 401


def test_plan_run_sends_the_plan_schema_and_returns_validated_tasks(
    agent_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, json: dict[str, Any], timeout: float) -> httpx.Response:
        sent.append(json)
        return reply(PLAN)

    monkeypatch.setattr(httpx, "post", fake_post)
    res = agent_client.post("/v1/agent/plan/run", json=run_body(), headers=AUTH)
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "succeeded"
    assert data["tasks"][0]["requirement_ids"] == ["r1"]
    assert data["prompt_version"] == "plan-v2" and data["model"] == "test-model:1b"
    assert sent[0]["format"]["title"] == "ModelPlan"
    assert sent[0]["think"] is False and sent[0]["options"]["temperature"] == 0


def test_pause_and_resume_round_trip_over_http(
    agent_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "post", lambda *_a, **_k: reply(PLAN))
    paused = agent_client.post(
        "/v1/agent/plan/run",
        json=run_body(existing_plan={"tasks": 3, "done": 2}),
        headers=AUTH,
    ).json()
    assert paused["status"] == "interrupted" and paused["approval"]["done"] == 2

    wrong_user = agent_client.post(
        "/v1/agent/plan/resume",
        json={"thread_id": THREAD, "user_id": "b" * 24, "decision": "approved"},
        headers=AUTH,
    )
    assert wrong_user.status_code == 404

    done = agent_client.post(
        "/v1/agent/plan/resume",
        json={"thread_id": THREAD, "user_id": USER, "decision": "approved"},
        headers=AUTH,
    )
    assert done.status_code == 200 and done.json()["status"] == "succeeded"


def test_only_approve_or_reject_are_accepted_as_decisions(agent_client: TestClient) -> None:
    res = agent_client.post(
        "/v1/agent/plan/resume",
        json={"thread_id": THREAD, "user_id": USER, "decision": "approve everything"},
        headers=AUTH,
    )
    assert res.status_code == 422


def test_ollama_down_is_retryable(
    agent_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def down(*_: Any, **__: Any) -> httpx.Response:
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(httpx, "post", down)
    res = agent_client.post("/v1/agent/plan/run", json=run_body(), headers=AUTH)
    assert res.status_code == 503 and res.json()["detail"]["code"] == "llm_unavailable"
