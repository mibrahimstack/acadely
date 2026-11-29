"""Environment-based configuration. Values come only from the environment or the root .env file."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT_ENV, extra="ignore")

    environment: str = Field(default="development", alias="NODE_ENV")
    log_level: str = Field(default="info", alias="LOG_LEVEL")
    # Shared secret that web/worker send as a bearer token. Never logged.
    ai_engine_token: SecretStr = Field(alias="AI_ENGINE_TOKEN", min_length=32)
    mongodb_uri: str = Field(default="mongodb://localhost:27017", alias="MONGODB_URI")
    mongodb_db: str = Field(default="acadely", alias="MONGODB_DB")


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values are read from the environment
