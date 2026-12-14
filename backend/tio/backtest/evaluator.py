from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.db.models import Candle, JournalTrade, Signal, SignalOutcome


class SignalEvaluator:
    """Evaluates OPEN signals against subsequent closed candles and manual execution slippage."""

    def evaluate_open_signals(
        self,
        db: Session,
        *,
        horizon_bars: int = 16,
    ) -> list[SignalOutcome]:
        open_signals = db.scalars(
            select(Signal).where(Signal.status == "OPEN").order_by(Signal.candle_time.asc())
        ).all()
        created: list[SignalOutcome] = []
        now = datetime.now(UTC)

        for sig in open_signals:
            future_candles = db.scalars(
                select(Candle)
                .where(
                    Candle.exchange == sig.exchange,
                    Candle.symbol == sig.symbol,
                    Candle.timeframe == sig.timeframe,
                    Candle.is_closed.is_(True),
                    Candle.open_time > sig.candle_time,
                )
                .order_by(Candle.open_time.asc())
                .limit(horizon_bars)
            ).all()

            if len(future_candles) < horizon_bars:
                continue

            entry = sig.entry_price
            inv = sig.invalidation_price
            tgt = sig.target_price
            risk_dist = abs(entry - inv)

            max_high = max(c.high for c in future_candles)
            min_low = min(c.low for c in future_candles)
            last_close = future_candles[-1].close

            mfe_pct = ((max_high - entry) / entry * 100.0) if entry > 0 else 0.0
            mae_pct = ((min_low - entry) / entry * 100.0) if entry > 0 else 0.0
            close_ret_pct = ((last_close - entry) / entry * 100.0) if entry > 0 else 0.0

            hit_inv = False
            hit_tgt = False
            hypo_r = 0.0
            for c in future_candles:
                if c.low <= inv:
                    hit_inv = True
                    hypo_r = -1.0
                    break
                if c.high >= tgt:
                    hit_tgt = True
                    hypo_r = ((tgt - entry) / risk_dist) if risk_dist > 0 else 1.5
                    break

            if not hit_inv and not hit_tgt:
                hypo_r = ((last_close - entry) / risk_dist) if risk_dist > 0 else 0.0

            linked_trade = db.scalar(
                select(JournalTrade)
                .where(JournalTrade.signal_id == sig.id)
                .order_by(JournalTrade.id.desc())
            )
            manual_px: float | None = None
            slip_bps: float | None = None
            if linked_trade is not None and entry > 0:
                manual_px = linked_trade.entry_price
                slip_bps = round(((manual_px - entry) / entry) * 10_000.0, 2)

            outcome = SignalOutcome(
                signal_id=sig.id,
                evaluated_at=now,
                horizon_bars=horizon_bars,
                max_favorable_excursion_pct=round(mfe_pct, 3),
                max_adverse_excursion_pct=round(mae_pct, 3),
                close_return_pct=round(close_ret_pct, 3),
                hit_invalidation=hit_inv,
                hit_target=hit_tgt,
                hypothetical_r_multiple=round(hypo_r, 3),
                manual_execution_price=manual_px,
                slippage_vs_signal_bps=slip_bps,
                notes=(
                    "Hit target"
                    if hit_tgt
                    else ("Hit invalidation" if hit_inv else f"Evaluasi {horizon_bars} bar selesai")
                ),
            )
            db.add(outcome)
            sig.status = "EVALUATED"
            db.commit()
            db.refresh(outcome)
            created.append(outcome)

        return created
