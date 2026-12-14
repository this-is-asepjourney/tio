from __future__ import annotations

from dataclasses import dataclass, field

from tio.collector.base import OrderBookSnapshot
from tio.config import LiquidityConfig


@dataclass(slots=True)
class LiquidityAssessment:
    is_tradable: bool
    spread_bps: float | None
    bid_depth_1pct: float
    ask_depth_1pct: float
    estimated_slippage_bps: float | None
    reasons: list[str] = field(default_factory=list)


def _walk_book_slippage_bps(
    levels: list[tuple[float, float]],
    mid_price: float,
    target_quote_notional: float,
) -> float | None:
    if not levels or mid_price <= 0 or target_quote_notional <= 0:
        return None
    remaining_quote = target_quote_notional
    total_base = 0.0
    total_quote_spent = 0.0
    for price, qty in levels:
        if price <= 0 or qty <= 0:
            continue
        level_quote = price * qty
        take_quote = min(remaining_quote, level_quote)
        total_quote_spent += take_quote
        total_base += take_quote / price
        remaining_quote -= take_quote
        if remaining_quote <= 1e-9:
            break
    if remaining_quote > 1e-6 or total_base <= 0:
        return 999.0  # Orderbook too thin for reference order
    avg_fill = total_quote_spent / total_base
    return abs(avg_fill - mid_price) / mid_price * 10_000.0


def assess_liquidity(
    orderbook: OrderBookSnapshot | None,
    *,
    quote_asset: str,
    config: LiquidityConfig,
) -> LiquidityAssessment:
    if orderbook is None or not orderbook.bids or not orderbook.asks:
        return LiquidityAssessment(
            is_tradable=False,
            spread_bps=None,
            bid_depth_1pct=0.0,
            ask_depth_1pct=0.0,
            estimated_slippage_bps=None,
            reasons=["Orderbook kosong atau tidak tersedia."],
        )

    best_bid = orderbook.bids[0][0]
    best_ask = orderbook.asks[0][0]
    if best_bid <= 0 or best_ask <= 0 or best_ask < best_bid:
        return LiquidityAssessment(
            is_tradable=False,
            spread_bps=None,
            bid_depth_1pct=0.0,
            ask_depth_1pct=0.0,
            estimated_slippage_bps=None,
            reasons=["Data bid/ask orderbook tidak valid."],
        )

    mid = (best_bid + best_ask) / 2.0
    spread_bps = ((best_ask - best_bid) / mid) * 10_000.0

    bid_depth_1pct = sum(p * q for p, q in orderbook.bids if p >= mid * 0.99)
    ask_depth_1pct = sum(p * q for p, q in orderbook.asks if p <= mid * 1.01)

    is_idr = quote_asset.upper() == "IDR"
    min_depth = config.min_depth_idr if is_idr else config.min_depth_usdt
    ref_order = config.reference_order_idr if is_idr else config.reference_order_usdt

    buy_slip_bps = _walk_book_slippage_bps(orderbook.asks, mid, ref_order)
    sell_slip_bps = _walk_book_slippage_bps(orderbook.bids, mid, ref_order)
    slip_candidates = [s for s in (buy_slip_bps, sell_slip_bps) if s is not None]
    est_slip_bps = max(slip_candidates) if slip_candidates else None

    reasons: list[str] = []
    if spread_bps > config.max_spread_bps:
        reasons.append(
            f"Spread terlalu lebar: {spread_bps:.1f} bps (maks {config.max_spread_bps:.1f} bps)."
        )
    if min(bid_depth_1pct, ask_depth_1pct) < min_depth:
        reasons.append(
            f"Kedalaman orderbook ±1% tipis ({min(bid_depth_1pct, ask_depth_1pct):,.0f} "
            f"{quote_asset} < min {min_depth:,.0f})."
        )
    if est_slip_bps is not None and est_slip_bps > config.max_estimated_slippage_bps:
        reasons.append(
            f"Estimasi slippage tinggi: {est_slip_bps:.1f} bps "
            f"(maks {config.max_estimated_slippage_bps:.1f} bps)."
        )

    return LiquidityAssessment(
        is_tradable=len(reasons) == 0,
        spread_bps=round(spread_bps, 2),
        bid_depth_1pct=round(bid_depth_1pct, 2),
        ask_depth_1pct=round(ask_depth_1pct, 2),
        estimated_slippage_bps=round(est_slip_bps, 2) if est_slip_bps is not None else None,
        reasons=reasons,
    )
