from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from tests.conftest import df_to_dtos, make_synthetic_candles_df
from tio.api.main import create_app
from tio.collector.service import upsert_candles
from tio.config import get_settings
from tio.db.models import Asset, Base
from tio.db.session import get_db


def test_api_end_to_end_flow(monkeypatch) -> None:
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
            asset = Asset(
                exchange="indodax",
                symbol="BTC/IDR",
                base_asset="BTC",
                quote_asset="IDR",
                exchange_symbol="btcidr",
                sector="Layer-1",
            )
            db.add(asset)
            db.commit()
            now_end = datetime.now(UTC).replace(second=0, microsecond=0) - timedelta(minutes=16)
            df = make_synthetic_candles_df(160, mode="trend_up", end_time=now_end)
            upsert_candles(db, df_to_dtos(df))

        app = create_app()

        def override_get_db():
            with TestingSession() as s:
                yield s

        app.dependency_overrides[get_db] = override_get_db
        client = TestClient(app)

        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_candles = client.get("/api/candles?exchange=indodax&symbol=BTC/IDR&timeframe=15m&limit=100")
        assert r_candles.status_code == 200
        assert len(r_candles.json()["candles"]) == 100

        r_strat = client.get("/api/strategies")
        assert r_strat.status_code == 200
        assert len(r_strat.json()) == 2

        r_bt = client.post(
            "/api/backtest/run",
            json={
                "strategy_slug": "trend_donchian_ma",
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "timeframe": "15m",
                "run_walk_forward": True,
            },
        )
        assert r_bt.status_code == 200
        assert "metrics" in r_bt.json()

        r_bt_1h = client.post(
            "/api/backtest/run",
            json={
                "strategy_slug": "trend_donchian_ma",
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "timeframe": "1h",
                "run_walk_forward": False,
            },
        )
        assert r_bt_1h.status_code == 200
        assert r_bt_1h.json()["timeframe"] == "1h"

        r_port = client.get("/api/portfolio/summary")
        assert r_port.status_code == 200
        assert "usdt_idr_rate" in r_port.json()
        assert r_port.json()["usdt_idr_rate"] > 1_000

        r_trade = client.post(
            "/api/journal/trades",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "side": "BUY",
                "entry_price": 1_000_000_000.0,
                "quantity": 0.01,
                "fee_amount": 30_000.0,
                "tax_amount": 21_000.0,
                "invalidation_price": 980_000_000.0,
            },
        )
        assert r_trade.status_code == 200
        trade_id = r_trade.json()["id"]

        r_close = client.post(
            f"/api/journal/trades/{trade_id}/close",
            json={
                "exit_price": 1_030_000_000.0,
                "exit_fee_amount": 30_900.0,
                "exit_tax_amount": 21_630.0,
            },
        )
        assert r_close.status_code == 200
        assert r_close.json()["status"] == "CLOSED"
        assert r_close.json()["realized_pnl"] > 0

        r_brief = client.get("/api/brief/latest")
        assert r_brief.status_code == 200
        assert "headline" in r_brief.json()
    finally:
        get_settings.cache_clear()
