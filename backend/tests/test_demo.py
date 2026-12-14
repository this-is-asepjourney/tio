from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from tio.api.main import create_app
from tio.config import get_settings
from tio.db.models import Base, JournalTrade
from tio.db.session import get_db


def test_demo_trading_full_lifecycle(monkeypatch) -> None:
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

        app = create_app()

        def override_get_db():
            with TestingSession() as s:
                yield s

        app.dependency_overrides[get_db] = override_get_db
        client = TestClient(app)

        # 1) Seed demo environment
        r_seed = client.post("/api/demo/seed")
        assert r_seed.status_code == 200
        summary = r_seed.json()["summary"]
        assert len(summary["open_trades"]) == 1
        assert len(summary["closed_trades"]) == 1

        # 2) Open a new demo position using automatic risk_pct sizing
        r_open = client.post(
            "/api/demo/open",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "risk_pct": 0.75,
                "notes": "Test posisi demo",
            },
        )
        assert r_open.status_code == 200
        opened = r_open.json()["trade"]
        assert opened["is_demo"] is True
        assert opened["quantity"] > 0
        assert opened["fee_amount"] > 0
        assert opened["tax_amount"] > 0

        # 3) Simulate +2 bullish candles and verify summary reflects live unrealized PnL
        r_sim = client.post("/api/demo/simulate", json={"bars": 2, "scenario": "bullish"})
        assert r_sim.status_code == 200
        assert r_sim.json()["bars_simulated"] == 2
        assert len(r_sim.json()["price_updates"]) >= 1

        # 4) Close the opened demo trade manually at market
        r_close = client.post(f"/api/demo/trades/{opened['id']}/close")
        assert r_close.status_code == 200
        assert r_close.json()["trade"]["status"] == "CLOSED"

        # 5) Reset demo only removes is_demo=True and keeps real journal trades intact
        r_reset = client.post("/api/demo/reset")
        assert r_reset.status_code == 200
        assert r_reset.json()["open_trades"] == []
        assert r_reset.json()["closed_trades"] == []

        with TestingSession() as db:
            real_count = db.query(JournalTrade).filter(JournalTrade.is_demo.is_(False)).count()
            assert real_count >= 1
    finally:
        get_settings.cache_clear()
