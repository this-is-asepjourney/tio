from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from tio.collector.base import (
    CandleDTO,
    OrderBookSnapshot,
    TickerDTO,
    is_candle_closed,
    timeframe_to_indodax_tf,
    timeframe_to_seconds,
)


def parse_indodax_history_payload(
    payload: list[dict[str, Any]],
    *,
    symbol: str,
    timeframe: str,
    now_utc: datetime | None = None,
) -> list[CandleDTO]:
    now = now_utc or datetime.now(UTC)
    candles: list[CandleDTO] = []
    seen_times: set[datetime] = set()
    for row in payload:
        ts_raw = row.get("Time")
        if ts_raw is None:
            continue
        open_time = datetime.fromtimestamp(int(ts_raw), tz=UTC)
        if open_time in seen_times:
            continue
        seen_times.add(open_time)
        candles.append(
            CandleDTO(
                exchange="indodax",
                symbol=symbol,
                timeframe=timeframe,
                open_time=open_time,
                open=float(row["Open"]),
                high=float(row["High"]),
                low=float(row["Low"]),
                close=float(row["Close"]),
                volume=float(row.get("Volume", 0) or 0),
                is_closed=is_candle_closed(open_time, timeframe, now_utc=now),
            )
        )
    candles.sort(key=lambda c: c.open_time)
    return candles


def parse_indodax_depth_payload(
    payload: dict[str, Any],
    *,
    symbol: str,
    fetched_at: datetime | None = None,
) -> OrderBookSnapshot:
    bids = sorted(
        [(float(p), float(q)) for p, q in payload.get("buy", [])],
        key=lambda x: x[0],
        reverse=True,
    )
    asks = sorted(
        [(float(p), float(q)) for p, q in payload.get("sell", [])],
        key=lambda x: x[0],
    )
    return OrderBookSnapshot(
        exchange="indodax",
        symbol=symbol,
        fetched_at=fetched_at or datetime.now(UTC),
        bids=bids,
        asks=asks,
    )


def parse_indodax_ticker_payload(
    payload: dict[str, Any],
    *,
    symbol: str,
    fetched_at: datetime | None = None,
) -> TickerDTO:
    ticker = payload.get("ticker", payload)
    last_px = float(ticker.get("last") or 0.0)
    bid = float(ticker["buy"]) if ticker.get("buy") is not None else None
    ask = float(ticker["sell"]) if ticker.get("sell") is not None else None
    high_24h = float(ticker["high"]) if ticker.get("high") is not None else None
    low_24h = float(ticker["low"]) if ticker.get("low") is not None else None

    base = symbol.split("/")[0].lower() if "/" in symbol else ""
    vol_raw = ticker.get(f"vol_{base}") or ticker.get("vol_idr")
    vol_24h = float(vol_raw) if vol_raw is not None else None

    spread_bps: float | None = None
    if bid and ask and bid > 0 and ask >= bid:
        mid = (bid + ask) / 2.0
        spread_bps = round(((ask - bid) / mid) * 10_000.0, 2)

    ts_raw = ticker.get("server_time")
    updated_at = (
        datetime.fromtimestamp(int(ts_raw), tz=UTC)
        if ts_raw is not None
        else (fetched_at or datetime.now(UTC))
    )

    return TickerDTO(
        exchange="indodax",
        symbol=symbol,
        last_price=last_px,
        bid=bid,
        ask=ask,
        high_24h=high_24h,
        low_24h=low_24h,
        volume_24h=vol_24h,
        change_24h_pct=None,
        spread_bps=spread_bps,
        updated_at=updated_at,
        source="live",
    )


class IndodaxPublicClient:
    """Public REST client for Indodax (no API key required)."""

    BASE_URL = "https://indodax.com"

    def __init__(self, timeout_seconds: float = 15.0, client: httpx.Client | None = None) -> None:
        self._timeout = timeout_seconds
        self._client = client

    def fetch_ohlcv(
        self,
        *,
        symbol: str,
        exchange_symbol: str,
        timeframe: str,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 300,
    ) -> list[CandleDTO]:
        now = datetime.now(UTC)
        end_dt = until or now
        tf_sec = timeframe_to_seconds(timeframe)
        start_dt = since or (end_dt - timedelta(seconds=tf_sec * max(limit, 1)))
        params = {
            "symbol": exchange_symbol.lower(),
            "tf": timeframe_to_indodax_tf(timeframe),
            "from": int(start_dt.timestamp()),
            "to": int(end_dt.timestamp()),
        }
        url = f"{self.BASE_URL}/tradingview/history_v2"
        if self._client is not None:
            resp = self._client.get(url, params=params, timeout=self._timeout)
        else:
            with httpx.Client(timeout=self._timeout) as client:
                resp = client.get(url, params=params)
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list):
            return []
        candles = parse_indodax_history_payload(
            data, symbol=symbol, timeframe=timeframe, now_utc=now
        )
        if limit > 0 and len(candles) > limit:
            return candles[-limit:]
        return candles

    def fetch_order_book(
        self,
        *,
        symbol: str,
        exchange_symbol: str,
        limit: int = 25,
    ) -> OrderBookSnapshot | None:
        pair_underscore = symbol.lower().replace("/", "_")
        url = f"{self.BASE_URL}/api/depth/{pair_underscore}"
        if self._client is not None:
            resp = self._client.get(url, timeout=self._timeout)
        else:
            with httpx.Client(timeout=self._timeout) as client:
                resp = client.get(url, timeout=self._timeout)
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, dict):
            return None
        snapshot = parse_indodax_depth_payload(data, symbol=symbol)
        snapshot.bids = snapshot.bids[:limit]
        snapshot.asks = snapshot.asks[:limit]
        return snapshot

    def fetch_ticker(self, *, symbol: str, exchange_symbol: str = "") -> TickerDTO:
        pair_underscore = symbol.lower().replace("/", "_")
        url = f"{self.BASE_URL}/api/ticker/{pair_underscore}"
        if self._client is not None:
            resp = self._client.get(url, timeout=self._timeout)
        else:
            with httpx.Client(timeout=self._timeout) as client:
                resp = client.get(url, timeout=self._timeout)
        resp.raise_for_status()
        data = resp.json()
        return parse_indodax_ticker_payload(data, symbol=symbol)
