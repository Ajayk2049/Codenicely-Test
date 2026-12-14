"""Async SQLAlchemy engine/session setup and auto table creation."""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

if __package__ in (None, ""):  # executed as a flat module inside /app (Docker)
    from config import settings
else:
    from .config import settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


def _engine_kwargs(url: str) -> dict:
    kwargs: dict = {"future": True, "echo": False}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_pre_ping"] = True
    return kwargs


engine = create_async_engine(settings.database_url, **_engine_kwargs(settings.database_url))
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
SessionLocal = AsyncSessionLocal  # familiar alias


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db(retries: int = 10, delay: float = 1.0) -> None:
    """Create all tables if they do not exist. Retries briefly while Postgres warms up."""
    # Import models so they are registered on Base.metadata before create_all.
    try:
        if __package__ in (None, ""):
            import models as _models  # noqa: F401
        else:
            from . import models as _models  # noqa: F401
    except Exception:  # pragma: no cover - models import is exercised at runtime
        logger.exception("Failed to import models during init_db")

    last_exc: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            logger.info("Database tables ready")
            return
        except Exception as exc:  # e.g. Postgres not accepting connections yet
            last_exc = exc
            logger.warning("init_db attempt %s/%s failed: %s", attempt, retries, exc)
            if attempt < retries:
                await asyncio.sleep(delay)
    raise RuntimeError(f"Could not initialise database after {retries} attempts") from last_exc
