from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.api.routes import demo, journal, market, signals
from tio.config import get_settings, load_app_config
from tio.db.models import Asset
from tio.db.session import SessionLocal, init_db
from tio.scheduler.jobs import TioScheduler
from tio.strategies.engine import StrategyEngine


def _ensure_missing_default_assets(db: Session) -> None:
    """Adds newly configured watchlist pairs if not yet present in DB (preserves soft-deletes)."""
    cfg = load_app_config()
    for item in cfg.watchlist:
        exists = db.scalar(
            select(Asset).where(
                Asset.exchange == item.exchange,
                Asset.symbol == item.symbol,
            )
        )
        if exists is None:
            db.add(
                Asset(
                    exchange=item.exchange,
                    symbol=item.symbol,
                    base_asset=item.base_asset,
                    quote_asset=item.quote_asset,
                    exchange_symbol=item.exchange_symbol,
                    sector=item.sector,
                    is_active=True,
                )
            )
    db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        StrategyEngine().sync_cards(db)
        _ensure_missing_default_assets(db)

    scheduler: TioScheduler | None = None
    if get_settings().enable_scheduler:
        scheduler = TioScheduler()
        scheduler.start()
    app.state.scheduler = scheduler
    try:
        yield
    finally:
        if scheduler is not None:
            scheduler.stop()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Agent Tio API",
        version="0.2.0",
        description="Sistem agent pendukung keputusan trading crypto (Indodax & Tokocrypto, 15m, manual execution).",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins_list(),
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(market.router)
    app.include_router(signals.router)
    app.include_router(journal.router)
    app.include_router(demo.router)
    return app


app = create_app()
