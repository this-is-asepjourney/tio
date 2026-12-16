from __future__ import annotations

import math
import random
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from tio.analysis.advisor import RealtimeAdvisorService
from tio.analysis.indicators import compute_indicators
from tio.analysis.scanner import scan_anomalies
from tio.backtest.evaluator import SignalEvaluator
from tio.collector.base import CandleDTO
from tio.collector.live import LiveMarketService
from tio.collector.service import CollectorService, upsert_candles
from tio.config import AppConfig, load_app_config
from tio.db.models import Asset, Candle, JournalTrade, NewsItem, Signal, SystemLog
from tio.db.session import log_system_event
from tio.journal.service import JournalService
from tio.research.brief import DailyBriefService
from tio.research.llm import LLMClient
from tio.risk.advisor import RiskAdvisor
from tio.strategies.engine import StrategyEngine, load_closed_candles_df

_BASE_PRICES: dict[str, float] = {
    "BTC/IDR": 1_500_000_000.0,
    "ETH/IDR": 52_000_000.0,
    "SOL/IDR": 3_200_000.0,
    "BNB/IDR": 8_050_000.0,
    "AVAX/IDR": 103_100.0,
    "XRP/IDR": 13_785.0,
    "ADA/IDR": 6_500.0,
    "SUI/IDR": 9_913.0,
    "TON/IDR": 52_000.0,
    "ARB/IDR": 1_833.0,
    "OP/IDR": 12_500.0,
    "POL/IDR": 4_200.0,
    "LINK/IDR": 240_000.0,
    "AAVE/IDR": 3_100_000.0,
    "SHIB/IDR": 0.0584,
    "DOGE/IDR": 827.0,
    "PEPE/IDR": 0.0654,
    "RENDER/IDR": 68_000.0,
    "USDT/IDR": 16_200.0,
    "BTC/USDT": 93_000.0,
    "ETH/USDT": 3_200.0,
    "SOL/USDT": 195.0,
    "BNB/USDT": 590.0,
    "AVAX/USDT": 22.5,
    "XRP/USDT": 2.1,
    "SHIB/USDT": 0.000014,
    "DOGE/USDT": 0.18,
}


def _round_candle_px(val: float) -> float:
    if val < 1.0:
        return round(val, 8)
    if val < 1_000.0:
        return round(val, 4)
    return round(val, 2)

_UNSET = object()


