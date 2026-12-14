from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta

import pandas as pd
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from tio.collector.base import CandleDTO
from tio.db.models import Base


@pytest.fixture()
def db_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    with session_factory() as session:
        yield session


def make_synthetic_candles_df(
    bars: int = 280,
    *,
    mode: str = "trend_up",
    start_price: float = 1_000_000_000.0,
    end_time: datetime | None = None,
) -> pd.DataFrame:
    end_dt = end_time or datetime.now(UTC).replace(second=0, microsecond=0) - timedelta(minutes=15)
    rows = []
    price = start_price
    for i in range(bars):
        open_time = end_dt - timedelta(minutes=15 * (bars - 1 - i))
        if mode == "trend_up":
            drift = 0.0022 if i > 40 else 0.0002
            if i == bars - 1:
                drift = 0.015
        elif mode == "sideways":
            drift = 0.004 * math.sin(i / 3.0)
            if i == bars - 1:
                drift = -0.025
        else:
            drift = 0.08 * (1 if i % 2 == 0 else -1)  # extreme vol for RISK_OFF

        o = price
        c = max(100.0, o * (1.0 + drift))
        h = max(o, c) * 1.003
        low_p = min(o, c) * 0.997
        vol = 15.0 + (40.0 if i == bars - 1 else abs(math.cos(i)) * 2.0)
        rows.append(
            {
                "open_time": open_time,
                "open": o,
                "high": h,
                "low": low_p,
                "close": c,
                "volume": vol,
                "is_closed": True,
            }
        )
        price = c
    return pd.DataFrame(rows)


def df_to_dtos(
    df: pd.DataFrame,
    *,
    exchange: str = "indodax",
    symbol: str = "BTC/IDR",
    timeframe: str = "15m",
) -> list[CandleDTO]:
    return [
        CandleDTO(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            open_time=row["open_time"].to_pydatetime()
            if hasattr(row["open_time"], "to_pydatetime")
            else row["open_time"],
            open=float(row["open"]),
            high=float(row["high"]),
            low=float(row["low"]),
            close=float(row["close"]),
            volume=float(row["volume"]),
            is_closed=bool(row["is_closed"]),
        )
        for _, row in df.iterrows()
    ]
