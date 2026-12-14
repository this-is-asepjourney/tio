from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from tio.collector.base import timeframe_to_seconds


def _wilder_smooth(series: pd.Series, period: int) -> pd.Series:
    return series.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def compute_indicators(
    df: pd.DataFrame,
    *,
    timeframe: str = "15m",
    strict_closed: bool = True,
) -> pd.DataFrame:
    """Computes technical indicators purely in code on closed OHLCV candles."""
    if df.empty:
        return df.copy()

    work = df.copy()
    if "is_closed" in work.columns:
        if strict_closed:
            work = work[work["is_closed"].astype(bool)].copy()
        if work.empty:
            return work

    if "open_time" in work.columns:
        work = work.sort_values("open_time").reset_index(drop=True)

    close = work["close"].astype(float)
    high = work["high"].astype(float)
    low = work["low"].astype(float)
    volume = work["volume"].astype(float)

    # Moving averages
    work["ema_20"] = close.ewm(span=20, adjust=False).mean()
    work["ema_50"] = close.ewm(span=50, adjust=False).mean()
    work["ma_200"] = close.rolling(window=200, min_periods=50).mean()

    # True Range & ATR(14)
    prev_close = close.shift(1)
    tr1 = high - low
    tr2 = (high - prev_close).abs()
    tr3 = (low - prev_close).abs()
    tr = pd.concat([tr1, tr2, tr3], axis=1).max(axis=1)
    work["atr_14"] = _wilder_smooth(tr, 14)
    work["atr_pct"] = (work["atr_14"] / close.replace(0.0, np.nan)).fillna(0.0)

    # Directional Movement & ADX(14)
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = pd.Series(
        np.where((up_move > down_move) & (up_move > 0), up_move, 0.0),
        index=work.index,
    )
    minus_dm = pd.Series(
        np.where((down_move > up_move) & (down_move > 0), down_move, 0.0),
        index=work.index,
    )
    atr_safe = work["atr_14"].replace(0.0, np.nan)
    work["plus_di_14"] = 100.0 * (_wilder_smooth(plus_dm, 14) / atr_safe)
    work["minus_di_14"] = 100.0 * (_wilder_smooth(minus_dm, 14) / atr_safe)
    di_sum = (work["plus_di_14"] + work["minus_di_14"]).replace(0.0, np.nan)
    dx = 100.0 * ((work["plus_di_14"] - work["minus_di_14"]).abs() / di_sum)
    work["adx_14"] = _wilder_smooth(dx.fillna(0.0), 14)

    # Realized volatility (annualized)
    log_ret = np.log(close / prev_close.replace(0.0, np.nan))
    work["log_return"] = log_ret.fillna(0.0)
    bars_per_year = (365.0 * 86400.0) / float(timeframe_to_seconds(timeframe))
    work["realized_vol_20"] = work["log_return"].rolling(window=20, min_periods=10).std().fillna(
        0.0
    ) * math.sqrt(bars_per_year)

    # RSI(14) Wilder
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = _wilder_smooth(gain.fillna(0.0), 14)
    avg_loss = _wilder_smooth(loss.fillna(0.0), 14)
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi_fallback = pd.Series(np.where(avg_gain > 0, 100.0, 50.0), index=work.index)
    work["rsi_14"] = (100.0 - (100.0 / (1.0 + rs))).fillna(rsi_fallback)

    # Bollinger Bands (20, 2.0)
    bb_mid = close.rolling(window=20, min_periods=20).mean()
    bb_std = close.rolling(window=20, min_periods=20).std(ddof=0)
    work["bb_mid"] = bb_mid
    work["bb_upper"] = bb_mid + 2.0 * bb_std
    work["bb_lower"] = bb_mid - 2.0 * bb_std
    work["bb_width"] = ((work["bb_upper"] - work["bb_lower"]) / bb_mid.replace(0.0, np.nan)).fillna(
        0.0
    )
    work["bb_zscore"] = ((close - bb_mid) / bb_std.replace(0.0, np.nan)).fillna(0.0)

    # Donchian Channels
    work["donchian_high_20"] = high.rolling(window=20, min_periods=20).max()
    work["donchian_low_20"] = low.rolling(window=20, min_periods=20).min()
    work["donchian_high_10"] = high.rolling(window=10, min_periods=10).max()
    work["donchian_low_10"] = low.rolling(window=10, min_periods=10).min()

    # Volume & VWAP & Structure
    vol_ma = volume.rolling(window=20, min_periods=10).mean()
    vol_std = volume.rolling(window=20, min_periods=10).std(ddof=0)
    work["volume_ma_20"] = vol_ma
    work["volume_zscore_20"] = ((volume - vol_ma) / vol_std.replace(0.0, np.nan)).fillna(0.0)

    typical_price = (high + low + close) / 3.0
    tp_vol = (typical_price * volume).rolling(window=20, min_periods=1).sum()
    vol_sum = volume.rolling(window=20, min_periods=1).sum().replace(0.0, np.nan)
    work["vwap_20"] = (tp_vol / vol_sum).fillna(close)

    work["support_20"] = low.rolling(window=20, min_periods=10).min()
    work["resistance_20"] = high.rolling(window=20, min_periods=10).max()

    # Simple Wyckoff Effort vs Result classification
    bar_range = (high - low).replace(0.0, np.nan)
    body = (close - work["open"].astype(float)).abs()
    body_ratio = (body / bar_range).fillna(0.0)
    prev_donchian_high = work["donchian_high_20"].shift(1)

    wyckoff_tags: list[str] = []
    for idx in range(len(work)):
        vz = float(work["volume_zscore_20"].iloc[idx] or 0.0)
        br = float(body_ratio.iloc[idx] or 0.0)
        c_val = float(close.iloc[idx])
        dh_prev = prev_donchian_high.iloc[idx]
        if vz >= 2.5 and br < 0.25:
            wyckoff_tags.append("EFFORT_NO_RESULT")
        elif vz >= 2.5:
            wyckoff_tags.append("CLIMAX_VOLUME")
        elif vz >= 1.2 and pd.notna(dh_prev) and c_val > float(dh_prev):
            wyckoff_tags.append("BREAKOUT_VOLUME")
        else:
            wyckoff_tags.append("NORMAL")
    work["wyckoff_tag"] = wyckoff_tags

    return work


