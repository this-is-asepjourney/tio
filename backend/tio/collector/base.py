from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol


@dataclass(slots=True)
class CandleDTO:
    exchange: str
    symbol: str
    timeframe: str
    open_time: datetime
    open: float
    high: float
    low: float
    close: float
    volume: float
    is_closed: bool


@dataclass(slots=True)
class OrderBookSnapshot:
    exchange: str
    symbol: str
    fetched_at: datetime
    bids: list[tuple[float, float]]
    asks: list[tuple[float, float]]


@dataclass(slots=True)
class TickerDTO:
    exchange: str
    symbol: str
    last_price: float
    bid: float | None
    ask: float | None
    high_24h: float | None
    low_24h: float | None
    volume_24h: float | None
    change_24h_pct: float | None
    spread_bps: float | None
    updated_at: datetime
    source: str = "live"


SUPPORTED_TIMEFRAMES: tuple[str, ...] = ("1m", "5m", "15m", "30m", "1h", "4h", "1d")


class ExchangeClient(Protocol):
    def fetch_ohlcv(
        self,
        *,
        symbol: str,
        exchange_symbol: str,
        timeframe: str,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 300,
    ) -> list[CandleDTO]: ...

    def fetch_order_book(
        self,
        *,
        symbol: str,
        exchange_symbol: str,
        limit: int = 25,
    ) -> OrderBookSnapshot | None: ...


_TIMEFRAME_SECONDS = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
}

_INDODAX_TF_MAP = {
    "1m": "1",
    "5m": "5",
    "15m": "15",
    "30m": "30",
    "1h": "60",
    "4h": "240",
    "1d": "1D",
}


def timeframe_to_seconds(timeframe: str) -> int:
    if timeframe not in _TIMEFRAME_SECONDS:
        raise ValueError(f"Unsupported timeframe: {timeframe}")
    return _TIMEFRAME_SECONDS[timeframe]


def timeframe_to_indodax_tf(timeframe: str) -> str:
    if timeframe not in _INDODAX_TF_MAP:
        raise ValueError(f"Unsupported Indodax timeframe: {timeframe}")
    return _INDODAX_TF_MAP[timeframe]


def is_candle_closed(
    open_time: datetime,
    timeframe: str,
    now_utc: datetime | None = None,
    buffer_seconds: int = 5,
) -> bool:
    """Returns True only when the candle close boundary has fully elapsed."""
    now = now_utc or datetime.now(UTC)
    if open_time.tzinfo is None:
        open_time = open_time.replace(tzinfo=UTC)
    if now.tzinfo is None:
        now = now.replace(tzinfo=UTC)
    close_time = open_time + timedelta(seconds=timeframe_to_seconds(timeframe))
    return now >= close_time + timedelta(seconds=buffer_seconds)
