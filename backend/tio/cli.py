from __future__ import annotations

import asyncio
import math
from datetime import UTC, datetime, timedelta

import typer
import uvicorn
from sqlalchemy import select

from tio.analysis.indicators import compute_indicators
from tio.analysis.scanner import scan_anomalies
from tio.backtest.engine import BacktestEngine
from tio.backtest.evaluator import SignalEvaluator
from tio.collector.base import CandleDTO
from tio.collector.service import CollectorService, upsert_candles
from tio.config import get_settings, load_app_config
from tio.db.models import Asset, NewsItem, Signal
from tio.db.session import SessionLocal, init_db, log_system_event
from tio.journal.service import JournalService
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
    """Mengisi data demo realistis (350 candle 15m, sinyal, berita, jurnal, dan brief)."""
    init_db()
    cfg = load_app_config()
    now = datetime.now(UTC).replace(second=0, microsecond=0)
    # Align to last 15m closed boundary
    minute_floor = (now.minute // 15) * 15
    last_close = now.replace(minute=minute_floor)
    bars = 350

    with SessionLocal() as db:
        col = CollectorService(config=cfg)
        assets = col.sync_watchlist_assets(db)
        eng = StrategyEngine(config=cfg)
        eng.sync_cards(db)

        for idx_asset, asset in enumerate(assets):
            base_price = (
                1_500_000_000.0
                if asset.symbol == "BTC/IDR"
                else 52_000_000.0
                if asset.symbol == "ETH/IDR"
                else 3_200_000.0
                if asset.symbol == "SOL/IDR"
                else 16_200.0
                if asset.symbol == "USDT/IDR"
                else 93_000.0
                if asset.symbol == "BTC/USDT"
                else 3_200.0
                if asset.symbol == "ETH/USDT"
                else 195.0
            )
            candles: list[CandleDTO] = []
            price = base_price
            for i in range(bars):
                open_time = last_close - timedelta(minutes=15 * (bars - i))
                # Create sideways then trending up structure + periodic dip/breakout
                if i < 200:
                    drift = 0.0012 * math.sin(i / 6.0)
                else:
                    drift = 0.0018 + 0.0012 * math.sin(i / 4.0)
                if i == bars - 1:
                    drift = 0.012 if idx_asset % 2 == 0 else -0.002
                o = price
                c = max(1.0, o * (1.0 + drift))
                spread = abs(c - o) + o * 0.0022
                h = max(o, c) + spread * 0.6
                low_p = min(o, c) - spread * 0.5
                vol = (
                    12.0
                    + (idx_asset + 1) * 2.0
                    + (28.0 if i == bars - 1 else 2.5 * abs(math.cos(i)))
                )
                candles.append(
                    CandleDTO(
                        exchange=asset.exchange,
                        symbol=asset.symbol,
                        timeframe=cfg.timeframe,
                        open_time=open_time,
                        open=round(o, 4),
                        high=round(h, 4),
                        low=round(low_p, 4),
                        close=round(c, 4),
                        volume=round(vol, 4),
                        is_closed=True,
                    )
                )
                price = c
            upsert_candles(db, candles)

            # Evaluate scanner & strategy engine on latest bar
            raw_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=cfg.timeframe,
                limit=350,
            )
            ind_df = compute_indicators(raw_df, timeframe=cfg.timeframe)
            for alert in scan_anomalies(
                ind_df,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=cfg.timeframe,
            ):
                log_system_event(
                    db,
                    module="scanner",
                    event_type="anomaly",
                    message=alert.message,
                    details={
                        "exchange": alert.exchange,
                        "symbol": alert.symbol,
                        "timeframe": alert.timeframe,
                        "anomaly_type": alert.anomaly_type,
                        "severity": alert.severity,
                        "volume_zscore": alert.volume_zscore,
                        "price_change_pct": alert.price_change_pct,
                        "candle_time": alert.candle_time.isoformat(),
                    },
                )
            eng.evaluate_asset(db, asset, now_utc=now)

        # Ensure at least 1 signal + 1 evaluated outcome + 1 journal trade for demo UX
        first_asset = assets[0]
        if db.scalar(select(Signal).limit(1)) is None:
            sig = Signal(
                asset_id=first_asset.id,
                exchange=first_asset.exchange,
                symbol=first_asset.symbol,
                timeframe=cfg.timeframe,
                candle_time=last_close - timedelta(minutes=15 * 20),
                strategy_slug="trend_donchian_ma",
                direction="LONG",
                status="OPEN",
                regime="TRENDING_UP",
                entry_price=1_520_000_000.0,
                invalidation_price=1_495_000_000.0,
                target_price=1_565_000_000.0,
                atr=12_500_000.0,
                volume_zscore=1.85,
                spread_bps=12.4,
                confidence=0.76,
                reasons_json=[
                    "Regime TRENDING_UP (ADX=29.4, Close > MA200)",
                    "Breakout Donchian 20-bar dengan volume z-score 1.85",
                ],
                risk_advice_json={
                    "risk_per_trade_pct": 0.75,
                    "suggested_quantity": 0.03,
                    "suggested_allocation_pct": 45.6,
                    "risk_reward_ratio": 1.8,
                    "warnings": [],
                },
                indicators_snapshot_json={"rsi_14": 61.2, "adx_14": 29.4},
            )
            db.add(sig)
            db.commit()
            SignalEvaluator().evaluate_open_signals(db, horizon_bars=16)

        # Sample news
        demo_news = [
            (
                "CoinDesk",
                "Bitcoin Institutional Spot Inflows Rise Amid Steady Macro Liquidity",
                "https://example.com/news/btc-inflows-demo",
                "Bitcoin",
                "BULLISH",
                0.75,
            ),
            (
                "Cointelegraph",
                "Ethereum Rollup Throughput Hits New Milestone as L2 Fees Stay Low",
                "https://example.com/news/eth-l2-demo",
                "Ethereum/L2",
                "BULLISH",
                0.65,
            ),
        ]
        for src, title, url, sector, sent, score in demo_news:
            if db.scalar(select(NewsItem).where(NewsItem.url == url)) is None:
                db.add(
                    NewsItem(
                        source=src,
                        title=title,
                        url=url,
                        published_at=now - timedelta(hours=2),
                        raw_summary=title,
                        sector=sector,
                        sentiment=sent,
                        impact_score=score,
                        llm_summary=title,
                    )
                )
        db.commit()

        journal = JournalService(config=cfg)
        if db.scalar(select(Asset).limit(1)) is not None:
            existing_trades = journal.current_risk_state(db)
            if existing_trades.open_positions_count == 0:
                tr = journal.create_trade(
                    db,
                    exchange="indodax",
                    symbol="BTC/IDR",
                    side="BUY",
                    entry_price=1_505_000_000.0,
                    quantity=0.01,
                    fee_amount=45_150.0,
                    tax_amount=31_605.0,
                    invalidation_price=1_485_000_000.0,
                    notes="Demo manual entry mengikuti sinyal trend.",
                )
                journal.close_trade(
                    db,
                    tr.id,
                    exit_price=1_535_000_000.0,
                    exit_fee_amount=46_050.0,
                    exit_tax_amount=32_235.0,
                )
            journal.compute_portfolio_snapshot(db)

        DailyBriefService(config=cfg).generate_and_store(db)

    typer.echo(
        "Demo seed selesai: aset, candle 15m, sinyal, berita, jurnal, dan brief siap dipakai."
    )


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
