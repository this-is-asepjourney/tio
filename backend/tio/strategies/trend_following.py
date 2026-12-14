from __future__ import annotations

import pandas as pd

from tio.config import RiskConfig
from tio.strategies.card import StrategyCandidate, StrategyCard


class TrendDonchianMAStrategy:
    card = StrategyCard(
        slug="trend_donchian_ma",
        name="Trend Following — EMA Crossover & Donchian Breakout",
        version="1.0.0",
        hypothesis=(
            "Pada fase TRENDING_UP (ADX >= 25, harga di atas MA 200), breakout Donchian 20-bar "
            "atau EMA 20/50 bullish crossover yang terkonfirmasi volume dan VWAP memiliki "
            "expectancy positif dengan trailing/ATR invalidation."
        ),
        allowed_regimes=["TRENDING_UP"],
        entry_rules=[
            "Regime harus TRENDING_UP (ADX >= 25, Close > MA200, EMA20 > EMA50)",
            "EMA20 baru crossover ke atas EMA50 ATAU Close menembus Donchian High 20-bar sebelumnya",
            "Konfirmasi volume: Volume Z-Score >= 0.5 dan Close > VWAP(20)",
        ],
        exit_rules=[
            "Target profit berbasis ATR (entry + 3.0 * ATR14)",
            "Atau tutup jika regime berubah menjadi TRENDING_DOWN / RISK_OFF",
        ],
        invalidation_rules=[
            "Harga menyentuh min(entry - 2.0 * ATR14, Donchian Low 10-bar)",
        ],
        parameters={
            "min_adx": 25.0,
            "min_volume_zscore": 0.5,
            "atr_stop_multiplier": 2.0,
            "atr_target_multiplier": 3.0,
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
        prev = df.iloc[idx - 1]
        close = float(row["close"])
        atr = float(row.get("atr_14", 0.0) or 0.0)
        if atr <= 0 or close <= 0:
            return None

        ema_20 = float(row["ema_20"])
        ema_50 = float(row["ema_50"])
        prev_ema_20 = float(prev["ema_20"])
        prev_ema_50 = float(prev["ema_50"])
        prev_donchian_high = prev.get("donchian_high_20")
        donchian_low_10 = row.get("donchian_low_10")
        vol_z = float(row.get("volume_zscore_20", 0.0) or 0.0)
        vwap = float(row.get("vwap_20", close) or close)
        adx = float(row.get("adx_14", 0.0) or 0.0)

        crossed_up = prev_ema_20 <= prev_ema_50 and ema_20 > ema_50
        donchian_breakout = pd.notna(prev_donchian_high) and close > float(prev_donchian_high)

        if not (crossed_up or donchian_breakout):
            return None
        if vol_z < 0.5 or close <= vwap:
            return None

        atr_stop = close - risk_config.atr_stop_multiplier * atr
        if pd.notna(donchian_low_10):
            invalidation = min(atr_stop, float(donchian_low_10))
        else:
            invalidation = atr_stop
        if invalidation >= close:
            invalidation = close - risk_config.atr_stop_multiplier * atr
        target = close + risk_config.atr_target_multiplier * atr

        reasons = [
            f"Regime TRENDING_UP (ADX={adx:.1f}, Close > MA200)",
            "Breakout Donchian 20-bar" if donchian_breakout else "EMA20 crossover ke atas EMA50",
            f"Volume z-score={vol_z:.2f} (>=0.5) dan Close di atas VWAP ({vwap:.4g})",
        ]
        confidence = min(0.92, 0.55 + min(adx - 25.0, 20.0) * 0.01 + min(vol_z, 3.0) * 0.06)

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
