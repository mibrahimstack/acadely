from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

TEST_TOKEN = "t" * 40


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("AI_ENGINE_TOKEN", TEST_TOKEN)
    # Environment variables win over .env, so a developer's configured model never leaks
    # into tests (and no test ever calls a real model).
    monkeypatch.setenv("AI_MODEL", "")
    monkeypatch.setenv("EMBED_MODEL", "")
    from app.config import get_settings

    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c
    get_settings.cache_clear()
