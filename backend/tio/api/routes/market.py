from __future__ import annotations

from typing import Any

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.regime import classify_regime
from tio.api.schemas import AssetOut, CandlesResponse, CandleWithIndicatorsOut
from tio.collector.health import check_db_candle_health
from tio.config import load_app_config
from tio.db.models import Asset, SystemLog
from tio.db.session import get_db
from tio.research.llm import LLMClient
from tio.scheduler.jobs import run_collector_cycle
from tio.strategies.engine import load_closed_candles_df

router = APIRouter(prefix="/api", tags=["market"])


@router.get("/health")
def get_health(db: Session = Depends(get_db)) -> dict[str, Any]:
    cfg = load_app_config()
    assets = db.scalars(select(Asset).where(Asset.is_active.is_(True))).all()
    freshness_list = []
    for asset in assets:
        rep = check_db_candle_health(
            db,
            exchange=asset.exchange,
            symbol=asset.symbol,
            timeframe=cfg.timeframe,
            max_staleness_minutes=cfg.max_staleness_minutes,
            max_missing_bars_in_lookback=cfg.max_missing_bars_in_lookback,
        )
        freshness_list.append(
            {
                "exchange": rep.exchange,
                "symbol": rep.symbol,
                "timeframe": rep.timeframe,
                "is_healthy": rep.is_healthy,
                "is_stale": rep.is_stale,
                "staleness_minutes": rep.staleness_minutes,
                "closed_bars_count": rep.closed_bars_count,
                "missing_bars": rep.missing_bars,
                "latest_closed_candle_time": rep.latest_closed_candle_time,
                "reasons": rep.reasons,
            }
        )

    llm = LLMClient()
    return {
        "status": "ok",
        "timeframe": cfg.timeframe,
        "assets_count": len(assets),
        "llm_remaining_budget_usd": llm.remaining_budget_usd(db),
        "freshness": freshness_list,
    }


@router.get("/logs")
def get_logs(
    limit: int = Query(default=40, ge=1, le=200), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    rows = db.scalars(select(SystemLog).order_by(SystemLog.created_at.desc()).limit(limit)).all()
    return [
        {
            "id": r.id,
            "created_at": r.created_at,
            "level": r.level,
            "module": r.module,
            "event_type": r.event_type,
            "message": r.message,
            "details": r.details_json,
        }
        for r in rows
    ]


@router.post("/collector/run")
def trigger_collector_run() -> dict[str, Any]:
    return run_collector_cycle(backfill_if_empty=True)


@router.get("/assets", response_model=list[AssetOut])
def list_assets(db: Session = Depends(get_db)) -> list[Asset]:
    return list(db.scalars(select(Asset).order_by(Asset.exchange, Asset.symbol)).all())


@router.get("/candles", response_model=CandlesResponse)
def get_candles(
    exchange: str = Query(default="indodax"),
    symbol: str = Query(default="BTC/IDR"),
    timeframe: str = Query(default="15m"),
    limit: int = Query(default=200, ge=20, le=500),
    db: Session = Depends(get_db),
) -> CandlesResponse:
    raw_df = load_closed_candles_df(
        db,
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        limit=max(limit + 60, 260),
    )
    if raw_df.empty:
        raise HTTPException(
            status_code=404, detail=f"Belum ada candle untuk {exchange} {symbol} ({timeframe})."
        )

    ind_df = compute_indicators(raw_df, timeframe=timeframe, strict_closed=True)
    tail = ind_df.tail(limit)
    latest_snap = extract_latest_snapshot(tail)
    regime_info = classify_regime(tail.iloc[-1])

    def _opt(val: Any) -> float | None:
        if val is None or pd.isna(val):
            return None
        return round(float(val), 6)

    candles_out: list[CandleWithIndicatorsOut] = []
    for _, row in tail.iterrows():
        ot = row["open_time"]
        if isinstance(ot, pd.Timestamp):
            ot = ot.to_pydatetime()
        candles_out.append(
            CandleWithIndicatorsOut(
                time=int(ot.timestamp()),
                open_time=ot,
                open=float(row["open"]),
                high=float(row["high"]),
                low=float(row["low"]),
                close=float(row["close"]),
                volume=float(row["volume"]),
                ema_20=_opt(row.get("ema_20")),
                ema_50=_opt(row.get("ema_50")),
                ma_200=_opt(row.get("ma_200")),
                bb_upper=_opt(row.get("bb_upper")),
                bb_mid=_opt(row.get("bb_mid")),
                bb_lower=_opt(row.get("bb_lower")),
                rsi_14=_opt(row.get("rsi_14")),
                adx_14=_opt(row.get("adx_14")),
                volume_zscore_20=_opt(row.get("volume_zscore_20")),
            )
        )

    return CandlesResponse(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        regime=regime_info.regime,
        regime_reason=regime_info.reason,
        latest_indicators=latest_snap,
        candles=candles_out,
    )


@router.get("/anomalies")
def list_anomalies(
    limit: int = Query(default=30, ge=1, le=100), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(SystemLog)
        .where(SystemLog.event_type == "anomaly")
        .order_by(SystemLog.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "id": r.id,
            "created_at": r.created_at,
            "message": r.message,
            **(r.details_json or {}),
        }
        for r in rows
    ]
