from __future__ import annotations

import pandas as pd

from tio.config import RiskConfig
from tio.strategies.card import StrategyCandidate, StrategyCard


class SidewaysRSIBBStrategy:
    card = StrategyCard(
        slug="sideways_rsi_bb",
        name="Mean Reversion — RSI Oversold & Lower Bollinger Band",
        version="1.0.0",
        hypothesis=(
            "Pada pasar SIDEWAYS tanpa volatilitas ekstrem, pantulan dari Lower Bollinger Band "
            "saat RSI(14) <= 32 cenderung kembali ke rata-rata (BB mid) selama tidak terjadi "
            "panic breakdown."
        ),
        allowed_regimes=["SIDEWAYS"],
        entry_rules=[
            "Regime harus SIDEWAYS (bukan RISK_OFF atau trending kuat)",
            "RSI(14) <= 32 dan Close <= Lower Bollinger Band(20, 2.0)",
            "Bukan panic breakdown (penolakan wick bawah atau tidak disertai CLIMAX_VOLUME jual)",
        ],
        exit_rules=[
            "Target utama di Middle Bollinger Band (SMA 20), dengan minimum R:R >= 1.2",
        ],
        invalidation_rules=[
            "Harga menyentuh entry - 2.0 * ATR14 (atau breakdown dari rentang sideways)",
        ],
        parameters={
            "rsi_oversold": 32.0,
            "bb_period": 20,
            "bb_std": 2.0,
            "min_rr": 1.2,
        },
    )

    def evaluate_bar(
        self,
        df: pd.DataFrame,
        idx: int,
        *,
        regime: str,
        risk_config: RiskConfig,
    ) -> StrategyCandidate | None:
        if regime not in self.card.allowed_regimes or idx < 25:
            return None

        row = df.iloc[idx]
        close = float(row["close"])
        high = float(row["high"])
        low = float(row["low"])
        atr = float(row.get("atr_14", 0.0) or 0.0)
        rsi = float(row.get("rsi_14", 50.0) or 50.0)
        bb_lower = row.get("bb_lower")
        bb_mid = row.get("bb_mid")
        vol_z = float(row.get("volume_zscore_20", 0.0) or 0.0)
        wyckoff_tag = str(row.get("wyckoff_tag", "NORMAL"))

        if atr <= 0 or close <= 0 or pd.isna(bb_lower) or pd.isna(bb_mid):
            return None
        if rsi > 32.0 or close > float(bb_lower):
            return None

        bar_range = max(high - low, 1e-12)
        close_pos = (close - low) / bar_range
        if wyckoff_tag == "CLIMAX_VOLUME" and close_pos < 0.30:
            return None

        invalidation = close - risk_config.atr_stop_multiplier * atr
        target = max(float(bb_mid), close + 1.5 * risk_config.atr_stop_multiplier * atr)
        stop_dist = close - invalidation
        if stop_dist <= 0 or (target - close) / stop_dist < 1.2:
            return None

        reasons = [
            "Regime SIDEWAYS cocok untuk mean reversion",
            f"RSI(14)={rsi:.1f} (<=32) dan Close ({close:.4g}) <= BB Lower ({float(bb_lower):.4g})",
            f"Target mean reversion ke BB Mid / R:R >= 1.2 (Wyckoff={wyckoff_tag})",
        ]
        confidence = min(0.88, 0.55 + max(0.0, 32.0 - rsi) * 0.015)

        return StrategyCandidate(
            strategy_slug=self.card.slug,
            direction="LONG",
            regime=regime,
            entry_price=round(close, 6),
            invalidation_price=round(invalidation, 6),
            target_price=round(target, 6),
            atr=round(atr, 6),
            volume_zscore=round(vol_z, 2),
            confidence=round(confidence, 2),
            reasons=reasons,
        )
