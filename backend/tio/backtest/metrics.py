from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


@dataclass(slots=True)
class SimulatedTrade:
    entry_time: str
    exit_time: str
    entry_price: float
    exit_price: float
    invalidation_price: float
    target_price: float
    quantity: float
    gross_pnl: float
    total_cost: float
    net_pnl: float
    return_pct: float
    r_multiple: float
    exit_reason: str


@dataclass(slots=True)
class BacktestMetrics:
    total_trades: int
    win_rate_pct: float
    expectancy_r: float
    expectancy_pct: float
    profit_factor: float
    max_drawdown_pct: float
    sharpe_ratio: float
    sortino_ratio: float
    total_return_pct: float
    btc_buy_and_hold_return_pct: float
    excess_return_vs_btc_pct: float
    underperforms_btc_benchmark: bool
    recommendation: str


def compute_backtest_metrics(
    trades: list[SimulatedTrade],
    equity_curve: list[float],
    *,
    initial_equity: float,
    btc_buy_and_hold_return_pct: float,
    bars_per_year: float = 365.0 * 96.0,
) -> BacktestMetrics:
    if not equity_curve:
        equity_curve = [initial_equity]

    final_equity = equity_curve[-1]
    total_return_pct = ((final_equity - initial_equity) / initial_equity) * 100.0

    # Max drawdown from equity curve
    peak = equity_curve[0]
    max_dd = 0.0
    for eq in equity_curve:
        if eq > peak:
            peak = eq
        if peak > 0:
            dd = ((peak - eq) / peak) * 100.0
            if dd > max_dd:
                max_dd = dd

    # Bar-by-bar Sharpe & Sortino
    sharpe = 0.0
    sortino = 0.0
    if len(equity_curve) > 2:
        eq_arr = np.array(equity_curve, dtype=float)
        rets = np.diff(eq_arr) / np.where(eq_arr[:-1] > 0, eq_arr[:-1], 1.0)
        mean_ret = float(np.mean(rets))
        std_ret = float(np.std(rets, ddof=1))
        if std_ret > 1e-12:
            sharpe = (mean_ret / std_ret) * math.sqrt(bars_per_year)
        downside = rets[rets < 0]
        if len(downside) > 0:
            down_std = float(np.sqrt(np.mean(downside**2)))
            if down_std > 1e-12:
                sortino = (mean_ret / down_std) * math.sqrt(bars_per_year)

    total_trades = len(trades)
    if total_trades == 0:
        excess = total_return_pct - btc_buy_and_hold_return_pct
        return BacktestMetrics(
            total_trades=0,
            win_rate_pct=0.0,
            expectancy_r=0.0,
            expectancy_pct=0.0,
            profit_factor=0.0,
            max_drawdown_pct=round(max_dd, 2),
            sharpe_ratio=round(sharpe, 2),
            sortino_ratio=round(sortino, 2),
            total_return_pct=round(total_return_pct, 2),
            btc_buy_and_hold_return_pct=round(btc_buy_and_hold_return_pct, 2),
            excess_return_vs_btc_pct=round(excess, 2),
            underperforms_btc_benchmark=excess < 0.0,
            recommendation="STOP_OR_REVIEW" if excess < 0.0 else "NO_TRADES",
        )

    wins = [t for t in trades if t.net_pnl > 0]
    losses = [t for t in trades if t.net_pnl <= 0]
    win_rate = (len(wins) / total_trades) * 100.0
    expectancy_r = sum(t.r_multiple for t in trades) / total_trades
    expectancy_pct = sum(t.return_pct for t in trades) / total_trades

    gross_win = sum(t.net_pnl for t in wins)
    gross_loss = abs(sum(t.net_pnl for t in losses))
    if gross_loss > 0:
        profit_factor = gross_win / gross_loss
    elif gross_win > 0:
        profit_factor = 99.0
    else:
        profit_factor = 0.0

    excess = total_return_pct - btc_buy_and_hold_return_pct
    underperforms = excess < 0.0
    should_stop = expectancy_r <= 0.0 or underperforms

    return BacktestMetrics(
        total_trades=total_trades,
        win_rate_pct=round(win_rate, 2),
        expectancy_r=round(expectancy_r, 3),
        expectancy_pct=round(expectancy_pct, 3),
        profit_factor=round(profit_factor, 2),
        max_drawdown_pct=round(max_dd, 2),
        sharpe_ratio=round(sharpe, 2),
        sortino_ratio=round(sortino, 2),
        total_return_pct=round(total_return_pct, 2),
        btc_buy_and_hold_return_pct=round(btc_buy_and_hold_return_pct, 2),
        excess_return_vs_btc_pct=round(excess, 2),
        underperforms_btc_benchmark=underperforms,
        recommendation="STOP_OR_REVIEW" if should_stop else "ACTIVE",
    )
