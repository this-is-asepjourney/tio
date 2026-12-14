from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import pandas as pd


@dataclass(slots=True)
class RegimeAssessment:
    regime: str  # TRENDING_UP | TRENDING_DOWN | SIDEWAYS | RISK_OFF
    adx_14: float
    realized_vol_20: float
    atr_pct: float
    above_ma_200: bool
    reason: str


def classify_regime(row: pd.Series | dict[str, Any]) -> RegimeAssessment:
    close = float(row.get("close", 0.0) or 0.0)
    ema_20 = float(row.get("ema_20", close) or close)
    ema_50 = float(row.get("ema_50", close) or close)
    ma_200_raw = row.get("ma_200")
    ma_200 = float(ma_200_raw) if ma_200_raw is not None and not pd.isna(ma_200_raw) else ema_50
    adx = float(row.get("adx_14", 0.0) or 0.0)
    realized_vol = float(row.get("realized_vol_20", 0.0) or 0.0)
    atr_pct = float(row.get("atr_pct", 0.0) or 0.0)

    above_ma_200 = close >= ma_200

    if realized_vol > 1.8 or atr_pct > 0.05:
        return RegimeAssessment(
            regime="RISK_OFF",
            adx_14=round(adx, 2),
            realized_vol_20=round(realized_vol, 4),
            atr_pct=round(atr_pct, 5),
            above_ma_200=above_ma_200,
            reason=f"Volatilitas ekstrem (realized_vol={realized_vol:.2f}, ATR%={atr_pct * 100:.2f}%).",
        )

    if adx >= 25.0 and close > ma_200 and ema_20 > ema_50:
        return RegimeAssessment(
            regime="TRENDING_UP",
            adx_14=round(adx, 2),
            realized_vol_20=round(realized_vol, 4),
            atr_pct=round(atr_pct, 5),
            above_ma_200=True,
            reason=f"ADX={adx:.1f} (>=25), Close > MA200, dan EMA20 > EMA50.",
        )

    if adx >= 25.0 and close < ma_200 and ema_20 < ema_50:
        return RegimeAssessment(
            regime="TRENDING_DOWN",
            adx_14=round(adx, 2),
            realized_vol_20=round(realized_vol, 4),
            atr_pct=round(atr_pct, 5),
            above_ma_200=False,
            reason=f"ADX={adx:.1f} (>=25), Close < MA200, dan EMA20 < EMA50.",
        )

    return RegimeAssessment(
        regime="SIDEWAYS",
        adx_14=round(adx, 2),
        realized_vol_20=round(realized_vol, 4),
        atr_pct=round(atr_pct, 5),
        above_ma_200=above_ma_200,
        reason=f"ADX={adx:.1f} atau MA belum searah — kondisi konsolidasi/sideways.",
    )
