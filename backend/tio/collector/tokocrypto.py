from __future__ import annotations

import threading
import time
from datetime import UTC, datetime
from typing import Any

import httpx

from tio.collector.base import CandleDTO, OrderBookSnapshot, TickerDTO, is_candle_closed
from tio.collector.indodax import infer_crypto_sector

TOKOCRYPTO_OPEN_API = "https://www.tokocrypto.com/open/v1"
MARKET_DATA_API = "https://data-api.binance.vision/api/v3"

_TOKO_PAIRS_LOCK = threading.Lock()
_TOKO_PAIRS_CACHE: tuple[float, list[dict[str, Any]]] | None = None
_TOKO_CACHE_TTL = 600.0


def _to_toko_underscore(symbol: str) -> str:
    s = symbol.strip().upper().replace("-", "/")
    if "/" in s:
        base, quote = s.split("/", 1)
        return f"{base}_{quote}"
    if "_" in s:
        return s
    for quote in ("USDT", "BIDR", "IDR", "BTC", "ETH"):
        if s.endswith(quote) and len(s) > len(quote):
            return f"{s[:-len(quote)]}_{quote}"
    return s


def _to_compact_symbol(symbol: str) -> str:
    return symbol.strip().upper().replace("/", "").replace("_", "").replace("-", "")


