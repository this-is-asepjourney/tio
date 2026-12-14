from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol

import pandas as pd
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.config import RiskConfig
from tio.db.models import Strategy


class StrategyCard(BaseModel):
    slug: str
    name: str
    version: str = "1.0.0"
    hypothesis: str
    allowed_regimes: list[str]
    entry_rules: list[str]
    exit_rules: list[str]
    invalidation_rules: list[str]
    parameters: dict[str, Any] = Field(default_factory=dict)


@dataclass(slots=True)
class StrategyCandidate:
    strategy_slug: str
    direction: str  # LONG
    regime: str
    entry_price: float
    invalidation_price: float
    target_price: float
    atr: float
    volume_zscore: float
    confidence: float
    reasons: list[str] = field(default_factory=list)


class TradingStrategy(Protocol):
    card: StrategyCard

    def evaluate_bar(
        self,
        df: pd.DataFrame,
        idx: int,
        *,
        regime: str,
        risk_config: RiskConfig,
    ) -> StrategyCandidate | None: ...


def sync_strategy_cards_to_db(db: Session, strategies: list[TradingStrategy]) -> list[Strategy]:
    synced: list[Strategy] = []
    for strat in strategies:
        card = strat.card
        row = db.scalar(select(Strategy).where(Strategy.slug == card.slug))
        if row is None:
            row = Strategy(
                slug=card.slug,
                name=card.name,
                version=card.version,
                hypothesis=card.hypothesis,
                allowed_regimes_json=card.allowed_regimes,
                entry_rules_json=card.entry_rules,
                exit_rules_json=card.exit_rules,
                invalidation_rules_json=card.invalidation_rules,
                parameters_json=card.parameters,
                is_active=True,
            )
            db.add(row)
        else:
            row.name = card.name
            row.version = card.version
            row.hypothesis = card.hypothesis
            row.allowed_regimes_json = card.allowed_regimes
            row.entry_rules_json = card.entry_rules
            row.exit_rules_json = card.exit_rules
            row.invalidation_rules_json = card.invalidation_rules
            row.parameters_json = card.parameters
        db.commit()
        db.refresh(row)
        synced.append(row)
    return synced
