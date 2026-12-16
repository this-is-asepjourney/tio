from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.api.schemas import JournalTradeClose, JournalTradeCreate, JournalTradeOut
from tio.db.models import JournalTrade, NewsItem
from tio.db.session import get_db
from tio.demo.service import DemoSimulatorService
from tio.journal.service import JournalService
from tio.research.brief import DailyBriefService

router = APIRouter(prefix="/api", tags=["journal_and_research"])


@router.get("/journal/trades", response_model=list[JournalTradeOut])
def list_journal_trades(
    is_demo: bool | None = None,
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(JournalTrade).order_by(JournalTrade.entry_time.desc())
    if is_demo is not None:
        stmt = stmt.where(JournalTrade.is_demo.is_(is_demo))
    rows = db.scalars(stmt).all()
    svc = JournalService()
    return [svc.enrich_trade(db, tr) for tr in rows]


@router.post("/journal/trades", response_model=JournalTradeOut)
def create_journal_trade(
    payload: JournalTradeCreate, db: Session = Depends(get_db)
) -> dict[str, Any]:
    svc = JournalService()
    trade = svc.create_trade(
        db,
        exchange=payload.exchange,
        symbol=payload.symbol,
        side=payload.side,
        entry_price=payload.entry_price,
        quantity=payload.quantity,
        signal_id=payload.signal_id,
        fee_amount=payload.fee_amount,
        tax_amount=payload.tax_amount,
        invalidation_price=payload.invalidation_price,
        target_price=payload.target_price,
        is_demo=payload.is_demo,
        emotions_tag=payload.emotions_tag,
        notes=payload.notes,
    )
    if not payload.is_demo:
        svc.compute_portfolio_snapshot(db, is_demo=False)
    return svc.enrich_trade(db, trade)


@router.post("/journal/trades/{trade_id}/close", response_model=JournalTradeOut)
def close_journal_trade(
    trade_id: int,
    payload: JournalTradeClose,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    svc = JournalService()
    try:
        trade = svc.close_trade(
            db,
            trade_id,
            exit_price=payload.exit_price,
            exit_fee_amount=payload.exit_fee_amount,
            exit_tax_amount=payload.exit_tax_amount,
            notes=payload.notes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not trade.is_demo:
        svc.compute_portfolio_snapshot(db, is_demo=False)
    return svc.enrich_trade(db, trade)


@router.get("/portfolio/summary")
def get_portfolio_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    metrics = JournalService().compute_portfolio_metrics(db, is_demo=False)
    rate = round(DemoSimulatorService().get_usdt_idr_rate(db), 2)
    return {
        "snapshot_time": metrics["snapshot_time"],
        "total_equity_idr": metrics["total_equity_idr"],
        "cash_idr": metrics["cash_idr"],
        "open_positions_count": metrics["open_positions_count"],
        "open_exposure_pct": metrics["open_exposure_pct"],
        "daily_pnl_idr": metrics["daily_pnl_idr"],
        "daily_pnl_pct": metrics["daily_pnl_pct"],
        "peak_equity_idr": metrics["peak_equity_idr"],
        "drawdown_pct": metrics["drawdown_pct"],
        "holdings": metrics["holdings"],
        "warnings": metrics["warnings"],
        "usdt_idr_rate": rate,
    }


@router.post("/portfolio/snapshot")
def refresh_portfolio_snapshot(
    initial_capital_idr: float | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    snap = JournalService().compute_portfolio_snapshot(db, initial_capital_idr=initial_capital_idr)
    return {
        "snapshot_time": snap.snapshot_time,
        "total_equity_idr": snap.total_equity_idr,
        "warnings": snap.warnings_json,
    }


@router.get("/news")
def list_news(
    limit: int = Query(default=25, ge=1, le=100), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    rows = db.scalars(select(NewsItem).order_by(NewsItem.published_at.desc()).limit(limit)).all()
    return [
        {
            "id": n.id,
            "source": n.source,
            "title": n.title,
            "url": n.url,
            "published_at": n.published_at,
            "sector": n.sector,
            "sentiment": n.sentiment,
            "impact_score": n.impact_score,
            "llm_summary": n.llm_summary,
        }
        for n in rows
    ]


@router.post("/news/refresh")
def refresh_news(db: Session = Depends(get_db)) -> dict[str, Any]:
    svc = DailyBriefService()
    inserted = svc.refresh_and_classify_news(db)
    return {"inserted_count": len(inserted)}


@router.get("/brief/latest")
def get_latest_brief(db: Session = Depends(get_db)) -> dict[str, Any]:
    svc = DailyBriefService()
    brief = svc.get_latest_brief(db)
    if brief is None:
        generated = svc.generate_and_store(db)
        return generated.model_dump()
    return brief


@router.post("/brief/generate")
def generate_brief(db: Session = Depends(get_db)) -> dict[str, Any]:
    svc = DailyBriefService()
    generated = svc.generate_and_store(db)
    return generated.model_dump()
