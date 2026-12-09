"""FastAPI entrypoint. Internal service: never expose it to the public internet."""

from fastapi import APIRouter, Depends, FastAPI

from app.api.agent import router as agent_router
from app.api.analysis import router as analysis_router
from app.api.auth import require_service_token
from app.api.email import router as email_router
from app.api.health import router as health_router
from app.api.retrieval import router as retrieval_router
from app.config import get_settings
from app.log import configure_logging


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    is_dev = settings.environment == "development"
    app = FastAPI(
        title="Acadely AI Engine",
        version="0.1.0",
        # Interactive docs only in development; the service is internal.
        docs_url="/docs" if is_dev else None,
        redoc_url=None,
        openapi_url="/openapi.json" if is_dev else None,
    )
    app.include_router(health_router)

    # Every non-health route goes through this router, so the service token is always checked.
    protected = APIRouter(dependencies=[Depends(require_service_token)])

    @protected.get("/v1/whoami")
    def whoami() -> dict[str, str]:
        """Lets callers verify their service token is accepted."""
        return {"caller": "authenticated-service"}

    protected.include_router(analysis_router)
    protected.include_router(agent_router)
    protected.include_router(retrieval_router)
    protected.include_router(email_router)
    app.include_router(protected)
    return app


app = create_app()
