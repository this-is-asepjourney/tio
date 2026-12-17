from __future__ import annotations

import threading
import time
from datetime import UTC, datetime, timedelta

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.collector.base import (
    SUPPORTED_TIMEFRAMES,
    OrderBookSnapshot,
    TickerDTO,
    timeframe_to_seconds,
)
from tio.collector.indodax import IndodaxPublicClient
from tio.collector.service import upsert_candles
from tio.collector.tokocrypto import TokocryptoPublicClient
from tio.db.models import Asset, Candle

_RESAMPLE_FREQ = {
    "30m": "30min",
    "1h": "1h",
    "4h": "4h",
    "1d": "1D",
}

_lock = threading.Lock()
_ticker_cache: dict[tuple[str, str], tuple[float, TickerDTO]] = {}
_ohlcv_cache: dict[tuple[str, str, str], float] = {}
_orderbook_cache: dict[tuple[str, str], tuple[float, OrderBookSnapshot]] = {}

TICKER_TTL_SECONDS = 4.0
OHLCV_TTL_SECONDS = 10.0
ORDERBOOK_TTL_SECONDS = 10.0


def resample_ohlcv_df(df_15m: pd.DataFrame, target_timeframe: str) -> pd.DataFrame:
    """Resamples 15m OHLCV DataFrame into higher timeframes (30m, 1h, 4h, 1d)."""
    if df_15m.empty or target_timeframe not in _RESAMPLE_FREQ:
        return pd.DataFrame()

    work = df_15m.copy()
    work["open_time"] = pd.to_datetime(work["open_time"], utc=True)
    work = work.sort_values("open_time").set_index("open_time")
    freq = _RESAMPLE_FREQ[target_timeframe]

    agg = work.resample(freq, label="left", closed="left").agg(
        {
            "open": "first",
            "high": "max",
            "low": "min",
            "close": "last",
            "volume": "sum",
            "is_closed": "min",
        }
    )
    agg = agg.dropna(subset=["open", "close"]).reset_index()
    agg["is_closed"] = agg["is_closed"].astype(bool)
    return agg


