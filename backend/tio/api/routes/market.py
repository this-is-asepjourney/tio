from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from typing import Any

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.analysis.advisor import RealtimeAdvisorService
from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.regime import classify_regime
from tio.api.schemas import (
    AskAdvisorRequest,
    AssetOut,
    CandlesResponse,
    CandleWithIndicatorsOut,
    LiveTickerOut,
)
from tio.collector.base import SUPPORTED_TIMEFRAMES, TickerDTO, timeframe_to_seconds
from tio.collector.health import check_db_candle_health
from tio.collector.live import LiveMarketService
from tio.config import load_app_config
from tio.db.models import Asset, SystemLog
from tio.db.session import SessionLocal, get_db
from tio.research.llm import LLMClient
from tio.scheduler.jobs import run_collector_cycle

router = APIRouter(prefix="/api", tags=["market"])


def _ticker_to_out(dto: TickerDTO | None) -> LiveTickerOut | None:
    if dto is None:
        return None
    return LiveTickerOut(
        exchange=dto.exchange,
        symbol=dto.symbol,
        last_price=dto.last_price,
        bid=dto.bid,
        ask=dto.ask,
        high_24h=dto.high_24h,
        low_24h=dto.low_24h,
        volume_24h=dto.volume_24h,
        change_24h_pct=dto.change_24h_pct,
        spread_bps=dto.spread_bps,
        updated_at=dto.updated_at,
        source=dto.source,
    )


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