def _map_depth_limit(limit: int) -> int:
    for candidate in (5, 10, 20, 50, 100):
        if limit <= candidate:
            return candidate
    return 100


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
    """Public client for Tokocrypto (official Open API + Binance public market mirror, with CCXT fallback)."""

    def __init__(self, exchange_client: Any | None = None) -> None:
        self._exchange = exchange_client
        self._ccxt_fallback: Any | None = None

    def _get_exchange(self) -> Any:
        if self._exchange is not None:
            return self._exchange
        if self._ccxt_fallback is None:
            import ccxt

            self._ccxt_fallback = ccxt.tokocrypto(
                {
                    "enableRateLimit": True,
                    "timeout": 15000,
                }
            )
        return self._ccxt_fallback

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
        raw: list[list[float | int]] | None = None

        if self._exchange is not None:
            raw = self._exchange.fetch_ohlcv(
                exchange_symbol or symbol,
                timeframe=timeframe,
                since=since_ms,
                limit=limit,
            )
        else:
            compact = _to_compact_symbol(exchange_symbol or symbol)
            params: dict[str, Any] = {
                "symbol": compact,
                "interval": timeframe,
                "limit": min(max(limit, 1), 1000),
            }
            if since_ms is not None:
                params["startTime"] = since_ms
            if until is not None:
                until_utc = until if until.tzinfo else until.replace(tzinfo=UTC)
                params["endTime"] = int(until_utc.timestamp() * 1000)

            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.get(f"{MARKET_DATA_API}/klines", params=params)
                    resp.raise_for_status()
                    data = resp.json()
                    if isinstance(data, list) and data:
                        raw = data
            except Exception:
                raw = None

            if raw is None:
                raw = self._get_exchange().fetch_ohlcv(
                    exchange_symbol or symbol,
                    timeframe=timeframe,
                    since=since_ms,
                    limit=limit,
                )

        candles = parse_ccxt_ohlcv(
            raw or [],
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
        if self._exchange is not None:
            raw = self._exchange.fetch_order_book(exchange_symbol or symbol, limit=limit)
            bids = [(float(p), float(q)) for p, q in raw.get("bids", [])]
            asks = [(float(p), float(q)) for p, q in raw.get("asks", [])]
            return OrderBookSnapshot(
                exchange="tokocrypto",
                symbol=symbol,
                fetched_at=datetime.now(UTC),
                bids=bids,
                asks=asks,
            )

        depth_limit = _map_depth_limit(limit)
        try:
            with httpx.Client(timeout=12.0) as client:
                resp = client.get(
                    f"{TOKOCRYPTO_OPEN_API}/market/depth",
                    params={
                        "symbol": _to_toko_underscore(exchange_symbol or symbol),
                        "limit": depth_limit,
                    },
                )
                resp.raise_for_status()
                payload = resp.json()
                if payload.get("code") == 0 and isinstance(payload.get("data"), dict):
                    data = payload["data"]
                    bids = [(float(p), float(q)) for p, q in data.get("bids", [])]
                    asks = [(float(p), float(q)) for p, q in data.get("asks", [])]
                    return OrderBookSnapshot(
                        exchange="tokocrypto",
                        symbol=symbol,
                        fetched_at=datetime.now(UTC),
                        bids=bids,
                        asks=asks,
                    )
        except Exception:
            pass

        try:
            with httpx.Client(timeout=12.0) as client:
                resp = client.get(
                    f"{MARKET_DATA_API}/depth",
                    params={
                        "symbol": _to_compact_symbol(exchange_symbol or symbol),
                        "limit": depth_limit,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                bids = [(float(p), float(q)) for p, q in data.get("bids", [])]
                asks = [(float(p), float(q)) for p, q in data.get("asks", [])]
                return OrderBookSnapshot(
                    exchange="tokocrypto",
                    symbol=symbol,
                    fetched_at=datetime.now(UTC),
                    bids=bids,
                    asks=asks,
                )
        except Exception:
            pass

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
        if self._exchange is None:
            try:
                with httpx.Client(timeout=12.0) as client:
                    resp = client.get(
                        f"{MARKET_DATA_API}/ticker/24hr",
                        params={"symbol": _to_compact_symbol(exchange_symbol or symbol)},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                last_px = float(data.get("lastPrice") or 0.0)
                bid = float(data["bidPrice"]) if data.get("bidPrice") not in (None, "") else None
                ask = float(data["askPrice"]) if data.get("askPrice") not in (None, "") else None
                high_24h = float(data["highPrice"]) if data.get("highPrice") not in (None, "") else None
                low_24h = float(data["lowPrice"]) if data.get("lowPrice") not in (None, "") else None
                vol_24h = float(data["volume"]) if data.get("volume") not in (None, "") else None
                chg_pct = (
                    float(data["priceChangePercent"])
                    if data.get("priceChangePercent") not in (None, "")
                    else None
                )
                spread_bps: float | None = None
                if bid and ask and bid > 0 and ask >= bid:
                    mid = (bid + ask) / 2.0
                    spread_bps = round(((ask - bid) / mid) * 10_000.0, 2)
                ts_ms = data.get("closeTime")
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
            except Exception:
                pass

        raw = self._get_exchange().fetch_ticker(exchange_symbol or symbol)
        last_px = float(raw.get("last") or raw.get("close") or 0.0)
        bid = float(raw["bid"]) if raw.get("bid") is not None else None
        ask = float(raw["ask"]) if raw.get("ask") is not None else None
        high_24h = float(raw["high"]) if raw.get("high") is not None else None
        low_24h = float(raw["low"]) if raw.get("low") is not None else None
        vol_24h = float(raw["baseVolume"]) if raw.get("baseVolume") is not None else None
        chg_pct = float(raw["percentage"]) if raw.get("percentage") is not None else None

        spread_bps = None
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
        """Fetches active spot markets from Tokocrypto Open API (cached 10m), with CCXT fallback."""
        global _TOKO_PAIRS_CACHE
        now_mono = time.monotonic()
        with _TOKO_PAIRS_LOCK:
            if _TOKO_PAIRS_CACHE is not None and (now_mono - _TOKO_PAIRS_CACHE[0]) < _TOKO_CACHE_TTL:
                return _TOKO_PAIRS_CACHE[1]

        items: list[dict[str, Any]] = []
        if self._exchange is None:
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.get(f"{TOKOCRYPTO_OPEN_API}/common/symbols")
                    resp.raise_for_status()
                    payload = resp.json()
                raw_list = (payload.get("data") or {}).get("list") or []
                seen: set[str] = set()
                for m in raw_list:
                    if not isinstance(m, dict):
                        continue
                    status_val = m.get("status")
                    if status_val not in (1, "1", "TRADING", True, None):
                        continue
                    base = str(m.get("baseAsset") or "").strip().upper()
                    quote = str(m.get("quoteAsset") or "").strip().upper()
                    if not base or quote not in {"USDT", "IDR", "BIDR"}:
                        continue
                    std_sym = f"{base}/{quote}"
                    if std_sym in seen:
                        continue
                    seen.add(std_sym)
                    items.append(
                        {
                            "exchange": "tokocrypto",
                            "symbol": std_sym,
                            "base_asset": base,
                            "quote_asset": quote,
                            "exchange_symbol": str(m.get("symbol") or std_sym),
                            "sector": infer_crypto_sector(base),
                            "description": f"{base}/{quote} (Tokocrypto Spot)",
                        }
                    )
            except Exception:
                items = []

        if not items:
            markets = self._get_exchange().load_markets()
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
        if items:
            with _TOKO_PAIRS_LOCK:
                _TOKO_PAIRS_CACHE = (now_mono, items)
        return items
