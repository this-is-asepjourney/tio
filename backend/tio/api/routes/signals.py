from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from tio.api.schemas import BacktestRequest, SignalOut, SignalOutcomeOut, StrategyOut
from tio.backtest.engine import BacktestEngine
from tio.backtest.evaluator import SignalEvaluator
from tio.backtest.walkforward import run_walk_forward
from tio.collector.base import SUPPORTED_TIMEFRAMES
from tio.collector.live import LiveMarketService
from tio.config import load_app_config
from tio.db.models import Signal, Strategy
from tio.db.session import get_db
from tio.strategies.engine import StrategyEngine

router = APIRouter(prefix="/api", tags=["signals"])


def _signal_to_out(sig: Signal) -> SignalOut:
    out_obj = None
    if sig.outcome is not None:
        o = sig.outcome
        out_obj = SignalOutcomeOut(
            id=o.id,
            evaluated_at=o.evaluated_at,
            horizon_bars=o.horizon_bars,
            max_favorable_excursion_pct=o.max_favorable_excursion_pct,
            max_adverse_excursion_pct=o.max_adverse_excursion_pct,
            close_return_pct=o.close_return_pct,
            hit_invalidation=o.hit_invalidation,
            hit_target=o.hit_target,
            hypothetical_r_multiple=o.hypothetical_r_multiple,
            manual_execution_price=o.manual_execution_price,
            slippage_vs_signal_bps=o.slippage_vs_signal_bps,
            notes=o.notes,
        )
    return SignalOut(
        id=sig.id,
        asset_id=sig.asset_id,
        exchange=sig.exchange,
        symbol=sig.symbol,
        timeframe=sig.timeframe,
        candle_time=sig.candle_time,
        strategy_slug=sig.strategy_slug,
        direction=sig.direction,
        status=sig.status,
        regime=sig.regime,
        entry_price=sig.entry_price,
        invalidation_price=sig.invalidation_price,
        target_price=sig.target_price,
        atr=sig.atr,
        volume_zscore=sig.volume_zscore,
        spread_bps=sig.spread_bps,
        confidence=sig.confidence,
        reasons=sig.reasons_json or [],
        risk_advice=sig.risk_advice_json or {},
        indicators_snapshot=sig.indicators_snapshot_json or {},
        created_at=sig.created_at,
        outcome=out_obj,
    )


@router.get("/signals", response_model=list[SignalOut])
def list_signals(
    exchange: str | None = None,
    status: str | None = None,
    strategy_slug: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[SignalOut]:
    stmt = select(Signal).options(joinedload(Signal.outcome)).order_by(Signal.candle_time.desc())
    if exchange:
        stmt = stmt.where(Signal.exchange == exchange)
    if status:
        stmt = stmt.where(Signal.status == status)
    if strategy_slug:
        stmt = stmt.where(Signal.strategy_slug == strategy_slug)
    rows = db.scalars(stmt.limit(limit)).all()
    return [_signal_to_out(r) for r in rows]


@router.get("/signals/{signal_id}", response_model=SignalOut)
def get_signal(signal_id: int, db: Session = Depends(get_db)) -> SignalOut:
    sig = db.scalar(
        select(Signal).options(joinedload(Signal.outcome)).where(Signal.id == signal_id)
    )
    if sig is None:
        raise HTTPException(status_code=404, detail="Signal tidak ditemukan.")
    return _signal_to_out(sig)


@router.post("/signals/evaluate")
def evaluate_signals(
    horizon_bars: int = Query(default=16, ge=1, le=200), db: Session = Depends(get_db)
) -> dict[str, Any]:
    evaluator = SignalEvaluator()
    outcomes = evaluator.evaluate_open_signals(db, horizon_bars=horizon_bars)
    return {"evaluated_count": len(outcomes)}


@router.get("/strategies", response_model=list[StrategyOut])
def list_strategies(db: Session = Depends(get_db)) -> list[StrategyOut]:
    rows = db.scalars(select(Strategy).order_by(Strategy.slug)).all()
    if not rows:
        StrategyEngine().sync_cards(db)
        rows = db.scalars(select(Strategy).order_by(Strategy.slug)).all()
    return [
        StrategyOut(
            id=r.id,
            slug=r.slug,
            name=r.name,
            version=r.version,
            hypothesis=r.hypothesis,
            allowed_regimes=r.allowed_regimes_json or [],
            entry_rules=r.entry_rules_json or [],
            exit_rules=r.exit_rules_json or [],
            invalidation_rules=r.invalidation_rules_json or [],
            parameters=r.parameters_json or {},
            validation_summary=r.validation_summary_json,
            is_active=r.is_active,
        )
        for r in rows
    ]


@router.post("/backtest/run")
def run_backtest(req: BacktestRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    if req.timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(
            status_code=400,
            detail=f"Timeframe tidak didukung: {req.timeframe}. Pilihan: {', '.join(SUPPORTED_TIMEFRAMES)}.",
        )
    cfg = load_app_config()
    live_svc = LiveMarketService()
    raw_df = live_svc.load_candles_for_timeframe(
        db,
        exchange=req.exchange,
        symbol=req.symbol,
        timeframe=req.timeframe,
        limit=1000,
        include_forming=False,
    )
    if len(raw_df) < 40:
        raise HTTPException(
            status_code=400,
            detail=f"Data candle belum cukup untuk backtest {req.exchange} {req.symbol} ({req.timeframe}: {len(raw_df)} bar).",
        )

    btc_symbol = "BTC/IDR" if req.symbol.endswith("/IDR") else "BTC/USDT"
    btc_df = live_svc.load_candles_for_timeframe(
        db,
        exchange=req.exchange,
        symbol=btc_symbol,
        timeframe=req.timeframe,
        limit=1000,
        include_forming=False,
    )

    engine = BacktestEngine(config=cfg)
    result = engine.run(
        raw_df,
        strategy_slug=req.strategy_slug,
        exchange=req.exchange,
        symbol=req.symbol,
        timeframe=req.timeframe,
        initial_equity=req.initial_equity,
        fee_pct=req.fee_pct,
        tax_pct=req.tax_pct,
        slippage_bps=req.slippage_bps,
        btc_benchmark_df=btc_df if not btc_df.empty else None,
    )

    wf_summary = None
    if req.run_walk_forward and len(raw_df) >= 120:
        wf = run_walk_forward(
            raw_df,
            strategy_slug=req.strategy_slug,
            exchange=req.exchange,
            symbol=req.symbol,
            timeframe=req.timeframe,
            config=cfg,
            btc_benchmark_df=btc_df if not btc_df.empty else None,
            db=db,
        )
        wf_summary = wf.to_dict()

    return {
        "strategy_slug": result.strategy_slug,
        "exchange": result.exchange,
        "symbol": result.symbol,
        "timeframe": result.timeframe,
        "fee_pct_per_side": result.fee_pct_per_side,
        "tax_pct_per_side": result.tax_pct_per_side,
        "slippage_bps_per_side": result.slippage_bps_per_side,
        "metrics": asdict(result.metrics),
        "equity_curve": result.equity_curve[-200:],
        "trades": [asdict(t) for t in result.trades],
        "walk_forward": wf_summary,
    }
