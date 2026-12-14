from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.collector.base import CandleDTO, ExchangeClient, OrderBookSnapshot, timeframe_to_seconds
from tio.collector.health import FreshnessReport, check_db_candle_health
from tio.collector.indodax import IndodaxPublicClient
from tio.collector.tokocrypto import TokocryptoPublicClient
from tio.config import AppConfig, load_app_config
from tio.db.models import Asset, Candle
from tio.db.session import log_system_event


def upsert_candles(db: Session, candles: list[CandleDTO]) -> int:
    if not candles:
        return 0
    now = datetime.now(UTC)
    count = 0
    for dto in candles:
        open_time = dto.open_time if dto.open_time.tzinfo else dto.open_time.replace(tzinfo=UTC)
        existing = db.get(Candle, (dto.exchange, dto.symbol, dto.timeframe, open_time))
        if existing is None:
            db.add(
                Candle(
                    exchange=dto.exchange,
                    symbol=dto.symbol,
                    timeframe=dto.timeframe,
                    open_time=open_time,
                    open=dto.open,
                    high=dto.high,
                    low=dto.low,
                    close=dto.close,
                    volume=dto.volume,
                    is_closed=dto.is_closed,
                    fetched_at=now,
                )
            )
            count += 1
        else:
            existing.open = dto.open
            existing.high = dto.high
            existing.low = dto.low
            existing.close = dto.close
            existing.volume = dto.volume
            existing.is_closed = dto.is_closed
            existing.fetched_at = now
            count += 1
    db.commit()
    return count


class CollectorService:
    """Coordinates backfill, 60s polling, automatic gap-fill, and freshness reporting."""

    def __init__(
        self,
        config: AppConfig | None = None,
        clients: dict[str, ExchangeClient] | None = None,
    ) -> None:
        self.config = config or load_app_config()
        self.clients: dict[str, ExchangeClient] = clients or {
            "indodax": IndodaxPublicClient(),
            "tokocrypto": TokocryptoPublicClient(),
        }

    def sync_watchlist_assets(self, db: Session) -> list[Asset]:
        synced: list[Asset] = []
        for item in self.config.watchlist:
            asset = db.scalar(
                select(Asset).where(
                    Asset.exchange == item.exchange,
                    Asset.symbol == item.symbol,
                )
            )
            if asset is None:
                asset = Asset(
                    exchange=item.exchange,
                    symbol=item.symbol,
                    base_asset=item.base_asset,
                    quote_asset=item.quote_asset,
                    exchange_symbol=item.exchange_symbol,
                    sector=item.sector,
                    is_active=True,
                )
                db.add(asset)
                db.commit()
                db.refresh(asset)
            else:
                asset.exchange_symbol = item.exchange_symbol
                asset.sector = item.sector
                asset.is_active = True
                db.commit()
            synced.append(asset)
        return synced

    def _client_for(self, exchange: str) -> ExchangeClient:
        if exchange not in self.clients:
            raise ValueError(f"Unsupported exchange: {exchange}")
        return self.clients[exchange]

    def backfill_asset(
        self,
        db: Session,
        asset: Asset,
        *,
        timeframe: str | None = None,
        bars: int | None = None,
    ) -> int:
        tf = timeframe or self.config.timeframe
        target_bars = bars or self.config.backfill_bars
        tf_sec = timeframe_to_seconds(tf)
        now = datetime.now(UTC)
        since = now - timedelta(seconds=tf_sec * target_bars)

        client = self._client_for(asset.exchange)
        candles = client.fetch_ohlcv(
            symbol=asset.symbol,
            exchange_symbol=asset.exchange_symbol,
            timeframe=tf,
            since=since,
            until=now,
            limit=target_bars,
        )
        upserted = upsert_candles(db, candles)
        log_system_event(
            db,
            module="collector",
            event_type="backfill",
            message=f"Backfill {asset.exchange} {asset.symbol} ({tf}): {upserted} candles",
            details={"exchange": asset.exchange, "symbol": asset.symbol, "count": upserted},
        )
        return upserted

    def poll_asset(
        self,
        db: Session,
        asset: Asset,
        *,
        timeframe: str | None = None,
        fetch_orderbook: bool = True,
    ) -> tuple[int, FreshnessReport, OrderBookSnapshot | None]:
        tf = timeframe or self.config.timeframe
        client = self._client_for(asset.exchange)
        now = datetime.now(UTC)
        tf_sec = timeframe_to_seconds(tf)
        since = now - timedelta(seconds=tf_sec * 40)

        upserted = 0
        orderbook: OrderBookSnapshot | None = None
        try:
            candles = client.fetch_ohlcv(
                symbol=asset.symbol,
                exchange_symbol=asset.exchange_symbol,
                timeframe=tf,
                since=since,
                until=now,
                limit=50,
            )
            upserted = upsert_candles(db, candles)
        except Exception as exc:
            log_system_event(
                db,
                level="ERROR",
                module="collector",
                event_type="fetch_error",
                message=f"Gagal fetch OHLCV {asset.exchange} {asset.symbol}: {exc}",
            )

        health = check_db_candle_health(
            db,
            exchange=asset.exchange,
            symbol=asset.symbol,
            timeframe=tf,
            now_utc=now,
            max_staleness_minutes=self.config.max_staleness_minutes,
            max_missing_bars_in_lookback=self.config.max_missing_bars_in_lookback,
        )

        # Auto gap-fill when missing bars detected
        if health.missing_bars > 0:
            try:
                earliest_gap = min(health.gap_timestamps) if health.gap_timestamps else since
                gap_candles = client.fetch_ohlcv(
                    symbol=asset.symbol,
                    exchange_symbol=asset.exchange_symbol,
                    timeframe=tf,
                    since=earliest_gap - timedelta(seconds=tf_sec * 2),
                    until=now,
                    limit=250,
                )
                upserted += upsert_candles(db, gap_candles)
                health = check_db_candle_health(
                    db,
                    exchange=asset.exchange,
                    symbol=asset.symbol,
                    timeframe=tf,
                    now_utc=now,
                    max_staleness_minutes=self.config.max_staleness_minutes,
                    max_missing_bars_in_lookback=self.config.max_missing_bars_in_lookback,
                )
            except Exception as exc:
                log_system_event(
                    db,
                    level="WARNING",
                    module="collector",
                    event_type="gap_backfill_error",
                    message=f"Gagal gap-fill {asset.exchange} {asset.symbol}: {exc}",
                )

        if not health.is_healthy:
            log_system_event(
                db,
                level="WARNING",
                module="collector",
                event_type="data_unhealthy",
                message=f"Kesehatan data {asset.exchange} {asset.symbol}: {'; '.join(health.reasons)}",
                details={
                    "staleness_minutes": health.staleness_minutes,
                    "missing_bars": health.missing_bars,
                },
            )

        if fetch_orderbook:
            try:
                orderbook = client.fetch_order_book(
                    symbol=asset.symbol,
                    exchange_symbol=asset.exchange_symbol,
                    limit=25,
                )
            except Exception as exc:
                log_system_event(
                    db,
                    level="WARNING",
                    module="collector",
                    event_type="orderbook_error",
                    message=f"Gagal fetch orderbook {asset.exchange} {asset.symbol}: {exc}",
                )

        return upserted, health, orderbook
