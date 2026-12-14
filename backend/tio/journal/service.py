from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.config import AppConfig, load_app_config
from tio.db.models import Candle, JournalTrade, PortfolioSnapshot, Signal
from tio.risk.advisor import PortfolioRiskState


class JournalService:
    """Manages manual & demo trade journal records and computes portfolio snapshots/warnings."""

    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()

    def _to_idr(self, amount: float, symbol: str) -> float:
        if symbol.upper().endswith("/IDR"):
            return amount
        return amount * self.config.risk.usdt_idr_fallback_rate

    def _default_fee_tax_rates(self, exchange: str) -> tuple[float, float]:
        fee_pct = (
            self.config.costs.indodax_fee_pct
            if exchange.lower() == "indodax"
            else self.config.costs.tokocrypto_fee_pct
        )
        return fee_pct / 100.0, self.config.costs.indonesia_tax_pct / 100.0

    def get_latest_price(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        timeframe: str = "15m",
    ) -> float | None:
        candle = db.scalar(
            select(Candle)
            .where(
                Candle.exchange == exchange,
                Candle.symbol == symbol,
                Candle.timeframe == timeframe,
                Candle.is_closed.is_(True),
            )
            .order_by(Candle.open_time.desc())
            .limit(1)
        )
        return float(candle.close) if candle is not None else None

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
        target_price: float | None = None,
        is_demo: bool = False,
        auto_calculate_costs: bool = True,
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
                if target_price is None:
                    target_price = sig.target_price

        if auto_calculate_costs and fee_amount == 0.0 and tax_amount == 0.0:
            fee_rate, tax_rate = self._default_fee_tax_rates(exchange)
            notional = entry_price * quantity
            fee_amount = round(notional * fee_rate, 4)
            tax_amount = round(notional * tax_rate, 4)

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
            target_price=target_price,
            is_demo=is_demo,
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
        auto_calculate_costs: bool = True,
        notes: str | None = None,
        exit_time: datetime | None = None,
    ) -> JournalTrade:
        trade = db.get(JournalTrade, trade_id)
        if trade is None:
            raise ValueError(f"JournalTrade {trade_id} tidak ditemukan.")
        if trade.status == "CLOSED":
            raise ValueError(f"JournalTrade {trade_id} sudah ditutup.")

        if auto_calculate_costs and exit_fee_amount == 0.0 and exit_tax_amount == 0.0:
            fee_rate, tax_rate = self._default_fee_tax_rates(trade.exchange)
            exit_notional = exit_price * trade.quantity
            exit_fee_amount = round(exit_notional * fee_rate, 4)
            exit_tax_amount = round(exit_notional * tax_rate, 4)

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

    def enrich_trade(self, db: Session, trade: JournalTrade) -> dict[str, Any]:
        current_price = (
            self.get_latest_price(
                db,
                exchange=trade.exchange,
                symbol=trade.symbol,
                timeframe=self.config.timeframe,
            )
            or trade.entry_price
        )
        notional_value = round(current_price * trade.quantity, 4)
        unrealized_pnl: float | None = None
        unrealized_pnl_pct: float | None = None
        unrealized_r: float | None = None
        dist_sl_pct: float | None = None
        dist_tp_pct: float | None = None

        if trade.status == "OPEN":
            direction = 1.0 if trade.side.upper() == "BUY" else -1.0
            gross_unrl = (current_price - trade.entry_price) * trade.quantity * direction
            unrealized_pnl = round(gross_unrl - trade.fee_amount - trade.tax_amount, 4)
            entry_notional = trade.entry_price * trade.quantity
            if entry_notional > 0:
                unrealized_pnl_pct = round((unrealized_pnl / entry_notional) * 100.0, 3)
            if trade.planned_risk_amount and trade.planned_risk_amount > 0:
                unrealized_r = round(unrealized_pnl / trade.planned_risk_amount, 3)
            if trade.invalidation_price and current_price > 0:
                dist_sl_pct = round(
                    ((current_price - trade.invalidation_price) / current_price) * 100.0, 2
                )
            if trade.target_price and current_price > 0:
                dist_tp_pct = round(
                    ((trade.target_price - current_price) / current_price) * 100.0, 2
                )

        return {
            "id": trade.id,
            "signal_id": trade.signal_id,
            "exchange": trade.exchange,
            "symbol": trade.symbol,
            "side": trade.side,
            "status": trade.status,
            "entry_time": trade.entry_time,
            "entry_price": trade.entry_price,
            "quantity": trade.quantity,
            "fee_amount": trade.fee_amount,
            "tax_amount": trade.tax_amount,
            "exit_time": trade.exit_time,
            "exit_price": trade.exit_price,
            "exit_fee_amount": trade.exit_fee_amount,
            "exit_tax_amount": trade.exit_tax_amount,
            "invalidation_price": trade.invalidation_price,
            "target_price": trade.target_price,
            "is_demo": trade.is_demo,
            "planned_risk_amount": trade.planned_risk_amount,
            "realized_pnl": trade.realized_pnl,
            "realized_pnl_pct": trade.realized_pnl_pct,
            "r_multiple": trade.r_multiple,
            "signal_vs_exec_slippage_bps": trade.signal_vs_exec_slippage_bps,
            "emotions_tag": trade.emotions_tag,
            "notes": trade.notes,
            "current_price": round(current_price, 6),
            "notional_value": notional_value,
            "unrealized_pnl": unrealized_pnl,
            "unrealized_pnl_pct": unrealized_pnl_pct,
            "unrealized_r_multiple": unrealized_r,
            "distance_to_sl_pct": dist_sl_pct,
            "distance_to_tp_pct": dist_tp_pct,
        }

    def current_risk_state(
        self,
        db: Session,
        base_equity_idr: float | None = None,
        *,
        is_demo: bool | None = False,
    ) -> PortfolioRiskState:
        summary = self.compute_portfolio_metrics(
            db, initial_capital_idr=base_equity_idr, is_demo=is_demo
        )
        stmt = select(JournalTrade).where(JournalTrade.status == "OPEN")
        if is_demo is not None:
            stmt = stmt.where(JournalTrade.is_demo.is_(is_demo))
        open_trades = db.scalars(stmt).all()

        exposure_pct_by_asset: dict[str, float] = {}
        for tr in open_trades:
            base = tr.symbol.split("/")[0].upper()
            notional_idr = self._to_idr(tr.entry_price * tr.quantity, tr.symbol)
            pct = (notional_idr / max(summary["total_equity_idr"], 1.0)) * 100.0
            exposure_pct_by_asset[base] = exposure_pct_by_asset.get(base, 0.0) + pct

        return PortfolioRiskState(
            total_equity_idr=summary["total_equity_idr"],
            open_positions_count=summary["open_positions_count"],
            open_asset_exposure_pct=exposure_pct_by_asset,
            daily_pnl_pct=summary["daily_pnl_pct"],
            drawdown_pct=summary["drawdown_pct"],
        )

    def compute_portfolio_metrics(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
        is_demo: bool | None = None,
    ) -> dict[str, Any]:
        base_cap = initial_capital_idr or self.config.risk.default_equity_idr
        stmt = select(JournalTrade).order_by(JournalTrade.entry_time.asc())
        if is_demo is not None:
            stmt = stmt.where(JournalTrade.is_demo.is_(is_demo))
        all_trades = db.scalars(stmt).all()

        realized_total_idr = 0.0
        unrealized_total_idr = 0.0
        today_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        daily_pnl_idr = 0.0

        closed_trades: list[JournalTrade] = []
        open_trades: list[JournalTrade] = []
        for tr in all_trades:
            if tr.status == "CLOSED" and tr.realized_pnl is not None:
                closed_trades.append(tr)
                pnl_idr = self._to_idr(tr.realized_pnl, tr.symbol)
                realized_total_idr += pnl_idr
                if tr.exit_time and tr.exit_time >= today_start:
                    daily_pnl_idr += pnl_idr
            elif tr.status == "OPEN":
                open_trades.append(tr)

        holdings: dict[str, Any] = {}
        open_notional_idr = 0.0
        for tr in open_trades:
            enriched = self.enrich_trade(db, tr)
            mark_price = float(enriched["current_price"] or tr.entry_price)
            notional_idr = self._to_idr(mark_price * tr.quantity, tr.symbol)
            open_notional_idr += notional_idr
            holdings[tr.symbol] = round(holdings.get(tr.symbol, 0.0) + notional_idr, 2)
            if enriched["unrealized_pnl"] is not None:
                unrealized_total_idr += self._to_idr(float(enriched["unrealized_pnl"]), tr.symbol)

        total_equity_idr = max(1.0, base_cap + realized_total_idr + unrealized_total_idr)
        cash_idr = max(0.0, total_equity_idr - open_notional_idr)
        open_exposure_pct = (open_notional_idr / total_equity_idr) * 100.0
        daily_pnl_pct = ((daily_pnl_idr + unrealized_total_idr) / total_equity_idr) * 100.0

        # Running peak equity across closed trade history
        running_eq = base_cap
        peak_equity_idr = base_cap
        for tr in closed_trades:
            if tr.realized_pnl is not None:
                running_eq += self._to_idr(tr.realized_pnl, tr.symbol)
                if running_eq > peak_equity_idr:
                    peak_equity_idr = running_eq
        if total_equity_idr > peak_equity_idr:
            peak_equity_idr = total_equity_idr

        drawdown_pct = (
            max(0.0, ((peak_equity_idr - total_equity_idr) / peak_equity_idr) * 100.0)
            if peak_equity_idr > 0
            else 0.0
        )

        wins = [t for t in closed_trades if (t.realized_pnl or 0.0) > 0]
        losses = [t for t in closed_trades if (t.realized_pnl or 0.0) <= 0]
        win_rate_pct = (len(wins) / len(closed_trades) * 100.0) if closed_trades else 0.0
        gross_win = sum(self._to_idr(t.realized_pnl or 0.0, t.symbol) for t in wins)
        gross_loss = abs(sum(self._to_idr(t.realized_pnl or 0.0, t.symbol) for t in losses))
        if gross_loss > 0:
            profit_factor = gross_win / gross_loss
        elif gross_win > 0:
            profit_factor = 99.0
        else:
            profit_factor = 0.0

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

        return {
            "snapshot_time": datetime.now(UTC),
            "initial_capital_idr": round(base_cap, 2),
            "total_equity_idr": round(total_equity_idr, 2),
            "cash_idr": round(cash_idr, 2),
            "realized_pnl_idr": round(realized_total_idr, 2),
            "unrealized_pnl_idr": round(unrealized_total_idr, 2),
            "open_positions_count": len(open_trades),
            "open_exposure_pct": round(open_exposure_pct, 2),
            "daily_pnl_idr": round(daily_pnl_idr, 2),
            "daily_pnl_pct": round(daily_pnl_pct, 3),
            "peak_equity_idr": round(peak_equity_idr, 2),
            "drawdown_pct": round(drawdown_pct, 3),
            "total_closed_trades": len(closed_trades),
            "win_rate_pct": round(win_rate_pct, 2),
            "profit_factor": round(profit_factor, 2),
            "holdings": holdings,
            "warnings": warnings,
        }

    def compute_portfolio_snapshot(
        self,
        db: Session,
        *,
        initial_capital_idr: float | None = None,
        is_demo: bool | None = False,
    ) -> PortfolioSnapshot:
        metrics = self.compute_portfolio_metrics(
            db, initial_capital_idr=initial_capital_idr, is_demo=is_demo
        )
        snap = PortfolioSnapshot(
            snapshot_time=metrics["snapshot_time"],
            total_equity_idr=metrics["total_equity_idr"],
            cash_idr=metrics["cash_idr"],
            open_positions_count=metrics["open_positions_count"],
            open_exposure_pct=metrics["open_exposure_pct"],
            daily_pnl_idr=metrics["daily_pnl_idr"],
            daily_pnl_pct=metrics["daily_pnl_pct"],
            peak_equity_idr=metrics["peak_equity_idr"],
            drawdown_pct=metrics["drawdown_pct"],
            holdings_json=metrics["holdings"],
            warnings_json=metrics["warnings"],
        )
        db.add(snap)
        db.commit()
        db.refresh(snap)
        return snap
