from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.collector.base import timeframe_to_seconds
from tio.db.models import Candle


@dataclass(slots=True)
class FreshnessReport:
    exchange: str
    symbol: str
    timeframe: str
    is_healthy: bool
    is_stale: bool
    staleness_minutes: float | None
    closed_bars_count: int
    missing_bars: int
    latest_closed_candle_time: datetime | None
    gap_timestamps: list[datetime] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)


def evaluate_candle_health(
    closed_open_times: list[datetime],
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    now_utc: datetime | None = None,
    max_staleness_minutes: int = 35,
    max_missing_bars_in_lookback: int = 2,
    lookback_bars: int = 220,
) -> FreshnessReport:
    now = now_utc or datetime.now(UTC)
    if now.tzinfo is None:
        now = now.replace(tzinfo=UTC)

    times = sorted(
        {t if t.tzinfo is not None else t.replace(tzinfo=UTC) for t in closed_open_times}
    )
    if not times:
        return FreshnessReport(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            is_healthy=False,
            is_stale=True,
            staleness_minutes=None,
            closed_bars_count=0,
            missing_bars=lookback_bars,
            latest_closed_candle_time=None,
            reasons=["Belum ada candle closed di database."],
        )

    tf_sec = timeframe_to_seconds(timeframe)
    latest_open = times[-1]
    latest_close = latest_open + timedelta(seconds=tf_sec)
    staleness_min = max(0.0, (now - latest_close).total_seconds() / 60.0)
    is_stale = staleness_min > float(max_staleness_minutes)

    recent_times = times[-lookback_bars:]
    gap_timestamps: list[datetime] = []
    for idx in range(1, len(recent_times)):
        prev_t = recent_times[idx - 1]
        curr_t = recent_times[idx]
        diff_sec = int((curr_t - prev_t).total_seconds())
        if diff_sec > tf_sec:
            steps = (diff_sec // tf_sec) - 1
            for step in range(1, steps + 1):
                gap_timestamps.append(prev_t + timedelta(seconds=step * tf_sec))

    missing_bars = len(gap_timestamps)
    reasons: list[str] = []
    if is_stale:
        reasons.append(
            f"Data basi: candle closed terakhir berumur {staleness_min:.1f} menit "
            f"(batas {max_staleness_minutes} menit)."
        )
    if missing_bars > max_missing_bars_in_lookback:
        reasons.append(
            f"Celah data terdeteksi: {missing_bars} bar hilang pada {len(recent_times)} bar terakhir "
            f"(batas {max_missing_bars_in_lookback})."
        )

    is_healthy = not is_stale and missing_bars <= max_missing_bars_in_lookback
    return FreshnessReport(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        is_healthy=is_healthy,
        is_stale=is_stale,
        staleness_minutes=round(staleness_min, 2),
        closed_bars_count=len(times),
        missing_bars=missing_bars,
        latest_closed_candle_time=latest_open,
        gap_timestamps=gap_timestamps,
        reasons=reasons,
    )


def check_db_candle_health(
    db: Session,
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    now_utc: datetime | None = None,
    max_staleness_minutes: int = 35,
    max_missing_bars_in_lookback: int = 2,
    lookback_bars: int = 220,
) -> FreshnessReport:
    rows = db.scalars(
        select(Candle.open_time)
        .where(
            Candle.exchange == exchange,
            Candle.symbol == symbol,
            Candle.timeframe == timeframe,
            Candle.is_closed.is_(True),
        )
        .order_by(Candle.open_time.desc())
        .limit(lookback_bars)
    ).all()
    return evaluate_candle_health(
        list(reversed(rows)),
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        now_utc=now_utc,
        max_staleness_minutes=max_staleness_minutes,
        max_missing_bars_in_lookback=max_missing_bars_in_lookback,
        lookback_bars=lookback_bars,
    )
