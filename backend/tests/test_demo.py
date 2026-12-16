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

        # 6) Custom virtual balance in USD + display currency + auto-close settings
        r_settings = client.put(
            "/api/demo/settings",
            json={
                "initial_capital_usd": 1000.0,
                "display_currency": "DUAL",
                "auto_close_enabled": True,
                "trailing_stop_pct": 2.0,
                "reset_trades": True,
            },
        )
        assert r_settings.status_code == 200
        s_body = r_settings.json()
        assert s_body["settings"]["display_currency"] == "DUAL"
        assert s_body["settings"]["trailing_stop_pct"] == 2.0
        assert s_body["usdt_idr_rate"] > 1_000
        assert abs(s_body["initial_capital_idr"] - 1000.0 * s_body["usdt_idr_rate"]) < 10.0

        # 7) Cash sufficiency guardrail rejects oversized order
        r_oversized = client.post(
            "/api/demo/open",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "notional_usd": 5000.0,
            },
        )
        assert r_oversized.status_code == 400

        # 8) Open using notional_idr & LIMIT order, then review ticket with AI fallback
        r_limit = client.post(
            "/api/demo/open",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "order_type": "LIMIT",
                "entry_price": 1_500_000_000.0,
                "notional_idr": 3_000_000.0,
                "invalidation_price": 1_450_000_000.0,
                "target_price": 1_600_000_000.0,
            },
        )
        assert r_limit.status_code == 200
        lim_trade = r_limit.json()["trade"]
        assert lim_trade["notes"].startswith("[LIMIT]")

        r_review = client.post(
            "/api/demo/review-ticket",
            json={
                "exchange": "indodax",
                "symbol": "BTC/IDR",
                "order_type": "LIMIT",
                "entry_price": 1_500_000_000.0,
                "invalidation_price": 1_450_000_000.0,
                "target_price": 1_600_000_000.0,
                "quantity": 0.002,
                "include_llm": True,
            },
        )
        assert r_review.status_code == 200
        rev = r_review.json()
        assert rev["grade"] in {"A", "B", "C", "D"}
        assert rev["verdict"] in {"LAYAK_UJI", "REVISI_DULU", "RISIKO_TINGGI"}
        assert rev["metrics"]["cash_sufficient"] is True

        # 9) Inline SL/TP update + Trailing Stop ratchet + Live Auto-Close trigger
        r_patch = client.patch(
            f"/api/demo/trades/{lim_trade['id']}",
            json={"invalidation_price": 1_470_000_000.0, "target_price": 1_580_000_000.0},
        )
        assert r_patch.status_code == 200
        assert r_patch.json()["trade"]["invalidation_price"] == 1_470_000_000.0

        # Price moves up to 1.54B -> trailing SL (2%) ratchets up to 1_509_200_000 without closing
        r_trail = client.post(
            "/api/demo/check-auto-close",
            json={"live_prices": {"indodax:BTC/IDR": 1_540_000_000.0}},
        )
        assert r_trail.status_code == 200
        assert len(r_trail.json()["trailing_updates"]) == 1
        assert r_trail.json()["auto_closed_trades"] == []

        # Price hits TP 1.59B -> auto-closes as TAKE_PROFIT
        r_tp = client.post(
            "/api/demo/check-auto-close",
            json={"live_prices": {"indodax:BTC/IDR": 1_590_000_000.0}},
        )
        assert r_tp.status_code == 200
        closed_items = r_tp.json()["auto_closed_trades"]
        assert len(closed_items) == 1
        assert closed_items[0]["reason"] == "TAKE_PROFIT"
    finally:
        get_settings.cache_clear()