class DemoSimulatorService:
    """Provides interactive paper-trading simulation with SL/TP checks and market bar stepping."""

    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()
        self.journal = JournalService(config=self.config)
        self.risk_advisor = RiskAdvisor(config=self.config.risk)
        self.live_market = LiveMarketService()

    def get_usdt_idr_rate(self, db: Session) -> float:
        """Returns latest closed Indodax USDT/IDR price, or configured fallback."""
        px = self.journal.get_latest_price(
            db, exchange="indodax", symbol="USDT/IDR", timeframe=self.config.timeframe
        )
        if px is not None and px > 1_000.0:
            return float(px)
        return float(self.config.risk.usdt_idr_fallback_rate)

    def get_demo_settings(self, db: Session) -> dict[str, Any]:
        """Reads persisted demo account settings from the latest SystemLog entry."""
        defaults: dict[str, Any] = {
            "initial_capital_idr": float(self.config.risk.default_equity_idr),
            "display_currency": "IDR",
            "auto_close_enabled": True,
            "trailing_stop_pct": None,
        }
        latest = db.scalar(
            select(SystemLog)
            .where(SystemLog.module == "demo", SystemLog.event_type == "demo_settings")
            .order_by(SystemLog.id.desc())
            .limit(1)
        )
        if latest and isinstance(latest.details_json, dict):
            raw = latest.details_json
            cap = raw.get("initial_capital_idr")
            if cap is not None and float(cap) > 0:
                defaults["initial_capital_idr"] = float(cap)
            disp = str(raw.get("display_currency") or "IDR").upper()
            if disp in {"IDR", "USD", "DUAL"}:
                defaults["display_currency"] = disp
            if "auto_close_enabled" in raw:
                defaults["auto_close_enabled"] = bool(raw["auto_close_enabled"])
            tr = raw.get("trailing_stop_pct")
            defaults["trailing_stop_pct"] = float(tr) if tr is not None and float(tr) > 0 else None
        return defaults

    def update_demo_settings(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
        initial_capital_usd: float | None = None,
        display_currency: str | None = None,
        auto_close_enabled: bool | None = None,
        trailing_stop_pct: float | None | object = _UNSET,
        reset_trades: bool = False,
    ) -> dict[str, Any]:
        """Persists custom demo virtual balance, currency preference, and auto-close settings."""
        settings = self.get_demo_settings(db)
        rate = self.get_usdt_idr_rate(db)

        if initial_capital_idr is not None:
            settings["initial_capital_idr"] = round(float(initial_capital_idr), 2)
        elif initial_capital_usd is not None:
            settings["initial_capital_idr"] = round(float(initial_capital_usd) * rate, 2)

        if display_currency is not None:
            disp = display_currency.upper()
            if disp in {"IDR", "USD", "DUAL"}:
                settings["display_currency"] = disp

        if auto_close_enabled is not None:
            settings["auto_close_enabled"] = bool(auto_close_enabled)

        if trailing_stop_pct is not _UNSET:
            if trailing_stop_pct is None or float(trailing_stop_pct) <= 0:
                settings["trailing_stop_pct"] = None
            else:
                settings["trailing_stop_pct"] = round(float(trailing_stop_pct), 2)

        log_system_event(
            db,
            module="demo",
            event_type="demo_settings",
            message=(
                f"Demo settings updated: modal={settings['initial_capital_idr']:,.0f} IDR, "
                f"currency={settings['display_currency']}, auto_close={settings['auto_close_enabled']}"
            ),
            details=settings,
        )

        if reset_trades:
            db.execute(delete(JournalTrade).where(JournalTrade.is_demo.is_(True)))
            db.commit()

        return self.get_demo_summary(db)

    def seed_demo_environment(
        self,
        db: Session,
        *,
        reset_candles: bool = False,
        initial_capital_idr: float | None = None,
    ) -> dict[str, Any]:
        now = datetime.now(UTC).replace(second=0, microsecond=0)
        minute_floor = (now.minute // 15) * 15
        last_close = now.replace(minute=minute_floor)
        bars = 350

        col = CollectorService(config=self.config)
        assets = col.sync_watchlist_assets(db)
        eng = StrategyEngine(config=self.config)
        eng.sync_cards(db)

        if reset_candles:
            db.execute(delete(Candle))
            db.commit()

        candles_seeded = 0
        signals_created = 0

        for idx_asset, asset in enumerate(assets):
            existing_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=self.config.timeframe,
                limit=60,
            )
            if len(existing_df) < 60 or reset_candles:
                base_price = _BASE_PRICES.get(asset.symbol, 100.0)
                candles: list[CandleDTO] = []
                price = base_price
                for i in range(bars):
                    open_time = last_close - timedelta(minutes=15 * (bars - i))
                    if i < 200:
                        drift = 0.0012 * math.sin(i / 6.0)
                    else:
                        drift = 0.0018 + 0.0012 * math.sin(i / 4.0)
                    if i == bars - 1:
                        drift = 0.012 if idx_asset % 2 == 0 else -0.002
                    o = price
                    c = max(1e-8, o * (1.0 + drift))
                    spread = abs(c - o) + o * 0.0022
                    h = max(o, c) + spread * 0.6
                    low_p = max(1e-8, min(o, c) - spread * 0.5)
                    vol = (
                        12.0
                        + (idx_asset + 1) * 2.0
                        + (28.0 if i == bars - 1 else 2.5 * abs(math.cos(i)))
                    )
                    candles.append(
                        CandleDTO(
                            exchange=asset.exchange,
                            symbol=asset.symbol,
                            timeframe=self.config.timeframe,
                            open_time=open_time,
                            open=_round_candle_px(o),
                            high=_round_candle_px(h),
                            low=_round_candle_px(low_p),
                            close=_round_candle_px(c),
                            volume=round(vol, 4),
                            is_closed=True,
                        )
                    )
                    price = c
                candles_seeded += upsert_candles(db, candles)

            raw_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=self.config.timeframe,
                limit=350,
            )
            if len(raw_df) >= 25:
                ind_df = compute_indicators(raw_df, timeframe=self.config.timeframe)
                for alert in scan_anomalies(
                    ind_df,
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=self.config.timeframe,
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
            new_sigs = eng.evaluate_asset(db, asset, now_utc=now)
            signals_created += len(new_sigs)

        # Ensure starter signals exist for immediate demo exploration
        if db.scalar(select(Signal).limit(1)) is None and assets:
            first = assets[0]
            px = self.journal.get_latest_price(
                db, exchange=first.exchange, symbol=first.symbol, timeframe=self.config.timeframe
            ) or _BASE_PRICES.get(first.symbol, 1_500_000_000.0)
            sig = Signal(
                asset_id=first.id,
                exchange=first.exchange,
                symbol=first.symbol,
                timeframe=self.config.timeframe,
                candle_time=last_close - timedelta(minutes=15 * 20),
                strategy_slug="trend_donchian_ma",
                direction="LONG",
                status="OPEN",
                regime="TRENDING_UP",
                entry_price=round(px * 0.992, 4),
                invalidation_price=round(px * 0.975, 4),
                target_price=round(px * 1.022, 4),
                atr=round(px * 0.0085, 4),
                volume_zscore=1.85,
                spread_bps=12.4,
                confidence=0.78,
                reasons_json=[
                    "Regime TRENDING_UP (ADX=29.4, Close > MA200)",
                    "Breakout Donchian 20-bar dengan volume z-score 1.85",
                ],
                risk_advice_json={
                    "risk_per_trade_pct": 0.75,
                    "suggested_quantity": 0.025,
                    "suggested_allocation_pct": 37.5,
                    "risk_reward_ratio": 1.8,
                    "warnings": [],
                },
                indicators_snapshot_json={"rsi_14": 61.2, "adx_14": 29.4},
            )
            db.add(sig)
            db.commit()
            SignalEvaluator().evaluate_open_signals(db, horizon_bars=16)
            signals_created += 1

        # Seed sample RSS news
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

        # Seed 1 closed real journal sample if empty
        if db.scalar(select(JournalTrade).where(JournalTrade.is_demo.is_(False)).limit(1)) is None:
            btc_px = self.journal.get_latest_price(
                db, exchange="indodax", symbol="BTC/IDR", timeframe=self.config.timeframe
            ) or 1_505_000_000.0
            real_tr = self.journal.create_trade(
                db,
                exchange="indodax",
                symbol="BTC/IDR",
                side="BUY",
                entry_price=round(btc_px * 0.985, 2),
                quantity=0.01,
                invalidation_price=round(btc_px * 0.968, 2),
                target_price=round(btc_px * 1.015, 2),
                is_demo=False,
                notes="Contoh jurnal transaksi manual mengikuti sinyal trend.",
            )
            self.journal.close_trade(
                db,
                real_tr.id,
                exit_price=round(btc_px * 1.005, 2),
            )
        self.journal.compute_portfolio_snapshot(
            db, initial_capital_idr=initial_capital_idr, is_demo=False
        )

        # Seed 1 closed + 1 open demo trade if no demo trades exist
        if db.scalar(select(JournalTrade).where(JournalTrade.is_demo.is_(True)).limit(1)) is None:
            btc_px = self.journal.get_latest_price(
                db, exchange="indodax", symbol="BTC/IDR", timeframe=self.config.timeframe
            ) or 1_500_000_000.0
            eth_px = self.journal.get_latest_price(
                db, exchange="indodax", symbol="ETH/IDR", timeframe=self.config.timeframe
            ) or 52_000_000.0

            demo_closed = self.journal.create_trade(
                db,
                exchange="indodax",
                symbol="BTC/IDR",
                side="BUY",
                entry_price=round(btc_px * 0.982, 2),
                quantity=0.02,
                invalidation_price=round(btc_px * 0.965, 2),
                target_price=round(btc_px * 1.012, 2),
                is_demo=True,
                notes="Latihan demo #1: ambil breakout sesuai Risk Sizing 0.75%.",
            )
            self.journal.close_trade(
                db,
                demo_closed.id,
                exit_price=round(btc_px * 1.004, 2),
                notes="Latihan demo #1 selesai profit setelah fee & pajak.",
            )

            self.journal.create_trade(
                db,
                exchange="indodax",
                symbol="ETH/IDR",
                side="BUY",
                entry_price=round(eth_px * 0.996, 2),
                quantity=0.15,
                invalidation_price=round(eth_px * 0.972, 2),
                target_price=round(eth_px * 1.032, 2),
                is_demo=True,
                notes="Posisi demo aktif — coba tombol 'Simulasi +1 Candle' atau 'Tutup di Harga Pasar'.",
            )

        if db.scalar(select(NewsItem).limit(1)) is not None:
            DailyBriefService(config=self.config).generate_and_store(db)

        if initial_capital_idr is not None:
            self.update_demo_settings(db, initial_capital_idr=initial_capital_idr)

        return {
            "assets_count": len(assets),
            "candles_seeded": candles_seeded,
            "signals_created": signals_created,
            "summary": self.get_demo_summary(db, initial_capital_idr=initial_capital_idr),
        }

    def open_demo_position(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        side: str = "BUY",
        order_type: str = "MARKET",
        entry_price: float | None = None,
        quantity: float | None = None,
        notional_idr: float | None = None,
        notional_usd: float | None = None,
        risk_pct: float | None = None,
        invalidation_price: float | None = None,
        target_price: float | None = None,
        auto_close_enabled: bool | None = None,
        trailing_stop_pct: float | None = None,
        signal_id: int | None = None,
        emotions_tag: str = "latihan_demo",
        notes: str = "",
    ) -> dict[str, Any]:
        if signal_id is not None:
            sig = db.get(Signal, signal_id)
            if sig is not None:
                exchange = sig.exchange
                symbol = sig.symbol
                if invalidation_price is None:
                    invalidation_price = sig.invalidation_price
                if target_price is None:
                    target_price = sig.target_price

        market_px = self.journal.get_latest_price(
            db, exchange=exchange, symbol=symbol, timeframe=self.config.timeframe
        )
        if order_type.upper() == "MARKET" and entry_price is None:
            try:
                live_tk = self.live_market.get_live_ticker(
                    db, exchange=exchange, symbol=symbol, live=False
                )
                if live_tk and live_tk.last_price > 0:
                    market_px = live_tk.last_price
            except Exception:
                pass
        px = entry_price or market_px or _BASE_PRICES.get(symbol, 100.0)

        if invalidation_price is None:
            invalidation_price = round(px * 0.975, 6)
        if target_price is None:
            target_price = round(px * 1.035, 6)

        if auto_close_enabled is not None or trailing_stop_pct is not None:
            self.update_demo_settings(
                db,
                auto_close_enabled=auto_close_enabled,
                trailing_stop_pct=(
                    trailing_stop_pct if trailing_stop_pct is not None else _UNSET
                ),
            )

        settings = self.get_demo_settings(db)
        cap_idr = float(settings["initial_capital_idr"])
        usdt_idr_rate = self.get_usdt_idr_rate(db)
        risk_state = self.journal.current_risk_state(db, base_equity_idr=cap_idr, is_demo=True)
        quote_asset = symbol.split("/")[1].upper() if "/" in symbol else "IDR"
        base_asset = symbol.split("/")[0].upper() if "/" in symbol else symbol.upper()
        is_idr = quote_asset == "IDR"

        if quantity is None or quantity <= 0:
            if notional_idr is not None and notional_idr > 0:
                notional_quote = notional_idr if is_idr else (notional_idr / usdt_idr_rate)
                quantity = round(notional_quote / px, 6)
            elif notional_usd is not None and notional_usd > 0:
                notional_quote = (notional_usd * usdt_idr_rate) if is_idr else notional_usd
                quantity = round(notional_quote / px, 6)
            else:
                use_risk_pct = risk_pct or self.config.risk.risk_per_trade_pct
                rate = 1.0 if is_idr else usdt_idr_rate
                equity_quote = max(risk_state.total_equity_idr / rate, 1.0)
                risk_amount = equity_quote * (use_risk_pct / 100.0)
                stop_dist = abs(px - invalidation_price)
                if stop_dist <= 0:
                    stop_dist = px * 0.02
                quantity = round(risk_amount / stop_dist, 6)

        if quantity <= 0:
            raise ValueError("Jumlah koin (quantity) harus lebih besar dari 0.")

        # Validate demo cash sufficiency (including fee + tax)
        summary_before = self.journal.compute_portfolio_metrics(
            db, initial_capital_idr=cap_idr, is_demo=True
        )
        fee_rate, tax_rate = self.journal._default_fee_tax_rates(exchange)
        order_notional_quote = px * quantity
        order_cost_quote = order_notional_quote * (1.0 + fee_rate + tax_rate)
        order_cost_idr = order_cost_quote if is_idr else (order_cost_quote * usdt_idr_rate)
        cash_idr = float(summary_before["cash_idr"])
        if order_cost_idr > cash_idr * 1.005:
            raise ValueError(
                f"Saldo kas demo tidak cukup: butuh ~Rp {order_cost_idr:,.0f}, "
                f"tersedia Rp {cash_idr:,.0f}. Kurangi ukuran posisi atau naikkan saldo demo."
            )

        advice = self.risk_advisor.advise(
            base_asset=base_asset,
            quote_asset=quote_asset,
            entry_price=px,
            invalidation_price=invalidation_price,
            target_price=target_price,
            regime="TRENDING_UP",
            portfolio=risk_state,
        )

        order_prefix = f"[{order_type.upper()}]"
        clean_notes = notes.strip()
        final_notes = (
            f"{order_prefix} {clean_notes}".strip()
            if clean_notes
            else f"{order_prefix} Order simulasi demo"
        )
        if trailing_stop_pct and trailing_stop_pct > 0:
            final_notes += f" (Trailing {trailing_stop_pct}%)"

        trade = self.journal.create_trade(
            db,
            exchange=exchange,
            symbol=symbol,
            side=side,
            entry_price=px,
            quantity=quantity,
            signal_id=signal_id,
            invalidation_price=invalidation_price,
            target_price=target_price,
            is_demo=True,
            auto_calculate_costs=True,
            emotions_tag=emotions_tag,
            notes=final_notes,
        )
        return {
            "trade": self.journal.enrich_trade(db, trade),
            "risk_warnings": advice.warnings,
            "summary": self.get_demo_summary(db),
        }

    def update_demo_trade(
        self,
        db: Session,
        trade_id: int,
        *,
        invalidation_price: float | None = None,
        target_price: float | None = None,
        notes: str | None = None,
    ) -> dict[str, Any]:
        """Updates SL/TP/notes on an open demo trade for live auto-close management."""
        trade = db.get(JournalTrade, trade_id)
        if trade is None or not trade.is_demo:
            raise ValueError(f"Posisi demo #{trade_id} tidak ditemukan.")
        if trade.status != "OPEN":
            raise ValueError(f"Posisi demo #{trade_id} sudah ditutup.")

        if invalidation_price is not None:
            if invalidation_price >= trade.entry_price and trade.side.upper() == "BUY":
                raise ValueError("Stop Loss harus lebih rendah dari harga entry untuk posisi BUY.")
            trade.invalidation_price = round(float(invalidation_price), 6)
            trade.planned_risk_amount = round(
                abs(trade.entry_price - trade.invalidation_price) * trade.quantity, 4
            )
        if target_price is not None:
            if target_price <= trade.entry_price and trade.side.upper() == "BUY":
                raise ValueError("Target Profit harus lebih tinggi dari harga entry untuk posisi BUY.")
            trade.target_price = round(float(target_price), 6)
        if notes is not None:
            trade.notes = notes

        db.commit()
        db.refresh(trade)
        return {
            "trade": self.journal.enrich_trade(db, trade),
            "summary": self.get_demo_summary(db),
        }

    def check_and_trigger_auto_close(
        self,
        db: Session,
        *,
        live_prices: dict[str, float] | None = None,
        use_live_tickers: bool = False,
    ) -> dict[str, Any]:
        """Checks all open demo trades against live or latest closed prices and triggers SL/TP/Trailing."""
        settings = self.get_demo_settings(db)
        if not settings.get("auto_close_enabled", True):
            return {
                "auto_close_enabled": False,
                "checked_count": 0,
                "auto_closed_trades": [],
                "trailing_updates": [],
                "summary": self.get_demo_summary(db),
            }

        open_trades = db.scalars(
            select(JournalTrade).where(
                JournalTrade.is_demo.is_(True),
                JournalTrade.status == "OPEN",
            )
        ).all()

        trailing_pct = settings.get("trailing_stop_pct")
        prices_map = live_prices or {}
        auto_closed: list[dict[str, Any]] = []
        trailing_updates: list[dict[str, Any]] = []

        for tr in open_trades:
            key = f"{tr.exchange}:{tr.symbol}"
            current_px = prices_map.get(key) or prices_map.get(tr.symbol)
            if (current_px is None or current_px <= 0) and use_live_tickers:
                try:
                    tk = self.live_market.get_live_ticker(
                        db, exchange=tr.exchange, symbol=tr.symbol, live=True
                    )
                    if tk and tk.last_price > 0:
                        current_px = tk.last_price
                except Exception:
                    current_px = None
            if current_px is None or current_px <= 0:
                current_px = self.journal.get_latest_price(
                    db, exchange=tr.exchange, symbol=tr.symbol, timeframe=self.config.timeframe
                )
            if current_px is None or current_px <= 0:
                continue

            if trailing_pct is not None and float(trailing_pct) > 0 and current_px > tr.entry_price:
                candidate_sl = round(current_px * (1.0 - float(trailing_pct) / 100.0), 6)
                if tr.invalidation_price is None or candidate_sl > tr.invalidation_price:
                    tr.invalidation_price = candidate_sl
                    tr.planned_risk_amount = round(
                        abs(tr.entry_price - candidate_sl) * tr.quantity, 4
                    )
                    db.commit()
                    trailing_updates.append(
                        {
                            "trade_id": tr.id,
                            "symbol": tr.symbol,
                            "new_sl": candidate_sl,
                            "mark_price": round(float(current_px), 6),
                        }
                    )

            trigger_reason = ""
            if tr.invalidation_price is not None and current_px <= tr.invalidation_price:
                trigger_reason = "STOP_LOSS"
            elif tr.target_price is not None and current_px >= tr.target_price:
                trigger_reason = "TAKE_PROFIT"

            if trigger_reason:
                closed = self.journal.close_trade(
                    db,
                    tr.id,
                    exit_price=float(current_px),
                    auto_calculate_costs=True,
                    notes=f"Auto-Close Live ({trigger_reason}) @ {current_px}",
                )
                auto_closed.append(
                    {
                        "trade_id": closed.id,
                        "symbol": closed.symbol,
                        "reason": trigger_reason,
                        "exit_price": closed.exit_price,
                        "realized_pnl": closed.realized_pnl,
                    }
                )

        return {
            "auto_close_enabled": True,
            "checked_count": len(open_trades),
            "auto_closed_trades": auto_closed,
            "trailing_updates": trailing_updates,
            "summary": self.get_demo_summary(db),
        }

    def review_demo_ticket(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        timeframe: str = "15m",
        order_type: str = "MARKET",
        entry_price: float,
        invalidation_price: float | None,
        target_price: float | None,
        quantity: float,
        trailing_stop_pct: float | None = None,
        include_llm: bool = True,
    ) -> dict[str, Any]:
        """Evaluates a prospective demo order ticket against risk rules & Gemini AI."""
        summary = self.get_demo_summary(db)
        usdt_idr_rate = float(summary["usdt_idr_rate"])
        equity_idr = float(summary["total_equity_idr"])
        cash_idr = float(summary["cash_idr"])

        quote_asset = symbol.split("/")[1].upper() if "/" in symbol else "IDR"
        is_idr = quote_asset == "IDR"
        fee_rate, tax_rate = self.journal._default_fee_tax_rates(exchange)
        one_side_cost = fee_rate + tax_rate
        break_even_price = round(
            entry_price * (1.0 + one_side_cost) / max(1.0 - one_side_cost, 0.01),
            6,
        )

        notional_quote = entry_price * quantity
        notional_idr = notional_quote if is_idr else (notional_quote * usdt_idr_rate)
        notional_usd = (notional_quote / usdt_idr_rate) if is_idr else notional_quote
        est_cost_quote = notional_quote * one_side_cost
        total_entry_cost_idr = notional_idr * (1.0 + one_side_cost)
        cash_sufficient = total_entry_cost_idr <= cash_idr * 1.005

        stop_dist_quote = (
            max(0.0, entry_price - invalidation_price)
            if invalidation_price is not None
            else 0.0
        )
        reward_dist_quote = (
            max(0.0, target_price - entry_price)
            if target_price is not None
            else 0.0
        )
        max_loss_quote = stop_dist_quote * quantity + (est_cost_quote * 2)
        max_loss_idr = max_loss_quote if is_idr else (max_loss_quote * usdt_idr_rate)
        risk_pct_of_equity = round((max_loss_idr / max(equity_idr, 1.0)) * 100.0, 2)
        allocation_pct = round((notional_idr / max(equity_idr, 1.0)) * 100.0, 2)
        rr = (
            round(reward_dist_quote / stop_dist_quote, 2)
            if stop_dist_quote > 0 and reward_dist_quote > 0
            else 0.0
        )
        tp_above_break_even = bool(target_price is not None and target_price > break_even_price)

        market_verdict = "WATCH_WAIT"
        market_score = 0
        market_regime = "SIDEWAYS"
        ma200_locked = False
        stop_atr_multiple: float | None = None
        try:
            adv = RealtimeAdvisorService(config=self.config).analyze(
                db,
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                live=False,
                include_llm=False,
            )
            market_verdict = str(adv["verdict"])
            market_score = int(adv["readiness_score"])
            market_regime = str(adv["regime"])
            ma200_locked = bool(adv["trade_plan"].get("ma200_locked", False))
            atr = adv["latest_indicators"].get("atr_14")
            if atr and float(atr) > 0 and stop_dist_quote > 0:
                stop_atr_multiple = round(stop_dist_quote / float(atr), 2)
        except Exception:
            pass

        facts = {
            "exchange": exchange,
            "symbol": symbol,
            "timeframe": timeframe,
            "order_type": order_type,
            "entry_price": entry_price,
            "invalidation_price": invalidation_price,
            "target_price": target_price,
            "break_even_price": break_even_price,
            "quantity": quantity,
            "notional_idr": round(notional_idr, 2),
            "notional_usd": round(notional_usd, 2),
            "allocation_pct": allocation_pct,
            "risk_pct_of_equity": risk_pct_of_equity,
            "risk_reward_ratio": rr,
            "stop_atr_multiple": stop_atr_multiple,
            "tp_above_break_even": tp_above_break_even,
            "cash_sufficient": cash_sufficient,
            "trailing_stop_pct": trailing_stop_pct,
            "regime": market_regime,
            "market_verdict": market_verdict,
            "readiness_score": market_score,
            "ma200_locked": ma200_locked,
        }

        llm = LLMClient()
        review = (
            llm.review_demo_ticket(db, ticket_facts=facts)
            if include_llm
            else llm._deterministic_demo_ticket_review(facts)
        )
        return {
            **review.model_dump(),
            "metrics": facts,
            "market_verdict": market_verdict,
            "market_readiness_score": market_score,
            "market_regime": market_regime,
        }

    def close_demo_position(
        self,
        db: Session,
        trade_id: int,
        *,
        exit_price: float | None = None,
        notes: str | None = None,
    ) -> dict[str, Any]:
        trade = db.get(JournalTrade, trade_id)
        if trade is None or not trade.is_demo:
            raise ValueError(f"Posisi demo #{trade_id} tidak ditemukan.")
        px = exit_price or self.journal.get_latest_price(
            db, exchange=trade.exchange, symbol=trade.symbol, timeframe=self.config.timeframe
        ) or trade.entry_price
        closed = self.journal.close_trade(
            db,
            trade_id,
            exit_price=px,
            auto_calculate_costs=True,
            notes=notes,
        )
        return {
            "trade": self.journal.enrich_trade(db, closed),
            "summary": self.get_demo_summary(db),
        }

    def simulate_next_bars(
        self,
        db: Session,
        *,
        bars: int = 1,
        scenario: str = "neutral",
    ) -> dict[str, Any]:
        assets = db.scalars(select(Asset).where(Asset.is_active.is_(True))).all()
        if not assets:
            self.seed_demo_environment(db)
            assets = db.scalars(select(Asset).where(Asset.is_active.is_(True))).all()

        eng = StrategyEngine(config=self.config)
        auto_closed: list[dict[str, Any]] = []
        price_updates: list[dict[str, Any]] = []
        new_signals_count = 0
        new_anomalies_count = 0

        drift_map = {
            "bullish": (0.0055, 0.004),
            "bearish": (-0.0055, 0.004),
            "volatile": (0.0, 0.015),
            "neutral": (0.0008, 0.0045),
        }
        mean_drift, vol_sigma = drift_map.get(scenario.lower(), (0.0008, 0.0045))

        settings = self.get_demo_settings(db)
        auto_close_on = bool(settings.get("auto_close_enabled", True))
        trailing_pct = settings.get("trailing_stop_pct")

        for asset in assets:
            latest_candle = db.scalar(
                select(Candle)
                .where(
                    Candle.exchange == asset.exchange,
                    Candle.symbol == asset.symbol,
                    Candle.timeframe == self.config.timeframe,
                    Candle.is_closed.is_(True),
                )
                .order_by(Candle.open_time.desc())
                .limit(1)
            )
            if latest_candle is None:
                continue

            cur_time = latest_candle.open_time
            cur_close = latest_candle.close
            prev_close = cur_close
            generated_bars: list[CandleDTO] = []

            for _ in range(bars):
                cur_time = cur_time + timedelta(minutes=15)
                pct_move = mean_drift + random.gauss(0.0, vol_sigma)
                if scenario == "volatile" and random.random() < 0.35:
                    pct_move *= 1.8
                o = cur_close
                c = max(1e-8, o * (1.0 + pct_move))
                wick = max(abs(c - o), o * (vol_sigma * 0.8))
                h = max(o, c) + wick * random.uniform(0.35, 0.95)
                low_p = max(1e-8, min(o, c) - wick * random.uniform(0.35, 0.95))
                vol = max(
                    5.0,
                    latest_candle.volume * random.uniform(0.8, 1.5)
                    * (1.7 if abs(pct_move) > vol_sigma * 1.4 else 1.0),
                )
                dto = CandleDTO(
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=self.config.timeframe,
                    open_time=cur_time,
                    open=_round_candle_px(o),
                    high=_round_candle_px(h),
                    low=_round_candle_px(low_p),
                    close=_round_candle_px(c),
                    volume=round(vol, 4),
                    is_closed=True,
                )
                generated_bars.append(dto)
                cur_close = c

                # Check open demo positions on this asset for Trailing Stop & SL / TP trigger
                if auto_close_on:
                    open_demos = db.scalars(
                        select(JournalTrade).where(
                            JournalTrade.is_demo.is_(True),
                            JournalTrade.status == "OPEN",
                            JournalTrade.exchange == asset.exchange,
                            JournalTrade.symbol == asset.symbol,
                        )
                    ).all()
                    for tr in open_demos:
                        if (
                            trailing_pct is not None
                            and float(trailing_pct) > 0
                            and dto.high > tr.entry_price
                        ):
                            cand_sl = round(dto.high * (1.0 - float(trailing_pct) / 100.0), 6)
                            if tr.invalidation_price is None or cand_sl > tr.invalidation_price:
                                tr.invalidation_price = cand_sl
                                tr.planned_risk_amount = round(
                                    abs(tr.entry_price - cand_sl) * tr.quantity, 4
                                )
                                db.commit()

                        trigger_px: float | None = None
                        reason = ""
                        if tr.invalidation_price is not None and dto.low <= tr.invalidation_price:
                            trigger_px = tr.invalidation_price
                            reason = "STOP_LOSS"
                        elif tr.target_price is not None and dto.high >= tr.target_price:
                            trigger_px = tr.target_price
                            reason = "TAKE_PROFIT"

                        if trigger_px is not None:
                            closed = self.journal.close_trade(
                                db,
                                tr.id,
                                exit_price=trigger_px,
                                auto_calculate_costs=True,
                                notes=f"Auto-close simulasi ({reason}) @ {trigger_px}",
                                exit_time=cur_time,
                            )
                            auto_closed.append(
                                {
                                    "trade_id": closed.id,
                                    "symbol": closed.symbol,
                                    "reason": reason,
                                    "exit_price": closed.exit_price,
                                    "realized_pnl": closed.realized_pnl,
                                }
                            )

            upsert_candles(db, generated_bars)
            chg_pct = ((cur_close - prev_close) / prev_close * 100.0) if prev_close > 0 else 0.0
            price_updates.append(
                {
                    "exchange": asset.exchange,
                    "symbol": asset.symbol,
                    "new_close": round(cur_close, 4),
                    "change_pct": round(chg_pct, 3),
                }
            )

            raw_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=self.config.timeframe,
                limit=350,
            )
            if len(raw_df) >= 25:
                ind_df = compute_indicators(raw_df, timeframe=self.config.timeframe)
                anomalies = scan_anomalies(
                    ind_df,
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=self.config.timeframe,
                )
                new_anomalies_count += len(anomalies)
                for alert in anomalies:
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
            sim_now = cur_time + timedelta(minutes=16)
            sigs = eng.evaluate_asset(
                db,
                asset,
                now_utc=sim_now,
                portfolio_state=self.journal.current_risk_state(db, is_demo=True),
            )
            new_signals_count += len(sigs)

        SignalEvaluator().evaluate_open_signals(db, horizon_bars=16)
        return {
            "bars_simulated": bars,
            "scenario": scenario,
            "price_updates": price_updates,
            "auto_closed_trades": auto_closed,
            "new_signals_count": new_signals_count,
            "new_anomalies_count": new_anomalies_count,
            "summary": self.get_demo_summary(db),
        }

    def get_demo_summary(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
    ) -> dict[str, Any]:
        settings = self.get_demo_settings(db)
        cap = (
            float(initial_capital_idr)
            if initial_capital_idr is not None
            else float(settings["initial_capital_idr"])
        )
        metrics = self.journal.compute_portfolio_metrics(
            db, initial_capital_idr=cap, is_demo=True
        )
        demo_trades = db.scalars(
            select(JournalTrade)
            .where(JournalTrade.is_demo.is_(True))
            .order_by(JournalTrade.entry_time.desc())
        ).all()
        enriched = [self.journal.enrich_trade(db, tr) for tr in demo_trades]
        return {
            **metrics,
            "usdt_idr_rate": round(self.get_usdt_idr_rate(db), 2),
            "settings": settings,
            "open_trades": [t for t in enriched if t["status"] == "OPEN"],
            "closed_trades": [t for t in enriched if t["status"] == "CLOSED"],
        }

    def reset_demo_account(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
        initial_capital_usd: float | None = None,
    ) -> dict[str, Any]:
        if initial_capital_idr is not None or initial_capital_usd is not None:
            return self.update_demo_settings(
                db,
                initial_capital_idr=initial_capital_idr,
                initial_capital_usd=initial_capital_usd,
                reset_trades=True,
            )
        db.execute(delete(JournalTrade).where(JournalTrade.is_demo.is_(True)))
        db.commit()
        return self.get_demo_summary(db)
