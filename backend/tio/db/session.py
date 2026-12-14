from __future__ import annotations

from collections.abc import Generator
from functools import lru_cache
from typing import Any

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from tio.config import get_settings
from tio.db.models import Base, SystemLog


def create_db_engine(database_url: str | None = None) -> Engine:
    url = database_url or get_settings().database_url
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    return create_engine(url, pool_pre_ping=True, connect_args=connect_args)


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    return create_db_engine()


@lru_cache(maxsize=1)
def get_session_factory() -> sessionmaker[Session]:
    return sessionmaker(
        bind=get_engine(), autoflush=False, autocommit=False, expire_on_commit=False
    )


def SessionLocal() -> Session:
    return get_session_factory()()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db(engine: Engine | None = None) -> None:
    target_engine = engine or get_engine()
    Base.metadata.create_all(bind=target_engine)
    if target_engine.dialect.name == "postgresql":
        with target_engine.begin() as conn:
            try:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS timescaledb;"))
                conn.execute(
                    text(
                        "SELECT create_hypertable('candles', 'open_time', "
                        "if_not_exists => TRUE, migrate_data => TRUE);"
                    )
                )
            except Exception:
                # Fallback gracefully if running on plain PostgreSQL without TimescaleDB
                pass


def log_system_event(
    db: Session,
    *,
    module: str,
    event_type: str,
    message: str,
    level: str = "INFO",
    details: dict[str, Any] | None = None,
) -> SystemLog:
    entry = SystemLog(
        level=level.upper(),
        module=module,
        event_type=event_type,
        message=message,
        details_json=details,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry
