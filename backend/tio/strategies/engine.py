from __future__ import annotations

from datetime import UTC, datetime

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.liquidity import LiquidityAssessment, assess_liquidity
from tio.analysis.regime import classify_regime
from tio.collector.base import OrderBookSnapshot
from tio.collector.health import FreshnessReport, check_db_candle_health
from tio.config import AppConfig, load_app_config
from tio.db.models import Asset, Candle, Signal
from tio.db.session import log_system_event
from tio.risk.advisor import PortfolioRiskState, RiskAdvisor
from tio.strategies.card import TradingStrategy, sync_strategy_cards_to_db
from tio.strategies.mean_reversion import SidewaysRSIBBStrategy
from tio.strategies.trend_following import TrendDonchianMAStrategy


def get_builtin_strategies() -> list[TradingStrategy]:
    return [TrendDonchianMAStrategy(), SidewaysRSIBBStrategy()]


def load_closed_candles_df(
    db: Session,
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    limit: int = 350,
) -> pd.DataFrame:
    rows = db.scalars(
        select(Candle)
        .where(
            Candle.exchange == exchange,
            Candle.symbol == symbol,
            Candle.timeframe == timeframe,
            Candle.is_closed.is_(True),
        )
        .order_by(Candle.open_time.desc())
        .limit(limit)
    ).all()
    if not rows:
        return pd.DataFrame()
    rows = list(reversed(rows))
    return pd.DataFrame(
        [
            {
                "open_time": r.open_time,
                "open": r.open,
                "high": r.high,
                "low": r.low,
                "close": r.close,
                "volume": r.volume,
                "is_closed": r.is_closed,
            }
            for r in rows
        ]
    )


class StrategyEngine:
    """Evaluates registered Strategy Cards strictly on closed, healthy, liquid candles."""

    def __init__(
        self,
        config: AppConfig | None = None,
        strategies: list[TradingStrategy] | None = None,
        risk_advisor: RiskAdvisor | None = None,
    ) -> None:
        self.config = config or load_app_config()
        self.strategies = strategies or get_builtin_strategies()
        self.risk_advisor = risk_advisor or RiskAdvisor(self.config.risk)

    def sync_cards(self, db: Session) -> None:
        sync_strategy_cards_to_db(db, self.strategies)

    def evaluate_asset(
        self,
        db: Session,
        asset: Asset,
        *,
        timeframe: str | None = None,
        freshness: FreshnessReport | None = None,
        orderbook: OrderBookSnapshot | None = None,
        portfolio_state: PortfolioRiskState | None = None,
        now_utc: datetime | None = None,
        require_orderbook: bool = False,
    ) -> list[Signal]:
        tf = timeframe or self.config.timeframe
        report = freshness or check_db_candle_health(
            db,
            exchange=asset.exchange,
            symbol=asset.symbol,
            timeframe=tf,
            now_utc=now_utc,
            max_staleness_minutes=self.config.max_staleness_minutes,
            max_missing_bars_in_lookback=self.config.max_missing_bars_in_lookback,
        )

        # Principle 5: Data basi atau putus = tidak ada sinyal
        if not report.is_healthy:
            log_system_event(
                db,
                level="WARNING",
                module="strategy_engine",
                event_type="signal_blocked_unhealthy_data",
                message=(
                    f"Sinyal ditahan untuk {asset.exchange} {asset.symbol}: "
                    f"{'; '.join(report.reasons)}"
                ),
            )
            return []

        liquidity: LiquidityAssessment | None = None
        if orderbook is not None:
            liquidity = assess_liquidity(
                orderbook,
                quote_asset=asset.quote_asset,
                config=self.config.liquidity,
            )
            if not liquidity.is_tradable:
                log_system_event(
                    db,
                    level="INFO",
                    module="strategy_engine",
                    event_type="signal_skipped_illiquid",
                    message=(
                        f"Pair {asset.exchange} {asset.symbol} dilewati filter likuiditas: "
                        f"{'; '.join(liquidity.reasons)}"
                    ),
                )
                return []
        elif require_orderbook:
            return []

        raw_df = load_closed_candles_df(
            db,
            exchange=asset.exchange,
            symbol=asset.symbol,
            timeframe=tf,
            limit=350,
        )
        if len(raw_df) < 50:
            return []

        df = compute_indicators(raw_df, timeframe=tf, strict_closed=True)
        if len(df) < 50:
            return []

        last_idx = len(df) - 1
        latest_row = df.iloc[last_idx]
        candle_time = latest_row["open_time"]
        if isinstance(candle_time, pd.Timestamp):
            candle_time = candle_time.to_pydatetime()
        if candle_time.tzinfo is None:
            candle_time = candle_time.replace(tzinfo=UTC)

        regime_assessment = classify_regime(latest_row)
        snapshot = extract_latest_snapshot(df)
        portfolio = portfolio_state or PortfolioRiskState(
            total_equity_idr=self.config.risk.default_equity_idr
        )

        created_signals: list[Signal] = []
        for strategy in self.strategies:
            candidate = strategy.evaluate_bar(
                df,
                last_idx,
                regime=regime_assessment.regime,
                risk_config=self.config.risk,
            )
            if candidate is None:
                continue

            existing = db.scalar(
                select(Signal).where(
                    Signal.exchange == asset.exchange,
                    Signal.symbol == asset.symbol,
                    Signal.timeframe == tf,
                    Signal.candle_time == candle_time,
                    Signal.strategy_slug == candidate.strategy_slug,
                )
            )
            if existing is not None:
                continue

            advice = self.risk_advisor.advise(
                base_asset=asset.base_asset,
                quote_asset=asset.quote_asset,
                entry_price=candidate.entry_price,
                invalidation_price=candidate.invalidation_price,
                target_price=candidate.target_price,
                regime=regime_assessment.regime,
                portfolio=portfolio,
            )

            sig = Signal(
                asset_id=asset.id,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=tf,
                candle_time=candle_time,
                strategy_slug=candidate.strategy_slug,
                direction=candidate.direction,
                status="OPEN",
                regime=candidate.regime,
                entry_price=candidate.entry_price,
                invalidation_price=candidate.invalidation_price,
                target_price=candidate.target_price,
                atr=candidate.atr,
                volume_zscore=candidate.volume_zscore,
                spread_bps=liquidity.spread_bps if liquidity else None,
                confidence=candidate.confidence,
                reasons_json=candidate.reasons,
                risk_advice_json=advice.to_dict(),
                indicators_snapshot_json=snapshot,
            )
            db.add(sig)
            db.commit()
            db.refresh(sig)
            created_signals.append(sig)

        return created_signals
