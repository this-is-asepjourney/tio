from __future__ import annotations

import asyncio

import typer
import uvicorn

from tio.backtest.engine import BacktestEngine
from tio.backtest.evaluator import SignalEvaluator
from tio.collector.service import CollectorService
from tio.config import get_settings, load_app_config
from tio.db.session import SessionLocal, init_db
from tio.research.brief import DailyBriefService
from tio.scheduler.jobs import TioScheduler, run_collector_cycle
from tio.strategies.engine import StrategyEngine, load_closed_candles_df

app = typer.Typer(help="CLI Agent Tio — Crypto Decision-Support Agent.")


@app.command("init-db")
def cmd_init_db() -> None:
    """Inisialisasi tabel database dan sinkronkan watchlist & kartu strategi."""
    init_db()
    with SessionLocal() as db:
        CollectorService().sync_watchlist_assets(db)
        StrategyEngine().sync_cards(db)
    typer.echo("Database Agent Tio berhasil diinisialisasi.")


@app.command("demo-seed")
def cmd_demo_seed() -> None:
    """Mengisi data demo realistis (350 candle 15m, sinyal, berita, jurnal, demo trade, dan brief)."""
    init_db()
    cfg = load_app_config()
    from tio.demo.service import DemoSimulatorService

    with SessionLocal() as db:
        DemoSimulatorService(config=cfg).seed_demo_environment(db)

    typer.echo("Demo seed selesai: aset, candle 15m, sinyal, berita, jurnal, demo trade, dan brief siap dipakai.")


@app.command("backfill")
def cmd_backfill(bars: int = 400) -> None:
    """Backfill data historis Indodax & Tokocrypto dari API publik."""
    init_db()
    col = CollectorService()
    with SessionLocal() as db:
        assets = col.sync_watchlist_assets(db)
        for asset in assets:
            n = col.backfill_asset(db, asset, bars=bars)
            typer.echo(f"{asset.exchange} {asset.symbol}: {n} candle di-upsert.")


@app.command("collect")
def cmd_collect() -> None:
    """Jalankan satu siklus collector, scanner, dan strategy engine."""
    init_db()
    res = run_collector_cycle(backfill_if_empty=True)
    typer.echo(f"Siklus collector selesai: {res}")


@app.command("backtest")
def cmd_backtest(
    strategy: str = "trend_donchian_ma",
    exchange: str = "indodax",
    symbol: str = "BTC/IDR",
) -> None:
    """Jalankan backtest strategi pada data di database."""
    init_db()
    with SessionLocal() as db:
        df = load_closed_candles_df(
            db, exchange=exchange, symbol=symbol, timeframe="15m", limit=1000
        )
        res = BacktestEngine().run(df, strategy_slug=strategy, exchange=exchange, symbol=symbol)
    typer.echo(f"Backtest {strategy} {exchange} {symbol}: {res.metrics}")


@app.command("evaluate")
def cmd_evaluate(horizon_bars: int = 16) -> None:
    """Evaluasi hasil sinyal OPEN terhadap candle berikutnya."""
    init_db()
    with SessionLocal() as db:
        outcomes = SignalEvaluator().evaluate_open_signals(db, horizon_bars=horizon_bars)
    typer.echo(f"{len(outcomes)} sinyal dievaluasi.")


@app.command("brief")
def cmd_brief() -> None:
    """Generate Daily Market Brief terbaru."""
    init_db()
    with SessionLocal() as db:
        brief = DailyBriefService().generate_and_store(db)
    typer.echo(f"Brief tersimpan: {brief.headline}")


@app.command("serve")
def cmd_serve(host: str | None = None, port: int | None = None) -> None:
    """Jalankan API server FastAPI."""
    settings = get_settings()
    bind_host = host or settings.api_bind_host
    bind_port = port or settings.api_port
    uvicorn.run("tio.api.main:app", host=bind_host, port=bind_port, reload=False)


@app.command("worker")
def cmd_worker() -> None:
    """Jalankan worker scheduler 24 jam (untuk mini PC / Docker)."""
    init_db()
    with SessionLocal() as db:
        CollectorService().sync_watchlist_assets(db)
        StrategyEngine().sync_cards(db)

    async def _run() -> None:
        sched = TioScheduler()
        sched.start()
        typer.echo("Worker Agent Tio berjalan (Tekan Ctrl+C untuk berhenti)...")
        try:
            while True:
                await asyncio.sleep(3600)
        except (KeyboardInterrupt, asyncio.CancelledError):
            sched.stop()

    asyncio.run(_run())
