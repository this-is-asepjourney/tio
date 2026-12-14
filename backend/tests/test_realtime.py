from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from tests.conftest import df_to_dtos, make_synthetic_candles_df
from tio.api.main import create_app
from tio.collector.indodax import parse_indodax_ticker_payload
from tio.collector.live import resample_ohlcv_df
from tio.collector.service import upsert_candles
from tio.config import get_settings
from tio.db.models import Asset, Base
from tio.db.session import get_db


def test_indodax_ticker_parser_computes_spread() -> None:
    payload = {
        "ticker": {
            "high": "1550000000",
            "low": "1480000000",
            "vol_btc": "12.5",
            "last": "1510000000",
            "buy": "1509000000",
            "sell": "1511000000",
            "server_time": 1708416900,
        }
    }
    dto = parse_indodax_ticker_payload(payload, symbol="BTC/IDR")
    assert dto.last_price == 1510000000.0
    assert dto.bid == 1509000000.0
    assert dto.ask == 1511000000.0
    assert dto.volume_24h == 12.5
    assert dto.spread_bps is not None and dto.spread_bps > 0


def test_resample_15m_to_1h_and_4h() -> None:
    df_15m = make_synthetic_candles_df(160, mode="trend_up")
    df_1h = resample_ohlcv_df(df_15m, "1h")
    df_4h = resample_ohlcv_df(df_15m, "4h")
    assert len(df_1h) >= 35
    assert len(df_4h) >= 8
    assert df_1h["volume"].sum() > 0


def test_multi_timeframe_candles_and_ticker_endpoints(monkeypatch) -> None:
    monkeypatch.setenv("TIO_LLM_API_KEY", "")
    get_settings.cache_clear()
    try:
        engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=engine)
        TestingSession = sessionmaker(
            bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
        )

        with TestingSession() as db:
            db.add(
                Asset(
                    exchange="indodax",
                    symbol="BTC/IDR",
                    base_asset="BTC",
                    quote_asset="IDR",
                    exchange_symbol="btcidr",
                    sector="Layer-1",
                )
            )
            db.commit()
            now_end = datetime.now(UTC).replace(second=0, microsecond=0) - timedelta(minutes=16)
            df = make_synthetic_candles_df(240, mode="trend_up", end_time=now_end)
            upsert_candles(db, df_to_dtos(df))

        app = create_app()

        def override_get_db():
            with TestingSession() as s:
                yield s

        app.dependency_overrides[get_db] = override_get_db
        client = TestClient(app)

        r_1h = client.get("/api/candles?exchange=indodax&symbol=BTC/IDR&timeframe=1h&live=false")
        assert r_1h.status_code == 200
        body = r_1h.json()
        assert body["timeframe"] == "1h"
        assert "15m" in body["available_timeframes"]
        assert body["live_ticker"] is not None

        r_bad = client.get("/api/candles?exchange=indodax&symbol=BTC/IDR&timeframe=2w&live=false")
        assert r_bad.status_code == 400

        r_ticker = client.get("/api/ticker?exchange=indodax&symbol=BTC/IDR&live=false")
        assert r_ticker.status_code == 200
        assert r_ticker.json()["source"] == "db_fallback"

        r_adv = client.get(
            "/api/analysis/realtime?exchange=indodax&symbol=BTC/IDR"
            "&timeframe=15m&live=false&include_llm=true"
        )
        assert r_adv.status_code == 200
        adv = r_adv.json()
        assert adv["verdict"] in {"BUY_SETUP", "WATCH_WAIT", "AVOID"}
        assert 0 <= adv["readiness_score"] <= 100
        assert len(adv["layers"]) == 5
        plan = adv["trade_plan"]
        assert plan["invalidation_price"] < plan["entry_price"] < plan["target_price_1"]
        assert plan["break_even_price"] > plan["entry_price"]
        assert "stage_1_filter" in adv["stages"]
        assert "stage_2_plan" in adv["stages"]
        assert "stage_3_execution" in adv["stages"]
        assert "ringkasan_eksekutif" in adv["llm_explanation"]

        r_ask = client.post(
            "/api/analysis/ask",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "timeframe": "15m",
                "question": "Berapa harga balik modal setelah fee dan pajak?",
                "live": False,
            },
        )
        assert r_ask.status_code == 200
        ask_body = r_ask.json()
        assert "answer" in ask_body and len(ask_body["answer"]) > 10
        assert "caution_note" in ask_body
    finally:
        get_settings.cache_clear()
