from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from tio.api.routes import demo, journal, market, signals
from tio.config import get_settings
from tio.db.session import SessionLocal, init_db
from tio.scheduler.jobs import TioScheduler
from tio.strategies.engine import StrategyEngine


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        StrategyEngine().sync_cards(db)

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
