from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.config import AppConfig, load_app_config
from tio.db.models import JournalTrade, PortfolioSnapshot, Signal
from tio.risk.advisor import PortfolioRiskState


class JournalService:
    """Manages manual trade journal records and computes portfolio snapshots/warnings."""

    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()

    def _to_idr(self, amount: float, symbol: str) -> float:
        if symbol.upper().endswith("/IDR"):
            return amount
        return amount * self.config.risk.usdt_idr_fallback_rate

    def create_trade(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        side: str,
        entry_price: float,
        quantity: float,
        signal_id: int | None = None,
        fee_amount: float = 0.0,
        tax_amount: float = 0.0,
        invalidation_price: float | None = None,
        emotions_tag: str = "disiplin",
        notes: str = "",
        entry_time: datetime | None = None,
    ) -> JournalTrade:
        slip_bps: float | None = None
        if signal_id is not None:
            sig = db.get(Signal, signal_id)
            if sig is not None and sig.entry_price > 0:
                slip_bps = round(((entry_price - sig.entry_price) / sig.entry_price) * 10_000.0, 2)
                if invalidation_price is None:
                    invalidation_price = sig.invalidation_price

        planned_risk: float | None = None
        if invalidation_price is not None and entry_price > 0 and quantity > 0:
            planned_risk = round(abs(entry_price - invalidation_price) * quantity, 4)

        trade = JournalTrade(
            signal_id=signal_id,
            exchange=exchange,
            symbol=symbol,
            side=side.upper(),
            status="OPEN",
            entry_time=entry_time or datetime.now(UTC),
            entry_price=entry_price,
            quantity=quantity,
            fee_amount=fee_amount,
            tax_amount=tax_amount,
            invalidation_price=invalidation_price,
            planned_risk_amount=planned_risk,
            signal_vs_exec_slippage_bps=slip_bps,
            emotions_tag=emotions_tag,
            notes=notes,
        )
        db.add(trade)
        db.commit()
        db.refresh(trade)
        return trade

    def close_trade(
        self,
        db: Session,
        trade_id: int,
        *,
        exit_price: float,
        exit_fee_amount: float = 0.0,
        exit_tax_amount: float = 0.0,
        notes: str | None = None,
        exit_time: datetime | None = None,
    ) -> JournalTrade:
        trade = db.get(JournalTrade, trade_id)
        if trade is None:
            raise ValueError(f"JournalTrade {trade_id} tidak ditemukan.")
        if trade.status == "CLOSED":
            raise ValueError(f"JournalTrade {trade_id} sudah ditutup.")

        direction = 1.0 if trade.side.upper() == "BUY" else -1.0
        gross_pnl = (exit_price - trade.entry_price) * trade.quantity * direction
        total_costs = trade.fee_amount + trade.tax_amount + exit_fee_amount + exit_tax_amount
        net_pnl = gross_pnl - total_costs

        entry_notional = trade.entry_price * trade.quantity
        net_pnl_pct = (net_pnl / entry_notional * 100.0) if entry_notional > 0 else 0.0
        r_mult: float | None = None
        if trade.planned_risk_amount and trade.planned_risk_amount > 0:
            r_mult = round(net_pnl / trade.planned_risk_amount, 3)

        trade.status = "CLOSED"
        trade.exit_time = exit_time or datetime.now(UTC)
        trade.exit_price = exit_price
        trade.exit_fee_amount = exit_fee_amount
        trade.exit_tax_amount = exit_tax_amount
        trade.realized_pnl = round(net_pnl, 4)
        trade.realized_pnl_pct = round(net_pnl_pct, 3)
        trade.r_multiple = r_mult
        if notes is not None:
            trade.notes = notes

        db.commit()
        db.refresh(trade)
        return trade

    def current_risk_state(
        self, db: Session, base_equity_idr: float | None = None
    ) -> PortfolioRiskState:
        latest = db.scalar(
            select(PortfolioSnapshot).order_by(PortfolioSnapshot.snapshot_time.desc()).limit(1)
        )
        if latest is not None and base_equity_idr is None:
            open_trades = db.scalars(
                select(JournalTrade).where(JournalTrade.status == "OPEN")
            ).all()
            exposure_pct_by_asset: dict[str, float] = {}
            for tr in open_trades:
                base = tr.symbol.split("/")[0].upper()
                notional_idr = self._to_idr(tr.entry_price * tr.quantity, tr.symbol)
                pct = (notional_idr / max(latest.total_equity_idr, 1.0)) * 100.0
                exposure_pct_by_asset[base] = exposure_pct_by_asset.get(base, 0.0) + pct
            return PortfolioRiskState(
                total_equity_idr=latest.total_equity_idr,
                open_positions_count=latest.open_positions_count,
                open_asset_exposure_pct=exposure_pct_by_asset,
                daily_pnl_pct=latest.daily_pnl_pct,
                drawdown_pct=latest.drawdown_pct,
            )

        eq = base_equity_idr or self.config.risk.default_equity_idr
        return PortfolioRiskState(total_equity_idr=eq)

    def compute_portfolio_snapshot(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
    ) -> PortfolioSnapshot:
        base_cap = initial_capital_idr or self.config.risk.default_equity_idr
        all_trades = db.scalars(select(JournalTrade).order_by(JournalTrade.entry_time.asc())).all()

        realized_total_idr = 0.0
        today_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        daily_pnl_idr = 0.0

        open_trades: list[JournalTrade] = []
        for tr in all_trades:
            if tr.status == "CLOSED" and tr.realized_pnl is not None:
                pnl_idr = self._to_idr(tr.realized_pnl, tr.symbol)
                realized_total_idr += pnl_idr
                if tr.exit_time and tr.exit_time >= today_start:
                    daily_pnl_idr += pnl_idr
            elif tr.status == "OPEN":
                open_trades.append(tr)

        total_equity_idr = max(1.0, base_cap + realized_total_idr)
        holdings: dict[str, Any] = {}
        open_notional_idr = 0.0
        for tr in open_trades:
            notional_idr = self._to_idr(tr.entry_price * tr.quantity, tr.symbol)
            open_notional_idr += notional_idr
            holdings[tr.symbol] = round(holdings.get(tr.symbol, 0.0) + notional_idr, 2)

        cash_idr = max(0.0, total_equity_idr - open_notional_idr)
        open_exposure_pct = (open_notional_idr / total_equity_idr) * 100.0
        daily_pnl_pct = (daily_pnl_idr / total_equity_idr) * 100.0

        prev_peak = db.scalar(
            select(PortfolioSnapshot.peak_equity_idr)
            .order_by(PortfolioSnapshot.peak_equity_idr.desc())
            .limit(1)
        )
        peak_equity_idr = max(base_cap, float(prev_peak or base_cap), total_equity_idr)
        drawdown_pct = (
            max(0.0, ((peak_equity_idr - total_equity_idr) / peak_equity_idr) * 100.0)
            if peak_equity_idr > 0
            else 0.0
        )

        warnings: list[str] = []
        if len(open_trades) >= self.config.risk.max_open_positions:
            warnings.append(
                f"Posisi terbuka ({len(open_trades)}) mencapai batas maks "
                f"{self.config.risk.max_open_positions}."
            )
        if daily_pnl_pct <= -abs(self.config.risk.daily_loss_warning_pct):
            warnings.append(
                f"Peringatan rugi harian {daily_pnl_pct:.2f}%: berhenti trading sampai besok."
            )
        if drawdown_pct >= self.config.risk.max_drawdown_warning_pct:
            warnings.append(
                f"Peringatan drawdown {drawdown_pct:.2f}% (>=10%): review strategi dulu."
            )

        snap = PortfolioSnapshot(
            snapshot_time=datetime.now(UTC),
            total_equity_idr=round(total_equity_idr, 2),
            cash_idr=round(cash_idr, 2),
            open_positions_count=len(open_trades),
            open_exposure_pct=round(open_exposure_pct, 2),
            daily_pnl_idr=round(daily_pnl_idr, 2),
            daily_pnl_pct=round(daily_pnl_pct, 3),
            peak_equity_idr=round(peak_equity_idr, 2),
            drawdown_pct=round(drawdown_pct, 3),
            holdings_json=holdings,
            warnings_json=warnings,
        )
        db.add(snap)
        db.commit()
        db.refresh(snap)
        return snap
