from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import pandas as pd


@dataclass(slots=True)
class AnomalyAlert:
    exchange: str
    symbol: str
    timeframe: str
    candle_time: datetime
    anomaly_type: str  # VOLUME_SPIKE | PRICE_SHOCK | WYCKOFF_CLIMAX
    severity: str  # MEDIUM | HIGH
    volume_zscore: float
    price_change_pct: float
    message: str


def scan_anomalies(
    df: pd.DataFrame,
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
) -> list[AnomalyAlert]:
    """Scans the latest closed candle for volume/price/Wyckoff anomalies."""
    if df.empty or len(df) < 25:
        return []

    latest = df.iloc[-1]
    prev = df.iloc[-2]
    candle_time = latest["open_time"]
    if isinstance(candle_time, pd.Timestamp):
        candle_time = candle_time.to_pydatetime()

    prev_close = float(prev["close"])
    close = float(latest["close"])
    high = float(latest["high"])
    low = float(latest["low"])
    atr = float(latest.get("atr_14", 0.0) or 0.0)
    vol_z = float(latest.get("volume_zscore_20", 0.0) or 0.0)
    wyckoff_tag = str(latest.get("wyckoff_tag", "NORMAL"))

    pct_change = ((close - prev_close) / prev_close * 100.0) if prev_close > 0 else 0.0
    ret_std = float(df["log_return"].iloc[-21:-1].std() or 0.0) * 100.0
    bar_range = high - low

    alerts: list[AnomalyAlert] = []
    if vol_z >= 2.5:
        alerts.append(
            AnomalyAlert(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                candle_time=candle_time,
                anomaly_type="VOLUME_SPIKE",
                severity="HIGH" if vol_z >= 3.5 else "MEDIUM",
                volume_zscore=round(vol_z, 2),
                price_change_pct=round(pct_change, 2),
                message=(
                    f"Lonjakan volume {symbol} ({exchange} {timeframe}): "
                    f"z-score={vol_z:.2f}, perubahan harga {pct_change:+.2f}%."
                ),
            )
        )

    if (ret_std > 0 and abs(pct_change) >= 3.0 * ret_std) or (atr > 0 and bar_range >= 2.5 * atr):
        alerts.append(
            AnomalyAlert(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                candle_time=candle_time,
                anomaly_type="PRICE_SHOCK",
                severity="HIGH" if abs(pct_change) >= 3.0 else "MEDIUM",
                volume_zscore=round(vol_z, 2),
                price_change_pct=round(pct_change, 2),
                message=(
                    f"Anomali pergerakan harga {symbol} ({exchange} {timeframe}): "
                    f"{pct_change:+.2f}% (range {bar_range:.4g} vs ATR {atr:.4g})."
                ),
            )
        )

    if wyckoff_tag in {"CLIMAX_VOLUME", "EFFORT_NO_RESULT"}:
        alerts.append(
            AnomalyAlert(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                candle_time=candle_time,
                anomaly_type="WYCKOFF_CLIMAX",
                severity="MEDIUM",
                volume_zscore=round(vol_z, 2),
                price_change_pct=round(pct_change, 2),
                message=(
                    f"Sinyal struktur Wyckoff {wyckoff_tag} di {symbol} ({exchange}): "
                    f"volume z-score={vol_z:.2f}, close={close:.4g}."
                ),
            )
        )

    return alerts
