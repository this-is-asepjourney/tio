from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from tio.api.schemas import (
    DemoCloseRequest,
    DemoOpenRequest,
    DemoSeedRequest,
    DemoSimulateRequest,
)
from tio.db.session import get_db
from tio.demo.service import DemoSimulatorService

router = APIRouter(prefix="/api/demo", tags=["demo"])


@router.get("/summary")
def get_demo_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    return DemoSimulatorService().get_demo_summary(db)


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
    return DemoSimulatorService().open_demo_position(
        db,
        exchange=payload.exchange,
        symbol=payload.symbol,
        side=payload.side,
        entry_price=payload.entry_price,
        quantity=payload.quantity,
        risk_pct=payload.risk_pct,
        invalidation_price=payload.invalidation_price,
        target_price=payload.target_price,
        signal_id=payload.signal_id,
        emotions_tag=payload.emotions_tag,
        notes=payload.notes,
    )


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
def reset_demo_account(db: Session = Depends(get_db)) -> dict[str, Any]:
    return DemoSimulatorService().reset_demo_account(db)
