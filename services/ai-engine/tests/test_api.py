from fastapi.testclient import TestClient

from app.log import redact_secrets
from tests.conftest import TEST_TOKEN


def test_health_is_public(client: TestClient) -> None:
    res = client.get("/v1/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "ai-engine"}


def test_protected_route_rejects_missing_token(client: TestClient) -> None:
    assert client.get("/v1/whoami").status_code == 401


def test_protected_route_rejects_wrong_token(client: TestClient) -> None:
    res = client.get("/v1/whoami", headers={"Authorization": "Bearer " + "x" * 40})
    assert res.status_code == 401


def test_protected_route_accepts_service_token(client: TestClient) -> None:
    res = client.get("/v1/whoami", headers={"Authorization": f"Bearer {TEST_TOKEN}"})
    assert res.status_code == 200


def test_log_redaction_hides_secret_keys() -> None:
    event = redact_secrets(
        None, "info", {"event": "x", "access_token": "abc", "Authorization": "y"}
    )
    assert event["access_token"] == "[REDACTED]"
    assert event["Authorization"] == "[REDACTED]"
    assert event["event"] == "x"
