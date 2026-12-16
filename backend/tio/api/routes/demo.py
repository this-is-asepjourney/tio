from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from tio.api.schemas import (
    DemoAutoCloseCheckRequest,
    DemoCloseRequest,
    DemoOpenRequest,
    DemoResetRequest,
    DemoSeedRequest,
    DemoSettingsUpdateRequest,
    DemoSimulateRequest,
    DemoTicketReviewRequest,
    DemoTradeUpdateRequest,
)
from tio.db.session import get_db
from tio.demo.service import DemoSimulatorService

router = APIRouter(prefix="/api/demo", tags=["demo"])


@router.get("/summary")
def get_demo_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    return DemoSimulatorService().get_demo_summary(db)


@router.get("/settings")
def get_demo_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    svc = DemoSimulatorService()
    return {
        **svc.get_demo_settings(db),
        "usdt_idr_rate": round(svc.get_usdt_idr_rate(db), 2),
    }


@router.put("/settings")
def update_demo_settings(
    payload: DemoSettingsUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    svc = DemoSimulatorService()
    kwargs: dict[str, Any] = {
        "initial_capital_idr": payload.initial_capital_idr,
        "initial_capital_usd": payload.initial_capital_usd,
        "display_currency": payload.display_currency,
        "auto_close_enabled": payload.auto_close_enabled,
        "reset_trades": payload.reset_trades,
    }
    if "trailing_stop_pct" in payload.model_fields_set:
        kwargs["trailing_stop_pct"] = payload.trailing_stop_pct
    return svc.update_demo_settings(db, **kwargs)


@router.post("/seed")
def seed_demo(
    payload: DemoSeedRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or DemoSeedRequest()
    return DemoSimulatorService().seed_demo_environment(
        db,
        reset_candles=req.reset_candles,
        initial_capital_idr=req.initial_capital_idr,
    )


@router.post("/open")
def open_demo_position(
    payload: DemoOpenRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return DemoSimulatorService().open_demo_position(
            db,
            exchange=payload.exchange,
            symbol=payload.symbol,
            side=payload.side,
            order_type=payload.order_type,
            entry_price=payload.entry_price,
            quantity=payload.quantity,
            notional_idr=payload.notional_idr,
            notional_usd=payload.notional_usd,
            risk_pct=payload.risk_pct,
            invalidation_price=payload.invalidation_price,
            target_price=payload.target_price,
            auto_close_enabled=payload.auto_close_enabled,
            trailing_stop_pct=payload.trailing_stop_pct,
            signal_id=payload.signal_id,
            emotions_tag=payload.emotions_tag,
            notes=payload.notes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/trades/{trade_id}")
def update_demo_trade(
    trade_id: int,
    payload: DemoTradeUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return DemoSimulatorService().update_demo_trade(
            db,
            trade_id,
            invalidation_price=payload.invalidation_price,
            target_price=payload.target_price,
            notes=payload.notes,
        )
    except ValueError as exc:
        msg = str(exc)
        status = 404 if "tidak ditemukan" in msg.lower() else 400
        raise HTTPException(status_code=status, detail=msg) from exc


@router.post("/trades/{trade_id}/close")
def close_demo_position(
    trade_id: int,
    payload: DemoCloseRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or DemoCloseRequest()
    try:
        return DemoSimulatorService().close_demo_position(
            db,
            trade_id,
            exit_price=req.exit_price,
            notes=req.notes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/check-auto-close")
def check_demo_auto_close(
    payload: DemoAutoCloseCheckRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or DemoAutoCloseCheckRequest()
    return DemoSimulatorService().check_and_trigger_auto_close(
        db,
        live_prices=req.live_prices,
        use_live_tickers=req.use_live_tickers,
    )


@router.post("/review-ticket")
def review_demo_ticket(
    payload: DemoTicketReviewRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return DemoSimulatorService().review_demo_ticket(
        db,
        exchange=payload.exchange,
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        order_type=payload.order_type,
        entry_price=payload.entry_price,
        invalidation_price=payload.invalidation_price,
        target_price=payload.target_price,
        quantity=payload.quantity,
        trailing_stop_pct=payload.trailing_stop_pct,
        include_llm=payload.include_llm,
    )


@router.post("/simulate")
def simulate_demo_bars(
    payload: DemoSimulateRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or DemoSimulateRequest()
    return DemoSimulatorService().simulate_next_bars(
        db,
        bars=req.bars,
        scenario=req.scenario,
    )


@router.post("/reset")
def reset_demo_account(
    payload: DemoResetRequest | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or DemoResetRequest()
    return DemoSimulatorService().reset_demo_account(
        db,
        initial_capital_idr=req.initial_capital_idr,
        initial_capital_usd=req.initial_capital_usd,
    )
