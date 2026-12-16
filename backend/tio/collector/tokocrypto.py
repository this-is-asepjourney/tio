from __future__ import annotations

import threading
import time
from datetime import UTC, datetime
from typing import Any

from tio.collector.base import CandleDTO, OrderBookSnapshot, TickerDTO, is_candle_closed
from tio.collector.indodax import infer_crypto_sector

_TOKO_PAIRS_LOCK = threading.Lock()
_TOKO_PAIRS_CACHE: tuple[float, list[dict[str, Any]]] | None = None
_TOKO_CACHE_TTL = 600.0


def parse_ccxt_ohlcv(
    rows: list[list[float | int]],
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    now_utc: datetime | None = None,
) -> list[CandleDTO]:
    now = now_utc or datetime.now(UTC)
    candles: list[CandleDTO] = []
    seen_times: set[datetime] = set()
    for row in rows:
        if len(row) < 6:
            continue
        open_time = datetime.fromtimestamp(float(row[0]) / 1000.0, tz=UTC)
        if open_time in seen_times:
            continue
        seen_times.add(open_time)
        candles.append(
            CandleDTO(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                open_time=open_time,
                open=float(row[1]),
                high=float(row[2]),
                low=float(row[3]),
                close=float(row[4]),
                volume=float(row[5]),
                is_closed=is_candle_closed(open_time, timeframe, now_utc=now),
            )
        )
    candles.sort(key=lambda c: c.open_time)
    return candles


class TokocryptoPublicClient:
    """Public CCXT client for Tokocrypto (no API keys, no global Binance workarounds)."""

    def __init__(self, exchange_client: Any | None = None) -> None:
        self._exchange = exchange_client

    def _get_exchange(self) -> Any:
        if self._exchange is None:
            import ccxt

            self._exchange = ccxt.tokocrypto(
                {
                    "enableRateLimit": True,
                    "timeout": 15000,
                }
            )
        return self._exchange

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
        since_ms = int(since.timestamp() * 1000) if since is not None else None
        raw = self._get_exchange().fetch_ohlcv(
            exchange_symbol or symbol,
            timeframe=timeframe,
            since=since_ms,
            limit=limit,
        )
        candles = parse_ccxt_ohlcv(
            raw,
            exchange="tokocrypto",
            symbol=symbol,
            timeframe=timeframe,
        )
        if until is not None:
            until_utc = until if until.tzinfo else until.replace(tzinfo=UTC)
            candles = [c for c in candles if c.open_time <= until_utc]
        return candles

    def fetch_order_book(
        self,
        *,
        symbol: str,
        exchange_symbol: str,
        limit: int = 25,
    ) -> OrderBookSnapshot | None:
        raw = self._get_exchange().fetch_order_book(exchange_symbol or symbol, limit=limit)
        bids = [(float(p), float(q)) for p, q in raw.get("bids", [])]
        asks = [(float(p), float(q)) for p, q in raw.get("asks", [])]
        return OrderBookSnapshot(
            exchange="tokocrypto",
            symbol=symbol,
            fetched_at=datetime.now(UTC),
            bids=bids,
            asks=asks,
        )

    def fetch_ticker(self, *, symbol: str, exchange_symbol: str = "") -> TickerDTO:
        raw = self._get_exchange().fetch_ticker(exchange_symbol or symbol)
        last_px = float(raw.get("last") or raw.get("close") or 0.0)
        bid = float(raw["bid"]) if raw.get("bid") is not None else None
        ask = float(raw["ask"]) if raw.get("ask") is not None else None
        high_24h = float(raw["high"]) if raw.get("high") is not None else None
        low_24h = float(raw["low"]) if raw.get("low") is not None else None
        vol_24h = float(raw["baseVolume"]) if raw.get("baseVolume") is not None else None
        chg_pct = float(raw["percentage"]) if raw.get("percentage") is not None else None

        spread_bps: float | None = None
        if bid and ask and bid > 0 and ask >= bid:
            mid = (bid + ask) / 2.0
            spread_bps = round(((ask - bid) / mid) * 10_000.0, 2)

        ts_ms = raw.get("timestamp")
        updated_at = (
            datetime.fromtimestamp(float(ts_ms) / 1000.0, tz=UTC)
            if ts_ms is not None
            else datetime.now(UTC)
        )
        return TickerDTO(
            exchange="tokocrypto",
            symbol=symbol,
            last_price=last_px,
            bid=bid,
            ask=ask,
            high_24h=high_24h,
            low_24h=low_24h,
            volume_24h=vol_24h,
            change_24h_pct=chg_pct,
            spread_bps=spread_bps,
            updated_at=updated_at,
            source="live",
        )

    def fetch_available_pairs(self) -> list[dict[str, Any]]:
        """Fetches active spot markets from Tokocrypto via CCXT public API (cached 10m)."""
        global _TOKO_PAIRS_CACHE
        now_mono = time.monotonic()
        with _TOKO_PAIRS_LOCK:
            if _TOKO_PAIRS_CACHE is not None and (now_mono - _TOKO_PAIRS_CACHE[0]) < _TOKO_CACHE_TTL:
                return _TOKO_PAIRS_CACHE[1]

        markets = self._get_exchange().load_markets()
        items: list[dict[str, Any]] = []
        for sym, m in markets.items():
            if not isinstance(m, dict):
                continue
            if m.get("active") is False:
                continue
            if m.get("spot") is False:
                continue
            base = str(m.get("base") or "").strip().upper()
            quote = str(m.get("quote") or "").strip().upper()
            if not base or quote not in {"USDT", "IDR", "BIDR"}:
                continue
            items.append(
                {
                    "exchange": "tokocrypto",
                    "symbol": str(sym),
                    "base_asset": base,
                    "quote_asset": quote,
                    "exchange_symbol": str(m.get("symbol") or sym),
                    "sector": infer_crypto_sector(base),
                    "description": f"{base}/{quote} (Tokocrypto Spot)",
                }
            )
        items.sort(key=lambda x: (x["quote_asset"] != "USDT", x["base_asset"]))
        with _TOKO_PAIRS_LOCK:
            _TOKO_PAIRS_CACHE = (now_mono, items)
        return items
