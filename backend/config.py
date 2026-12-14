"""Application settings, read from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "") or default)
    except (TypeError, ValueError):
        return default


@dataclass
class Settings:
    app_name: str = os.getenv("APP_NAME", "PulseSync RCA")
    database_url: str = os.getenv(
        "DATABASE_URL",
        "postgresql+asyncpg://pulsesync:pulsesync@postgres:5432/pulsesync",
    )
    redis_url: str = os.getenv("REDIS_URL", "redis://redis:6379/0")
    jwt_secret_key: str = (
        os.getenv("SECRET_KEY")
        or os.getenv("JWT_SECRET_KEY")
        or os.getenv("JWT_SECRET")
        or "pulsesync-dev-secret-change-in-production"
    )
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "HS256")
    access_token_expire_minutes: int = field(
        default_factory=lambda: _int_env("ACCESS_TOKEN_EXPIRE_MINUTES", 60 * 24)
    )
    # Stripped: an empty/whitespace key is treated as "no OpenAI key" and the
    # RCA agent uses its deterministic fallback path (see rca_agent.py).
    openai_api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", "").strip())
    openai_model: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini") or "gpt-4o-mini"
    uploads_dir: Path = field(default_factory=lambda: Path(__file__).resolve().parent / "uploads")
    cors_allow_origins: list[str] = field(default_factory=lambda: ["*"])


settings = Settings()

# Flat aliases (handy for imports/tests that expect module-level constants).
DATABASE_URL = settings.database_url
REDIS_URL = settings.redis_url
SECRET_KEY = settings.jwt_secret_key
JWT_SECRET_KEY = settings.jwt_secret_key
OPENAI_API_KEY = settings.openai_api_key
OPENAI_MODEL = settings.openai_model
