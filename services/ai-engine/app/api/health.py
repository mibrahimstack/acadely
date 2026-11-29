from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: Literal["ai-engine"]


@router.get("/v1/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness only. Unauthenticated, and reveals no configuration."""
    return HealthResponse(status="ok", service="ai-engine")
