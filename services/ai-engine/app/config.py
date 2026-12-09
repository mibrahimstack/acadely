"""Environment-based configuration. Values come only from the environment or the root .env file."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


def repo_root_env_file(module_file: Path) -> Path | None:
    """The monorepo-root .env when running from a checkout (services/ai-engine/app/config.py).

    Returns None when the module isn't nested that deep, as in the container image
    (/srv/app/config.py), where Compose injects the environment instead.
    """
    parents = module_file.resolve().parents
    return parents[3] / ".env" if len(parents) > 3 else None


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=repo_root_env_file(Path(__file__)), extra="ignore")

    environment: str = Field(default="development", alias="NODE_ENV")
    log_level: str = Field(default="info", alias="LOG_LEVEL")
    # Shared secret that web/worker send as a bearer token. Never logged.
    ai_engine_token: SecretStr = Field(alias="AI_ENGINE_TOKEN", min_length=32)
    mongodb_uri: str = Field(default="mongodb://localhost:27017", alias="MONGODB_URI")
    mongodb_db: str = Field(default="acadely", alias="MONGODB_DB")
    # Local model runtime (Ollama). The model is chosen by evaluation (docs/testing.md), not by default.
    ollama_url: str = Field(default="http://127.0.0.1:11434", alias="OLLAMA_URL")
    ai_model: str | None = Field(default=None, alias="AI_MODEL")
    # Retrieval (Phase 7): vectors in Qdrant, embeddings from Ollama. The embedding model is
    # chosen by the retrieval evaluation (docs/testing.md), like AI_MODEL.
    qdrant_url: str = Field(default="http://localhost:6333", alias="QDRANT_URL")
    # Production Qdrant runs with an API key; local development has none.
    qdrant_api_key: SecretStr | None = Field(default=None, alias="QDRANT_API_KEY")
    embed_model: str | None = Field(default=None, alias="EMBED_MODEL")
    # Seconds one analysis may take. Small models on a laptop CPU need a few minutes.
    ai_timeout_s: float = Field(default=600.0, alias="AI_TIMEOUT_S", gt=0)


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values are read from the environment
