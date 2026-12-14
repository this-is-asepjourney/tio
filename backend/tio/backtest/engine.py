from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from tio.analysis.indicators import compute_indicators
from tio.analysis.regime import classify_regime
from tio.backtest.metrics import BacktestMetrics, SimulatedTrade, compute_backtest_metrics
from tio.collector.base import timeframe_to_seconds
from tio.config import AppConfig, load_app_config
from tio.strategies.card import TradingStrategy
from tio.strategies.engine import get_builtin_strategies


@dataclass(slots=True)
class BacktestResult:
    strategy_slug: str
    exchange: str
    symbol: str
    timeframe: str
    fee_pct_per_side: float
    tax_pct_per_side: float
    slippage_bps_per_side: float
    metrics: BacktestMetrics
    equity_curve: list[dict[str, Any]] = field(default_factory=list)
    trades: list[SimulatedTrade] = field(default_factory=list)


class BacktestEngine:
    """No-lookahead bar-by-bar backtester including exchange fee, Indonesia tax, and slippage."""

    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()
        self.strategies: dict[str, TradingStrategy] = {
            s.card.slug: s for s in get_builtin_strategies()
        }

    def run(
        self,
        raw_df: pd.DataFrame,
        *,
        strategy_slug: str,
        exchange: str,
        symbol: str,
        timeframe: str = "15m",
        initial_equity: float = 100_000_000.0,
        fee_pct: float | None = None,
        tax_pct: float | None = None,
        slippage_bps: float | None = None,
        btc_benchmark_df: pd.DataFrame | None = None,
    ) -> BacktestResult:
        if strategy_slug not in self.strategies:
            raise ValueError(f"Unknown strategy: {strategy_slug}")
        strategy = self.strategies[strategy_slug]

        default_fee = (
            self.config.costs.indodax_fee_pct
            if exchange.lower() == "indodax"
            else self.config.costs.tokocrypto_fee_pct
        )
        fee_rate = (default_fee if fee_pct is None else fee_pct) / 100.0
        tax_rate = (self.config.costs.indonesia_tax_pct if tax_pct is None else tax_pct) / 100.0
        slip_rate = (
            self.config.costs.default_slippage_bps if slippage_bps is None else slippage_bps
        ) / 10_000.0

        df = compute_indicators(raw_df, timeframe=timeframe, strict_closed=True)
        if len(df) < 30:
            return BacktestResult(
                strategy_slug=strategy_slug,
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                fee_pct_per_side=round(fee_rate * 100.0, 4),
                tax_pct_per_side=round(tax_rate * 100.0, 4),
                slippage_bps_per_side=round(slip_rate * 10_000.0, 2),
                metrics=compute_backtest_metrics(
                    [],
                    [initial_equity],
                    initial_equity=initial_equity,
                    btc_buy_and_hold_return_pct=0.0,
                ),
            )

        # BTC Buy & Hold return over the exact same timestamp range
        bench = (
            btc_benchmark_df if btc_benchmark_df is not None and not btc_benchmark_df.empty else df
        )
        bench_first = float(bench["close"].iloc[0])
        bench_last = float(bench["close"].iloc[-1])
        # Apply entry + exit fee/tax to buy-and-hold benchmark for fair comparison
        btc_bh_net = 0.0
        if bench_first > 0:
            gross_ratio = bench_last / bench_first
            cost_drag = (1.0 - fee_rate - tax_rate) * (1.0 - fee_rate - tax_rate)
            btc_bh_net = (gross_ratio * cost_drag - 1.0) * 100.0

        equity = initial_equity
        equity_series: list[float] = [initial_equity]
        equity_curve: list[dict[str, Any]] = []
        trades: list[SimulatedTrade] = []

        open_pos: dict[str, Any] | None = None
        pending_candidate: Any | None = None

        risk_pct = self.config.risk.risk_per_trade_pct / 100.0

        for idx in range(len(df)):
            row = df.iloc[idx]
            bar_time_str = str(row["open_time"])
            bar_open = float(row["open"])
            bar_high = float(row["high"])
            bar_low = float(row["low"])
            bar_close = float(row["close"])

            # 1) Execute pending signal from bar t-1 at bar t open + slippage (no lookahead)
            if pending_candidate is not None and open_pos is None and bar_open > 0:
                fill_entry = bar_open * (1.0 + slip_rate)
                stop_dist = max(fill_entry - pending_candidate.invalidation_price, bar_open * 0.005)
                risk_amt = equity * risk_pct
                qty = risk_amt / stop_dist
                max_notional = equity * 0.95
                if qty * fill_entry > max_notional:
                    qty = max_notional / fill_entry
                entry_notional = qty * fill_entry
                entry_cost = entry_notional * (fee_rate + tax_rate)
                equity -= entry_cost
                open_pos = {
                    "entry_time": bar_time_str,
                    "entry_price": fill_entry,
                    "invalidation_price": pending_candidate.invalidation_price,
                    "target_price": pending_candidate.target_price,
                    "quantity": qty,
                    "entry_cost": entry_cost,
                    "planned_risk": stop_dist * qty,
                }
                pending_candidate = None

            # 2) Check open position exit on current bar (conservative: stop checked before target)
            if open_pos is not None:
                exit_price: float | None = None
                exit_reason = ""
                if bar_low <= open_pos["invalidation_price"]:
                    exit_price = open_pos["invalidation_price"] * (1.0 - slip_rate)
                    exit_reason = "INVALIDATION_STOP"
                elif bar_high >= open_pos["target_price"]:
                    exit_price = open_pos["target_price"] * (1.0 - slip_rate)
                    exit_reason = "TARGET_HIT"
                elif idx == len(df) - 1:
                    exit_price = bar_close * (1.0 - slip_rate)
                    exit_reason = "END_OF_WINDOW"

                if exit_price is not None:
                    qty = open_pos["quantity"]
                    exit_notional = qty * exit_price
                    exit_cost = exit_notional * (fee_rate + tax_rate)
                    gross_pnl = (exit_price - open_pos["entry_price"]) * qty
                    total_cost = open_pos["entry_cost"] + exit_cost
                    net_pnl = gross_pnl - total_cost
                    equity += gross_pnl - exit_cost
                    ret_pct = (
                        (net_pnl / (open_pos["entry_price"] * qty)) * 100.0
                        if open_pos["entry_price"] * qty > 0
                        else 0.0
                    )
                    r_mult = (
                        net_pnl / open_pos["planned_risk"] if open_pos["planned_risk"] > 0 else 0.0
                    )
                    trades.append(
                        SimulatedTrade(
                            entry_time=open_pos["entry_time"],
                            exit_time=bar_time_str,
                            entry_price=round(open_pos["entry_price"], 6),
                            exit_price=round(exit_price, 6),
                            invalidation_price=round(open_pos["invalidation_price"], 6),
                            target_price=round(open_pos["target_price"], 6),
                            quantity=round(qty, 8),
                            gross_pnl=round(gross_pnl, 4),
                            total_cost=round(total_cost, 4),
                            net_pnl=round(net_pnl, 4),
                            return_pct=round(ret_pct, 3),
                            r_multiple=round(r_mult, 3),
                            exit_reason=exit_reason,
                        )
                    )
                    open_pos = None

            # Mark-to-market equity for curve
            mtm_equity = equity
            if open_pos is not None:
                mtm_equity += (bar_close - open_pos["entry_price"]) * open_pos["quantity"]
            equity_series.append(mtm_equity)
            equity_curve.append({"time": bar_time_str, "equity": round(mtm_equity, 2)})

            # 3) Evaluate strategy on closed bar idx -> schedules entry on idx+1 open
            if open_pos is None and pending_candidate is None and idx < len(df) - 1:
                regime_assess = classify_regime(row)
                pending_candidate = strategy.evaluate_bar(
                    df,
                    idx,
                    regime=regime_assess.regime,
                    risk_config=self.config.risk,
                )

        bars_per_year = (365.0 * 86400.0) / float(timeframe_to_seconds(timeframe))
        metrics = compute_backtest_metrics(
            trades,
            equity_series,
            initial_equity=initial_equity,
            btc_buy_and_hold_return_pct=btc_bh_net,
            bars_per_year=bars_per_year,
        )
        return BacktestResult(
            strategy_slug=strategy_slug,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            fee_pct_per_side=round(fee_rate * 100.0, 4),
            tax_pct_per_side=round(tax_rate * 100.0, 4),
            slippage_bps_per_side=round(slip_rate * 10_000.0, 2),
            metrics=metrics,
            equity_curve=equity_curve,
            trades=trades,
        )
