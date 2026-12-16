from __future__ import annotations

from typing import Any

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from tio.analysis.indicators import compute_indicators
from tio.analysis.scanner import scan_anomalies
from tio.backtest.evaluator import SignalEvaluator
from tio.collector.service import CollectorService
from tio.config import AppConfig, get_settings, load_app_config
from tio.db.session import SessionLocal, log_system_event
from tio.demo.service import DemoSimulatorService
from tio.journal.service import JournalService
from tio.notifications.telegram import (
    TelegramNotifier,
    format_anomaly_message,
    format_brief_message,
    format_health_alert,
    format_signal_message,
)
from tio.research.brief import DailyBriefService
from tio.strategies.engine import StrategyEngine, load_closed_candles_df


def run_collector_cycle(
    *,
    collector: CollectorService | None = None,
    strategy_engine: StrategyEngine | None = None,
    notifier: TelegramNotifier | None = None,
    backfill_if_empty: bool = True,
) -> dict[str, Any]:
    """Executes one complete poll -> health check -> anomaly scan -> strategy signal cycle."""
    cfg = load_app_config()
    col = collector or CollectorService(config=cfg)
    eng = strategy_engine or StrategyEngine(config=cfg)
    tg = notifier or TelegramNotifier()
    journal = JournalService(config=cfg)

    with SessionLocal() as db:
        assets = col.sync_watchlist_assets(db)
        eng.sync_cards(db)
        portfolio_state = journal.current_risk_state(db)

        summary: dict[str, Any] = {
            "assets_polled": 0,
            "candles_upserted": 0,
            "signals_created": 0,
            "anomalies_found": 0,
            "unhealthy_assets": [],
        }

        for asset in assets:
            if backfill_if_empty:
                existing_df = load_closed_candles_df(
                    db,
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=cfg.timeframe,
                    limit=5,
                )
                if len(existing_df) < 5:
                    try:
                        summary["candles_upserted"] += col.backfill_asset(db, asset)
                    except Exception as exc:
                        log_system_event(
                            db,
                            level="WARNING",
                            module="scheduler",
                            event_type="backfill_error",
                            message=f"Backfill awal gagal untuk {asset.exchange} {asset.symbol}: {exc}",
                        )

            upserted, health, orderbook = col.poll_asset(db, asset)
            summary["assets_polled"] += 1
            summary["candles_upserted"] += upserted

            if not health.is_healthy:
                summary["unhealthy_assets"].append(f"{asset.exchange}:{asset.symbol}")
                tg.send_text(format_health_alert(health), db=db, event_type="health_alert")
                continue

            raw_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=cfg.timeframe,
                limit=250,
            )
            if len(raw_df) >= 25:
                ind_df = compute_indicators(raw_df, timeframe=cfg.timeframe, strict_closed=True)
                anomalies = scan_anomalies(
                    ind_df,
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=cfg.timeframe,
                )
                summary["anomalies_found"] += len(anomalies)
                for alert in anomalies:
                    log_system_event(
                        db,
                        level="INFO",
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
                    tg.send_text(format_anomaly_message(alert), db=db, event_type="anomaly")

            signals = eng.evaluate_asset(
                db,
                asset,
                freshness=health,
                orderbook=orderbook,
                portfolio_state=portfolio_state,
                require_orderbook=False,
            )
            summary["signals_created"] += len(signals)
            for sig in signals:
                tg.send_text(format_signal_message(sig), db=db, event_type="signal")

        try:
            ac = DemoSimulatorService(config=cfg).check_and_trigger_auto_close(
                db, use_live_tickers=False
            )
            summary["demo_auto_closed"] = len(ac.get("auto_closed_trades", []))
            for item in ac.get("auto_closed_trades", []):
                log_system_event(
                    db,
                    module="demo",
                    event_type="demo_auto_close",
                    message=(
                        f"Demo #{item['trade_id']} {item['symbol']} auto-closed "
                        f"({item['reason']}) @ {item['exit_price']}"
                    ),
                    details=item,
                )
        except Exception as exc:
            log_system_event(
                db,
                level="WARNING",
                module="demo",
                event_type="demo_auto_close_error",
                message=f"Gagal cek auto-close demo: {exc}",
            )

        return summary


def run_evaluation_cycle() -> int:
    evaluator = SignalEvaluator()
    with SessionLocal() as db:
        outcomes = evaluator.evaluate_open_signals(db, horizon_bars=16)
        return len(outcomes)


def run_news_cycle() -> int:
    svc = DailyBriefService()
    with SessionLocal() as db:
        inserted = svc.refresh_and_classify_news(db)
        return len(inserted)


def run_daily_brief_cycle() -> str:
    svc = DailyBriefService()
    tg = TelegramNotifier()
    with SessionLocal() as db:
        brief = svc.generate_and_store(db)
        tg.send_text(format_brief_message(brief), db=db, event_type="daily_brief")
        return brief.headline


class TioScheduler:
    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()
        self.scheduler = AsyncIOScheduler(timezone=get_settings().tz)

    def start(self) -> None:
        if self.scheduler.running:
            return
        self.scheduler.add_job(
            run_collector_cycle,
            "interval",
            seconds=self.config.poll_interval_seconds,
            id="collector_cycle",
            replace_existing=True,
            max_instances=1,
        )
        self.scheduler.add_job(
            run_evaluation_cycle,
            "interval",
            minutes=15,
            id="evaluation_cycle",
            replace_existing=True,
            max_instances=1,
        )
        self.scheduler.add_job(
            run_news_cycle,
            "interval",
            minutes=30,
            id="news_cycle",
            replace_existing=True,
            max_instances=1,
        )
        self.scheduler.add_job(
            run_daily_brief_cycle,
            "cron",
            hour=7,
            minute=0,
            id="daily_brief_cycle",
            replace_existing=True,
        )
        self.scheduler.start()

    def stop(self) -> None:
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)