def _clean_number(val: Any, digits: int = 4) -> float | None:
    if val is None or pd.isna(val):
        return None
    f = float(val)
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, digits)


def extract_latest_snapshot(df: pd.DataFrame) -> dict[str, Any]:
    if df.empty:
        return {}
    row = df.iloc[-1]
    return {
        "close": _clean_number(row.get("close"), 6),
        "ema_20": _clean_number(row.get("ema_20"), 6),
        "ema_50": _clean_number(row.get("ema_50"), 6),
        "ma_200": _clean_number(row.get("ma_200"), 6),
        "adx_14": _clean_number(row.get("adx_14"), 2),
        "rsi_14": _clean_number(row.get("rsi_14"), 2),
        "atr_14": _clean_number(row.get("atr_14"), 6),
        "atr_pct": _clean_number(row.get("atr_pct"), 5),
        "realized_vol_20": _clean_number(row.get("realized_vol_20"), 4),
        "bb_upper": _clean_number(row.get("bb_upper"), 6),
        "bb_mid": _clean_number(row.get("bb_mid"), 6),
        "bb_lower": _clean_number(row.get("bb_lower"), 6),
        "bb_zscore": _clean_number(row.get("bb_zscore"), 3),
        "donchian_high_20": _clean_number(row.get("donchian_high_20"), 6),
        "donchian_low_20": _clean_number(row.get("donchian_low_20"), 6),
        "volume_zscore_20": _clean_number(row.get("volume_zscore_20"), 2),
        "vwap_20": _clean_number(row.get("vwap_20"), 6),
        "support_20": _clean_number(row.get("support_20"), 6),
        "resistance_20": _clean_number(row.get("resistance_20"), 6),
        "wyckoff_tag": str(row.get("wyckoff_tag", "NORMAL")),
    }
