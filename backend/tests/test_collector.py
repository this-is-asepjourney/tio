from __future__ import annotations

from datetime import UTC, datetime, timedelta

from tio.collector.base import is_candle_closed
from tio.collector.health import evaluate_candle_health
from tio.collector.indodax import parse_indodax_depth_payload, parse_indodax_history_payload
from tio.collector.tokocrypto import parse_ccxt_ohlcv


def test_indodax_history_parser_sorts_and_checks_closed() -> None:
    now = datetime(2026, 12, 14, 1, 20, 0, tzinfo=UTC)
    t_closed = int(datetime(2026, 12, 14, 1, 0, 0, tzinfo=UTC).timestamp())
    t_open = int(datetime(2026, 12, 14, 1, 15, 0, tzinfo=UTC).timestamp())

    # Out-of-order + string volume
    payload = [
        {"Time": t_open, "Open": 100, "High": 105, "Low": 99, "Close": 104, "Volume": "2.5"},
        {"Time": t_closed, "Open": 95, "High": 101, "Low": 94, "Close": 100, "Volume": "10.0"},
    ]
    candles = parse_indodax_history_payload(payload, symbol="BTC/IDR", timeframe="15m", now_utc=now)
    assert len(candles) == 2
    assert candles[0].open_time < candles[1].open_time
    assert candles[0].volume == 10.0
    assert candles[0].is_closed is True
    assert candles[1].is_closed is False


def test_indodax_depth_parser_sorts_bids_desc_asks_asc() -> None:
    payload = {
        "buy": [["100", "1.0"], ["102", "2.0"]],
        "sell": [["105", "1.5"], ["103", "0.5"]],
    }
    snap = parse_indodax_depth_payload(payload, symbol="BTC/IDR")
    assert snap.bids[0][0] == 102.0
    assert snap.asks[0][0] == 103.0


def test_tokocrypto_ccxt_parser() -> None:
    now = datetime(2026, 12, 14, 2, 0, 0, tzinfo=UTC)
    t1 = int((now - timedelta(minutes=30)).timestamp() * 1000)
    t2 = int((now - timedelta(minutes=5)).timestamp() * 1000)
    rows = [[t1, 90000, 90500, 89900, 90400, 5.2], [t2, 90400, 90600, 90300, 90500, 1.1]]
    candles = parse_ccxt_ohlcv(
        rows, exchange="tokocrypto", symbol="BTC/USDT", timeframe="15m", now_utc=now
    )
    assert len(candles) == 2
    assert candles[0].is_closed is True
    assert candles[1].is_closed is False


def test_is_candle_closed_boundary() -> None:
    open_t = datetime(2026, 12, 14, 0, 0, 0, tzinfo=UTC)
    assert (
        is_candle_closed(open_t, "15m", now_utc=datetime(2026, 12, 14, 0, 14, 59, tzinfo=UTC))
        is False
    )
    assert (
        is_candle_closed(open_t, "15m", now_utc=datetime(2026, 12, 14, 0, 15, 6, tzinfo=UTC))
        is True
    )


def test_freshness_health_detects_stale_and_gaps() -> None:
    now = datetime(2026, 12, 14, 3, 0, 0, tzinfo=UTC)
    # 4 missing bars in between + latest bar 60 mins old
    base = now - timedelta(minutes=210)
    times = [base + timedelta(minutes=15 * i) for i in range(10) if i not in (3, 4, 5, 6)]
    report = evaluate_candle_health(
        times,
        exchange="indodax",
        symbol="BTC/IDR",
        timeframe="15m",
        now_utc=now,
        max_staleness_minutes=35,
        max_missing_bars_in_lookback=2,
    )
    assert report.is_healthy is False
    assert report.is_stale is True
    assert report.missing_bars == 4
