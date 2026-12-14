from __future__ import annotations

from datetime import UTC, datetime

from tests.conftest import make_synthetic_candles_df
from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.liquidity import assess_liquidity
from tio.analysis.regime import classify_regime
from tio.analysis.scanner import scan_anomalies
from tio.collector.base import OrderBookSnapshot
from tio.config import LiquidityConfig


def test_indicators_drop_unclosed_candles() -> None:
    df = make_synthetic_candles_df(80, mode="trend_up")
    df.loc[df.index[-1], "is_closed"] = False
    ind = compute_indicators(df, timeframe="15m", strict_closed=True)
    assert len(ind) == 79
    snap = extract_latest_snapshot(ind)
    for key in ("ema_20", "ema_50", "ma_200", "adx_14", "rsi_14", "atr_14", "vwap_20"):
        assert snap[key] is not None


def test_regime_classification_variants() -> None:
    df_up = compute_indicators(make_synthetic_candles_df(260, mode="trend_up"))
    assert classify_regime(df_up.iloc[-1]).regime == "TRENDING_UP"

    df_side = compute_indicators(make_synthetic_candles_df(260, mode="sideways"))
    assert classify_regime(df_side.iloc[-1]).regime in {"SIDEWAYS", "RISK_OFF"}

    df_risk_off = compute_indicators(make_synthetic_candles_df(120, mode="risk_off"))
    assert classify_regime(df_risk_off.iloc[-1]).regime == "RISK_OFF"


def test_liquidity_assessment_filters_wide_spread_and_thin_book() -> None:
    cfg = LiquidityConfig(
        max_spread_bps=40.0,
        min_depth_idr=50_000_000.0,
        max_estimated_slippage_bps=30.0,
        reference_order_idr=10_000_000.0,
    )
    deep_book = OrderBookSnapshot(
        exchange="indodax",
        symbol="BTC/IDR",
        fetched_at=datetime.now(UTC),
        bids=[(1_000_000_000.0, 0.10), (999_000_000.0, 0.10)],
        asks=[(1_001_000_000.0, 0.10), (1_002_000_000.0, 0.10)],
    )
    ok = assess_liquidity(deep_book, quote_asset="IDR", config=cfg)
    assert ok.is_tradable is True
    assert ok.spread_bps is not None and ok.spread_bps < 40.0

    wide_book = OrderBookSnapshot(
        exchange="indodax",
        symbol="BTC/IDR",
        fetched_at=datetime.now(UTC),
        bids=[(1_000_000_000.0, 0.001)],
        asks=[(1_020_000_000.0, 0.001)],
    )
    bad = assess_liquidity(wide_book, quote_asset="IDR", config=cfg)
    assert bad.is_tradable is False
    assert len(bad.reasons) >= 2


def test_scanner_detects_volume_spike() -> None:
    df = compute_indicators(make_synthetic_candles_df(60, mode="trend_up"))
    alerts = scan_anomalies(df, exchange="indodax", symbol="BTC/IDR", timeframe="15m")
    assert any(a.anomaly_type == "VOLUME_SPIKE" for a in alerts)
