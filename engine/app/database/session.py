"""Database engine, session factory, and Alembic migration runner."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from alembic.config import Config
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.core.config import EngineSettings, get_settings

_engine_cache: dict[str, Engine] = {}
_sessionmaker_cache: dict[str, sessionmaker[Session]] = {}


def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA synchronous=NORMAL;")
    cursor.close()


def get_engine(settings: EngineSettings | None = None) -> Engine:
    resolved = settings or get_settings()
    url = resolved.resolved_database_url()
    if url not in _engine_cache:
        connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
        engine = create_engine(url, connect_args=connect_args, future=True)
        if url.startswith("sqlite"):
            event.listen(engine, "connect", _set_sqlite_pragmas)
        _engine_cache[url] = engine
        _sessionmaker_cache[url] = sessionmaker(
            bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
        )
    return _engine_cache[url]


def get_session_factory(settings: EngineSettings | None = None) -> sessionmaker[Session]:
    resolved = settings or get_settings()
    url = resolved.resolved_database_url()
    if url not in _sessionmaker_cache:
        get_engine(resolved)
    return _sessionmaker_cache[url]


def run_migrations(settings: EngineSettings | None = None) -> None:
    """Run Alembic migrations up to head for the configured database URL."""
    resolved = settings or get_settings()
    url = resolved.resolved_database_url()
    engine_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(engine_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(engine_root / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a transactional SQLAlchemy session."""
    factory = get_session_factory()
    session = factory()
    try:
        yield session
    finally:
        session.close()


def reset_engine_cache() -> None:
    """Dispose cached engines (used in test isolation)."""
    for engine in _engine_cache.values():
        engine.dispose()
    _engine_cache.clear()
    _sessionmaker_cache.clear()
