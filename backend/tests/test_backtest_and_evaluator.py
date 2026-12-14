from __future__ import annotations

from datetime import UTC, datetime, timedelta

from tests.conftest import df_to_dtos, make_synthetic_candles_df
from tio.backtest.engine import BacktestEngine
from tio.backtest.evaluator import SignalEvaluator
from tio.backtest.walkforward import run_walk_forward
from tio.collector.service import upsert_candles
from tio.db.models import Asset, Signal


def test_backtest_deducts_fees_taxes_slippage_and_compares_btc() -> None:
    df = make_synthetic_candles_df(260, mode="trend_up")
    # Inject a clear mid-series Donchian breakout candle so BacktestEngine enters on bar 121
    df.loc[df.index[120], "close"] = float(df.loc[df.index[119], "high"]) * 1.01
    df.loc[df.index[120], "high"] = float(df.loc[df.index[120], "close"]) * 1.002
    df.loc[df.index[120], "volume"] = 45.0
    engine = BacktestEngine()
    low_cost = engine.run(
        df,
        strategy_slug="trend_donchian_ma",
        exchange="indodax",
        symbol="BTC/IDR",
        fee_pct=0.0,
        tax_pct=0.0,
        slippage_bps=0.0,
    )
    with_cost = engine.run(
        df,
        strategy_slug="trend_donchian_ma",
        exchange="indodax",
        symbol="BTC/IDR",
        fee_pct=0.30,
        tax_pct=0.21,
        slippage_bps=15.0,
    )
    assert with_cost.metrics.total_trades >= 1
    assert with_cost.metrics.total_return_pct <= low_cost.metrics.total_return_pct
    assert isinstance(with_cost.metrics.btc_buy_and_hold_return_pct, float)
    assert with_cost.metrics.recommendation in {"ACTIVE", "STOP_OR_REVIEW"}


def test_walk_forward_saves_summary(db_session) -> None:
    df = make_synthetic_candles_df(300, mode="trend_up")
    summary = run_walk_forward(
        df,
        strategy_slug="trend_donchian_ma",
        exchange="indodax",
        symbol="BTC/IDR",
        n_splits=3,
        db=db_session,
    )
    assert summary.total_folds >= 2
    assert summary.recommendation in {"ACTIVE", "STOP_OR_REVIEW"}


def test_signal_evaluator_computes_mfe_mae_and_r_multiple(db_session) -> None:
    asset = Asset(
        exchange="indodax",
        symbol="BTC/IDR",
        base_asset="BTC",
        quote_asset="IDR",
        exchange_symbol="btcidr",
    )
    db_session.add(asset)
    db_session.commit()
    db_session.refresh(asset)

    base_time = datetime(2026, 12, 14, 0, 0, tzinfo=UTC)
    df = make_synthetic_candles_df(
        30,
        mode="trend_up",
        start_price=1_000_000_000.0,
        end_time=base_time + timedelta(minutes=15 * 29),
    )
    upsert_candles(db_session, df_to_dtos(df))

    sig_time = df.iloc[5]["open_time"].to_pydatetime()
    sig_entry = float(df.iloc[5]["close"])
    sig = Signal(
        asset_id=asset.id,
        exchange="indodax",
        symbol="BTC/IDR",
        timeframe="15m",
        candle_time=sig_time,
        strategy_slug="trend_donchian_ma",
        direction="LONG",
        status="OPEN",
        regime="TRENDING_UP",
        entry_price=sig_entry,
        invalidation_price=sig_entry * 0.95,
        target_price=sig_entry * 1.02,
        atr=sig_entry * 0.01,
        volume_zscore=1.2,
        confidence=0.75,
        reasons_json=["test"],
        risk_advice_json={},
        indicators_snapshot_json={},
    )
    db_session.add(sig)
    db_session.commit()

    outcomes = SignalEvaluator().evaluate_open_signals(db_session, horizon_bars=16)
    assert len(outcomes) == 1
    db_session.refresh(sig)
    assert sig.status == "EVALUATED"
    assert outcomes[0].max_favorable_excursion_pct >= 0.0