class LiveMarketService:
    """Provides rate-limited live public tickers, live forming candles, and multi-timeframe loading."""

    def __init__(self) -> None:
        self._indodax = IndodaxPublicClient(timeout_seconds=8.0)
        self._tokocrypto = TokocryptoPublicClient()

    def _resolve_exchange_symbol(self, db: Session, exchange: str, symbol: str) -> str:
        asset = db.scalar(
            select(Asset).where(Asset.exchange == exchange, Asset.symbol == symbol)
        )
        if asset is not None:
            return asset.exchange_symbol
        if exchange == "indodax":
            return symbol.lower().replace("/", "")
        return symbol

    def get_live_ticker(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        live: bool = True,
    ) -> TickerDTO | None:
        key = (exchange, symbol)
        now_mono = time.monotonic()

        if live:
            with _lock:
                cached = _ticker_cache.get(key)
                if cached is not None and (now_mono - cached[0]) < TICKER_TTL_SECONDS:
                    return cached[1]

            ex_symbol = self._resolve_exchange_symbol(db, exchange, symbol)
            try:
                if exchange == "indodax":
                    dto = self._indodax.fetch_ticker(symbol=symbol, exchange_symbol=ex_symbol)
                elif exchange == "tokocrypto":
                    dto = self._tokocrypto.fetch_ticker(symbol=symbol, exchange_symbol=ex_symbol)
                else:
                    dto = None

                if dto is not None and dto.last_price > 0:
                    with _lock:
                        _ticker_cache[key] = (now_mono, dto)
                    return dto
            except Exception:
                pass

        # Fallback to latest candle in DB
        latest_c = db.scalar(
            select(Candle)
            .where(Candle.exchange == exchange, Candle.symbol == symbol)
            .order_by(Candle.open_time.desc())
            .limit(1)
        )
        if latest_c is None:
            return None

        prev_24h = db.scalar(
            select(Candle)
            .where(
                Candle.exchange == exchange,
                Candle.symbol == symbol,
                Candle.open_time <= latest_c.open_time - timedelta(hours=24),
            )
            .order_by(Candle.open_time.desc())
            .limit(1)
        )
        chg_pct = None
        if prev_24h is not None and prev_24h.close > 0:
            chg_pct = round(((latest_c.close - prev_24h.close) / prev_24h.close) * 100.0, 2)

        return TickerDTO(
            exchange=exchange,
            symbol=symbol,
            last_price=round(float(latest_c.close), 6),
            bid=None,
            ask=None,
            high_24h=round(float(latest_c.high), 6),
            low_24h=round(float(latest_c.low), 6),
            volume_24h=round(float(latest_c.volume), 4),
            change_24h_pct=chg_pct,
            spread_bps=None,
            updated_at=latest_c.open_time,
            source="db_fallback",
        )

    def get_live_orderbook(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        live: bool = True,
    ) -> OrderBookSnapshot | None:
        if not live:
            return None
        key = (exchange, symbol)
        now_mono = time.monotonic()
        with _lock:
            cached = _orderbook_cache.get(key)
            if cached is not None and (now_mono - cached[0]) < ORDERBOOK_TTL_SECONDS:
                return cached[1]

        ex_symbol = self._resolve_exchange_symbol(db, exchange, symbol)
        try:
            snap: OrderBookSnapshot | None = None
            if exchange == "indodax":
                snap = self._indodax.fetch_order_book(
                    symbol=symbol, exchange_symbol=ex_symbol, limit=25
                )
            elif exchange == "tokocrypto":
                snap = self._tokocrypto.fetch_order_book(
                    symbol=symbol, exchange_symbol=ex_symbol, limit=25
                )
            if snap is not None:
                with _lock:
                    _orderbook_cache[key] = (now_mono, snap)
                return snap
        except Exception:
            pass
        return None

    def refresh_live_candles(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int = 250,
    ) -> int:
        if timeframe not in SUPPORTED_TIMEFRAMES:
            return 0

        key = (exchange, symbol, timeframe)
        now_mono = time.monotonic()
        with _lock:
            last_fetch = _ohlcv_cache.get(key)
            if last_fetch is not None and (now_mono - last_fetch) < OHLCV_TTL_SECONDS:
                return 0

        ex_symbol = self._resolve_exchange_symbol(db, exchange, symbol)
        now = datetime.now(UTC)
        tf_sec = timeframe_to_seconds(timeframe)
        since = now - timedelta(seconds=tf_sec * max(limit, 50))
        try:
            if exchange == "indodax":
                candles = self._indodax.fetch_ohlcv(
                    symbol=symbol,
                    exchange_symbol=ex_symbol,
                    timeframe=timeframe,
                    since=since,
                    until=now,
                    limit=limit,
                )
            elif exchange == "tokocrypto":
                candles = self._tokocrypto.fetch_ohlcv(
                    symbol=symbol,
                    exchange_symbol=ex_symbol,
                    timeframe=timeframe,
                    since=since,
                    until=now,
                    limit=limit,
                )
            else:
                candles = []

            count = upsert_candles(db, candles)
            if count > 0:
                with _lock:
                    _ohlcv_cache[key] = time.monotonic()
            return count
        except Exception:
            return 0

    def load_candles_for_timeframe(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int = 260,
        include_forming: bool = True,
    ) -> pd.DataFrame:
        stmt = select(Candle).where(
            Candle.exchange == exchange,
            Candle.symbol == symbol,
            Candle.timeframe == timeframe,
        )
        if not include_forming:
            stmt = stmt.where(Candle.is_closed.is_(True))
        rows = db.scalars(stmt.order_by(Candle.open_time.desc()).limit(limit)).all()

        if len(rows) >= 20 or timeframe not in _RESAMPLE_FREQ:
            if not rows:
                return pd.DataFrame()
            rows = list(reversed(rows))
            return pd.DataFrame(
                [
                    {
                        "open_time": r.open_time,
                        "open": r.open,
                        "high": r.high,
                        "low": r.low,
                        "close": r.close,
                        "volume": r.volume,
                        "is_closed": r.is_closed,
                    }
                    for r in rows
                ]
            )

        # Fallback resample from stored 15m candles (great for offline/demo 30m, 1h, 4h, 1d)
        mult = max(1, timeframe_to_seconds(timeframe) // 900)
        base_stmt = (
            select(Candle)
            .where(
                Candle.exchange == exchange,
                Candle.symbol == symbol,
                Candle.timeframe == "15m",
            )
            .order_by(Candle.open_time.desc())
            .limit(min(limit * mult + 40, 2000))
        )
        base_rows = list(reversed(db.scalars(base_stmt).all()))
        if not base_rows:
            return pd.DataFrame()
        df_15m = pd.DataFrame(
            [
                {
                    "open_time": r.open_time,
                    "open": r.open,
                    "high": r.high,
                    "low": r.low,
                    "close": r.close,
                    "volume": r.volume,
                    "is_closed": r.is_closed,
                }
                for r in base_rows
            ]
        )
        return resample_ohlcv_df(df_15m, timeframe).tail(limit).reset_index(drop=True)
