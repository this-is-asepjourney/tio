from __future__ import annotations

from datetime import UTC, datetime, timedelta

from tests.conftest import df_to_dtos, make_synthetic_candles_df
from tio.collector.service import upsert_candles
from tio.config import RiskConfig
from tio.db.models import Asset
from tio.risk.advisor import PortfolioRiskState, RiskAdvisor
from tio.strategies.engine import StrategyEngine


def test_strategy_engine_blocks_stale_data_and_emits_on_healthy_breakout(db_session) -> None:
    asset = Asset(
        exchange="indodax",
        symbol="BTC/IDR",
        base_asset="BTC",
        quote_asset="IDR",
        exchange_symbol="btcidr",
        sector="Layer-1",
    )
    db_session.add(asset)
    db_session.commit()
    db_session.refresh(asset)

    # 1) Stale candles -> must emit 0 signals
    stale_end = datetime.now(UTC) - timedelta(hours=4)
    stale_df = make_synthetic_candles_df(260, mode="trend_up", end_time=stale_end)
    upsert_candles(db_session, df_to_dtos(stale_df))

    engine = StrategyEngine()
    engine.sync_cards(db_session)
    blocked = engine.evaluate_asset(db_session, asset)
    assert blocked == []

    # 2) Fresh candles -> should emit trend signal with invalidation & risk advice
    db_session.query(Asset).filter(Asset.id == asset.id).count()
    now_end = datetime.now(UTC).replace(second=0, microsecond=0) - timedelta(minutes=16)
    fresh_df = make_synthetic_candles_df(260, mode="trend_up", end_time=now_end)
    # Clear old stale bars for clean continuity
    from tio.db.models import Candle

    db_session.query(Candle).delete()
    db_session.commit()
    upsert_candles(db_session, df_to_dtos(fresh_df))

    signals = engine.evaluate_asset(db_session, asset)
    assert len(signals) >= 1
    sig = signals[0]
    assert sig.invalidation_price < sig.entry_price < sig.target_price
    assert sig.risk_advice_json["risk_per_trade_pct"] == 0.75


def test_risk_advisor_emits_daily_loss_drawdown_and_max_position_warnings() -> None:
    advisor = RiskAdvisor(RiskConfig())
    state = PortfolioRiskState(
        total_equity_idr=90_000_000.0,
        open_positions_count=5,
        open_asset_exposure_pct={"SOL": 6.0},
        daily_pnl_pct=-2.5,
        drawdown_pct=11.0,
    )
    advice = advisor.advise(
        base_asset="SOL",
        quote_asset="IDR",
        entry_price=3_000_000.0,
        invalidation_price=2_900_000.0,
        target_price=3_300_000.0,
        regime="TRENDING_UP",
        portfolio=state,
    )
    assert advice.is_blocked_by_warning is True
    assert advice.suggested_allocation_pct <= 4.0  # capped to remaining 10% - 6%
    joined = " ".join(advice.warnings)
    assert "batas maks 5" in joined
    assert "rugi harian" in joined
    assert "drawdown" in joined
