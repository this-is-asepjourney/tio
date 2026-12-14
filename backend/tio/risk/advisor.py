from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from tio.config import RiskConfig


@dataclass(slots=True)
class PortfolioRiskState:
    total_equity_idr: float
    open_positions_count: int = 0
    open_asset_exposure_pct: dict[str, float] = field(default_factory=dict)
    daily_pnl_pct: float = 0.0
    drawdown_pct: float = 0.0


@dataclass(slots=True)
class RiskAdvice:
    risk_per_trade_pct: float
    risk_amount_quote: float
    suggested_quantity: float
    suggested_notional_quote: float
    suggested_allocation_pct: float
    risk_reward_ratio: float
    stop_distance_pct: float
    is_blocked_by_warning: bool
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "risk_per_trade_pct": self.risk_per_trade_pct,
            "risk_amount_quote": self.risk_amount_quote,
            "suggested_quantity": self.suggested_quantity,
            "suggested_notional_quote": self.suggested_notional_quote,
            "suggested_allocation_pct": self.suggested_allocation_pct,
            "risk_reward_ratio": self.risk_reward_ratio,
            "stop_distance_pct": self.stop_distance_pct,
            "is_blocked_by_warning": self.is_blocked_by_warning,
            "warnings": self.warnings,
        }


class RiskAdvisor:
    """Computes position sizing & risk warnings strictly as manual decision support."""

    def __init__(self, config: RiskConfig | None = None) -> None:
        self.config = config or RiskConfig()

    def advise(
        self,
        *,
        base_asset: str,
        quote_asset: str,
        entry_price: float,
        invalidation_price: float,
        target_price: float,
        regime: str,
        portfolio: PortfolioRiskState,
    ) -> RiskAdvice:
        warnings: list[str] = []
        is_idr = quote_asset.upper() == "IDR"
        rate = self.config.usdt_idr_fallback_rate if not is_idr else 1.0
        equity_quote = max(portfolio.total_equity_idr / rate, 1.0)

        risk_pct = min(
            max(self.config.risk_per_trade_pct, self.config.min_risk_per_trade_pct),
            self.config.max_risk_per_trade_pct,
        )
        risk_amount_quote = equity_quote * (risk_pct / 100.0)
        stop_distance = abs(entry_price - invalidation_price)
        stop_distance_pct = (stop_distance / entry_price * 100.0) if entry_price > 0 else 0.0
        reward_distance = abs(target_price - entry_price)
        rr = (reward_distance / stop_distance) if stop_distance > 0 else 0.0

        if stop_distance > 0 and entry_price > 0:
            suggested_qty = risk_amount_quote / stop_distance
        else:
            suggested_qty = 0.0

        suggested_notional_quote = suggested_qty * entry_price
        suggested_alloc_pct = (suggested_notional_quote / equity_quote) * 100.0

        is_core = base_asset.upper() in {a.upper() for a in self.config.core_assets}
        existing_asset_pct = portfolio.open_asset_exposure_pct.get(base_asset.upper(), 0.0)

        if not is_core:
            remaining_alloc_pct = max(
                0.0, self.config.max_asset_allocation_pct - existing_asset_pct
            )
            if suggested_alloc_pct > remaining_alloc_pct:
                cap_notional = equity_quote * (remaining_alloc_pct / 100.0)
                suggested_qty = (cap_notional / entry_price) if entry_price > 0 else 0.0
                suggested_notional_quote = suggested_qty * entry_price
                suggested_alloc_pct = remaining_alloc_pct
                warnings.append(
                    f"Alokasi {base_asset} dibatasi maks {self.config.max_asset_allocation_pct:.1f}% "
                    f"modal (tersisa {remaining_alloc_pct:.1f}%)."
                )

        blocked = False
        if portfolio.open_positions_count >= self.config.max_open_positions:
            blocked = True
            warnings.append(
                f"Posisi terbuka ({portfolio.open_positions_count}) sudah mencapai batas maks "
                f"{self.config.max_open_positions}."
            )
        if portfolio.daily_pnl_pct <= -abs(self.config.daily_loss_warning_pct):
            blocked = True
            warnings.append(
                f"Peringatan rugi harian {portfolio.daily_pnl_pct:.2f}% "
                f"(batas -{self.config.daily_loss_warning_pct:.1f}%): berhenti trading sampai besok."
            )
        if portfolio.drawdown_pct >= self.config.max_drawdown_warning_pct:
            blocked = True
            warnings.append(
                f"Peringatan drawdown {portfolio.drawdown_pct:.2f}% "
                f"(batas {self.config.max_drawdown_warning_pct:.1f}%): review strategi dulu sebelum entry."
            )
        if regime == "RISK_OFF":
            blocked = True
            warnings.append("Regime pasar RISK-OFF: hindari entry baru.")

        return RiskAdvice(
            risk_per_trade_pct=round(risk_pct, 2),
            risk_amount_quote=round(risk_amount_quote, 4),
            suggested_quantity=round(suggested_qty, 8),
            suggested_notional_quote=round(suggested_notional_quote, 4),
            suggested_allocation_pct=round(suggested_alloc_pct, 2),
            risk_reward_ratio=round(rr, 2),
            stop_distance_pct=round(stop_distance_pct, 2),
            is_blocked_by_warning=blocked,
            warnings=warnings,
        )
