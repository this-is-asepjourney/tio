from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.backtest.engine import BacktestEngine
from tio.config import AppConfig
from tio.db.models import Strategy


@dataclass(slots=True)
class WalkForwardFold:
    fold: int
    bars: int
    total_trades: int
    win_rate_pct: float
    expectancy_r: float
    total_return_pct: float
    btc_buy_and_hold_return_pct: float
    max_drawdown_pct: float


@dataclass(slots=True)
class WalkForwardSummary:
    strategy_slug: str
    folds: list[WalkForwardFold] = field(default_factory=list)
    avg_oos_expectancy_r: float = 0.0
    avg_oos_return_pct: float = 0.0
    avg_oos_btc_return_pct: float = 0.0
    oos_beats_btc_folds: int = 0
    total_folds: int = 0
    recommendation: str = "NEEDS_MORE_DATA"

    def to_dict(self) -> dict[str, Any]:
        return {
            "strategy_slug": self.strategy_slug,
            "avg_oos_expectancy_r": self.avg_oos_expectancy_r,
            "avg_oos_return_pct": self.avg_oos_return_pct,
            "avg_oos_btc_return_pct": self.avg_oos_btc_return_pct,
            "oos_beats_btc_folds": self.oos_beats_btc_folds,
            "total_folds": self.total_folds,
            "recommendation": self.recommendation,
            "folds": [
                {
                    "fold": f.fold,
                    "bars": f.bars,
                    "total_trades": f.total_trades,
                    "win_rate_pct": f.win_rate_pct,
                    "expectancy_r": f.expectancy_r,
                    "total_return_pct": f.total_return_pct,
                    "btc_buy_and_hold_return_pct": f.btc_buy_and_hold_return_pct,
                    "max_drawdown_pct": f.max_drawdown_pct,
                }
                for f in self.folds
            ],
        }


def run_walk_forward(
    raw_df: pd.DataFrame,
    *,
    strategy_slug: str,
    exchange: str,
    symbol: str,
    timeframe: str = "15m",
    n_splits: int = 3,
    config: AppConfig | None = None,
    btc_benchmark_df: pd.DataFrame | None = None,
    db: Session | None = None,
) -> WalkForwardSummary:
    """Runs sequential out-of-sample walk-forward folds and optionally saves summary to DB."""
    if raw_df.empty or len(raw_df) < 120:
        return WalkForwardSummary(strategy_slug=strategy_slug)

    engine = BacktestEngine(config=config)
    total_len = len(raw_df)
    fold_size = max(60, total_len // (n_splits + 1))

    folds: list[WalkForwardFold] = []
    for k in range(1, n_splits + 1):
        start_idx = max(0, k * fold_size - 55)  # warmup bars for indicators without lookahead
        end_idx = min(total_len, (k + 1) * fold_size)
        if end_idx - start_idx < 65:
            continue
        sub_df = raw_df.iloc[start_idx:end_idx].copy()
        sub_btc = (
            btc_benchmark_df.iloc[start_idx:end_idx].copy()
            if btc_benchmark_df is not None and len(btc_benchmark_df) >= end_idx
            else None
        )
        res = engine.run(
            sub_df,
            strategy_slug=strategy_slug,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            btc_benchmark_df=sub_btc,
        )
        folds.append(
            WalkForwardFold(
                fold=k,
                bars=len(sub_df),
                total_trades=res.metrics.total_trades,
                win_rate_pct=res.metrics.win_rate_pct,
                expectancy_r=res.metrics.expectancy_r,
                total_return_pct=res.metrics.total_return_pct,
                btc_buy_and_hold_return_pct=res.metrics.btc_buy_and_hold_return_pct,
                max_drawdown_pct=res.metrics.max_drawdown_pct,
            )
        )

    if not folds:
        return WalkForwardSummary(strategy_slug=strategy_slug)

    avg_exp = round(sum(f.expectancy_r for f in folds) / len(folds), 3)
    avg_ret = round(sum(f.total_return_pct for f in folds) / len(folds), 2)
    avg_btc = round(sum(f.btc_buy_and_hold_return_pct for f in folds) / len(folds), 2)
    beats = sum(1 for f in folds if f.total_return_pct >= f.btc_buy_and_hold_return_pct)

    rec = "ACTIVE" if avg_exp > 0 and beats >= max(1, len(folds) // 2) else "STOP_OR_REVIEW"
    summary = WalkForwardSummary(
        strategy_slug=strategy_slug,
        folds=folds,
        avg_oos_expectancy_r=avg_exp,
        avg_oos_return_pct=avg_ret,
        avg_oos_btc_return_pct=avg_btc,
        oos_beats_btc_folds=beats,
        total_folds=len(folds),
        recommendation=rec,
    )

    if db is not None:
        row = db.scalar(select(Strategy).where(Strategy.slug == strategy_slug))
        if row is not None:
            row.validation_summary_json = summary.to_dict()
            db.commit()

    return summary