@router.get("/ticker", response_model=LiveTickerOut)
def get_ticker(
    exchange: str = Query(default="indodax"),
    symbol: str = Query(default="BTC/IDR"),
    live: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> LiveTickerOut:
    svc = LiveMarketService()
    dto = svc.get_live_ticker(db, exchange=exchange, symbol=symbol, live=live)
    out = _ticker_to_out(dto)
    if out is None:
        raise HTTPException(status_code=404, detail=f"Ticker tidak tersedia untuk {exchange} {symbol}.")
    return out


@router.get("/candles", response_model=CandlesResponse)
def get_candles(
    exchange: str = Query(default="indodax"),
    symbol: str = Query(default="BTC/IDR"),
    timeframe: str = Query(default="15m"),
    limit: int = Query(default=200, ge=20, le=500),
    live: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> CandlesResponse:
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(
            status_code=400,
            detail=f"Timeframe tidak didukung: {timeframe}. Pilihan: {', '.join(SUPPORTED_TIMEFRAMES)}.",
        )

    live_svc = LiveMarketService()
    if live:
        live_svc.refresh_live_candles(
            db,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            limit=max(limit + 60, 260),
        )

    raw_df = live_svc.load_candles_for_timeframe(
        db,
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        limit=max(limit + 60, 260),
        include_forming=True,
    )
    if raw_df.empty:
        raise HTTPException(
            status_code=404, detail=f"Belum ada candle untuk {exchange} {symbol} ({timeframe})."
        )

    # Strictly compute indicators & regime only on closed candles (Principle #1 & #2)
    closed_df = raw_df[raw_df["is_closed"].astype(bool)].copy()
    forming_df = raw_df[~raw_df["is_closed"].astype(bool)].copy()

    if closed_df.empty:
        closed_df = raw_df.copy()
        forming_df = pd.DataFrame()

    ind_df = compute_indicators(closed_df, timeframe=timeframe, strict_closed=True)
    tail_closed = ind_df.tail(limit)
    latest_snap = extract_latest_snapshot(tail_closed)
    regime_info = classify_regime(tail_closed.iloc[-1])

    live_ticker_dto = live_svc.get_live_ticker(db, exchange=exchange, symbol=symbol, live=live)

    def _opt(val: Any) -> float | None:
        if val is None or pd.isna(val):
            return None
        return round(float(val), 6)

    candles_out: list[CandleWithIndicatorsOut] = []
    for _, row in tail_closed.iterrows():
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
                is_closed=True,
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

    # Append live forming candle (if present) for realtime visual tick
    if not forming_df.empty:
        frow = forming_df.iloc[-1]
        fot = frow["open_time"]
        if isinstance(fot, pd.Timestamp):
            fot = fot.to_pydatetime()
        f_close = float(frow["close"])
        f_high = float(frow["high"])
        f_low = float(frow["low"])
        if live_ticker_dto is not None and live_ticker_dto.last_price > 0:
            f_close = live_ticker_dto.last_price
            f_high = max(f_high, f_close)
            f_low = min(f_low, f_close)
        candles_out.append(
            CandleWithIndicatorsOut(
                time=int(fot.timestamp()),
                open_time=fot,
                open=float(frow["open"]),
                high=f_high,
                low=f_low,
                close=f_close,
                volume=float(frow["volume"]),
                is_closed=False,
            )
        )
        candles_out = candles_out[-limit:]

    return CandlesResponse(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        regime=regime_info.regime,
        regime_reason=regime_info.reason,
        updated_at=datetime.now(UTC),
        available_timeframes=list(SUPPORTED_TIMEFRAMES),
        live_ticker=_ticker_to_out(live_ticker_dto),
        latest_indicators=latest_snap,
        candles=candles_out,
    )


@router.get("/analysis/realtime")
def get_realtime_analysis(
    exchange: str = Query(default="indodax"),
    symbol: str = Query(default="BTC/IDR"),
    timeframe: str = Query(default="15m"),
    live: bool = Query(default=False),
    include_llm: bool = Query(default=False),
    force_llm: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(
            status_code=400,
            detail=f"Timeframe tidak didukung: {timeframe}.",
        )
    try:
        return RealtimeAdvisorService().analyze(
            db,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            live=live,
            include_llm=include_llm,
            force_llm=force_llm,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/analysis/ask")
def ask_realtime_advisor(
    req: AskAdvisorRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if req.timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(status_code=400, detail=f"Timeframe tidak didukung: {req.timeframe}.")
    svc = RealtimeAdvisorService()
    try:
        analysis = svc.analyze(
            db,
            exchange=req.exchange,
            symbol=req.symbol,
            timeframe=req.timeframe,
            live=req.live,
            include_llm=False,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    payload_for_llm = {
        "exchange": analysis["exchange"],
        "symbol": analysis["symbol"],
        "timeframe": analysis["timeframe"],
        "verdict": analysis["verdict"],
        "readiness_score": analysis["readiness_score"],
        "regime": analysis["regime"],
        "latest_indicators": analysis["latest_indicators"],
        "trade_plan": analysis["trade_plan"],
        "waiting_conditions": analysis["waiting_conditions"],
        "stages": analysis["stages"],
    }
    return svc.llm.answer_chart_question(
        db,
        question=req.question,
        analysis_payload=payload_for_llm,
    )


def _build_stream_tick(
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    live: bool,
) -> dict[str, Any]:
    svc = LiveMarketService()
    tf_sec = timeframe_to_seconds(timeframe)
    now = datetime.now(UTC)
    bucket_ts = (int(now.timestamp()) // tf_sec) * tf_sec

    with SessionLocal() as db:
        ticker = svc.get_live_ticker(db, exchange=exchange, symbol=symbol, live=live)
        raw_df = svc.load_candles_for_timeframe(
            db,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            limit=3,
            include_forming=True,
        )

        last_px = ticker.last_price if ticker else 0.0
        bar_open = last_px
        bar_high = last_px
        bar_low = last_px
        bar_close = last_px
        bar_vol = 0.0
        bar_time = bucket_ts

        if not raw_df.empty:
            last_row = raw_df.iloc[-1]
            ot = last_row["open_time"]
            if isinstance(ot, pd.Timestamp):
                ot = ot.to_pydatetime()
            row_ts = int(ot.timestamp())
            if not bool(last_row.get("is_closed", True)) or row_ts == bucket_ts:
                bar_time = row_ts
                bar_open = float(last_row["open"])
                bar_high = max(float(last_row["high"]), last_px) if last_px > 0 else float(last_row["high"])
                bar_low = min(float(last_row["low"]), last_px) if last_px > 0 else float(last_row["low"])
                bar_close = last_px if last_px > 0 else float(last_row["close"])
                bar_vol = float(last_row["volume"])
            else:
                # New candle bucket started after latest closed bar
                prev_close = float(last_row["close"])
                px = last_px if last_px > 0 else prev_close
                bar_time = bucket_ts
                bar_open = prev_close
                bar_high = max(prev_close, px)
                bar_low = min(prev_close, px)
                bar_close = px
                bar_vol = 0.0

        return {
            "exchange": exchange,
            "symbol": symbol,
            "timeframe": timeframe,
            "server_time": now.isoformat(),
            "source": ticker.source if ticker else "db_fallback",
            "ticker": {
                "last_price": ticker.last_price if ticker else bar_close,
                "bid": ticker.bid if ticker else None,
                "ask": ticker.ask if ticker else None,
                "high_24h": ticker.high_24h if ticker else None,
                "low_24h": ticker.low_24h if ticker else None,
                "volume_24h": ticker.volume_24h if ticker else None,
                "change_24h_pct": ticker.change_24h_pct if ticker else None,
                "spread_bps": ticker.spread_bps if ticker else None,
                "updated_at": ticker.updated_at.isoformat() if ticker else now.isoformat(),
            },
            "candle": {
                "time": bar_time,
                "open": bar_open,
                "high": bar_high,
                "low": bar_low,
                "close": bar_close,
                "volume": bar_vol,
                "is_closed": False,
            },
        }


@router.get("/stream/market")
async def stream_market(
    request: Request,
    exchange: str = Query(default="indodax"),
    symbol: str = Query(default="BTC/IDR"),
    timeframe: str = Query(default="15m"),
    interval: int = Query(default=5, ge=3, le=30),
    live: bool = Query(default=True),
) -> StreamingResponse:
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(
            status_code=400,
            detail=f"Timeframe tidak didukung: {timeframe}.",
        )

    async def event_generator():
        while not await request.is_disconnected():
            payload = await asyncio.to_thread(
                _build_stream_tick,
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                live=live,
            )
            yield f"event: tick\ndata: {json.dumps(payload)}\n\n"
            await asyncio.sleep(interval)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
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
