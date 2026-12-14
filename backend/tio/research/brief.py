from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.regime import classify_regime
from tio.config import AppConfig, load_app_config
from tio.db.models import Asset, NewsItem, PortfolioSnapshot, Signal, SystemLog
from tio.db.session import log_system_event
from tio.research.llm import DailyMarketBrief, LLMClient
from tio.research.rss import ingest_rss_feeds
from tio.strategies.engine import load_closed_candles_df


class DailyBriefService:
    def __init__(
        self,
        config: AppConfig | None = None,
        llm_client: LLMClient | None = None,
    ) -> None:
        self.config = config or load_app_config()
        self.llm = llm_client or LLMClient()

    def refresh_and_classify_news(self, db: Session) -> list[NewsItem]:
        inserted = ingest_rss_feeds(db, self.config.rss_feeds)
        unclassified = db.scalars(
            select(NewsItem)
            .where(NewsItem.sentiment.is_(None))
            .order_by(NewsItem.published_at.desc())
            .limit(15)
        ).all()
        for item in unclassified:
            res = self.llm.classify_news(
                db,
                title=item.title,
                raw_summary=item.raw_summary,
                source=item.source,
            )
            item.sector = res.sector
            item.sentiment = res.sentiment
            item.impact_score = res.impact_score
            item.llm_summary = res.summary
            db.commit()
        return inserted

    def build_facts_bundle(self, db: Session) -> dict[str, Any]:
        assets = db.scalars(select(Asset).where(Asset.is_active.is_(True))).all()
        asset_facts: list[dict[str, Any]] = []
        for asset in assets:
            raw_df = load_closed_candles_df(
                db,
                exchange=asset.exchange,
                symbol=asset.symbol,
                timeframe=self.config.timeframe,
                limit=250,
            )
            if len(raw_df) < 30:
                continue
            df = compute_indicators(raw_df, timeframe=self.config.timeframe, strict_closed=True)
            if df.empty:
                continue
            snap = extract_latest_snapshot(df)
            reg = classify_regime(df.iloc[-1])
            asset_facts.append(
                {
                    "exchange": asset.exchange,
                    "symbol": asset.symbol,
                    "regime": reg.regime,
                    "close": snap.get("close"),
                    "rsi_14": snap.get("rsi_14"),
                    "adx_14": snap.get("adx_14"),
                    "volume_zscore_20": snap.get("volume_zscore_20"),
                }
            )

        cutoff = datetime.now(UTC) - timedelta(hours=24)
        recent_signals = db.scalars(
            select(Signal)
            .where(Signal.created_at >= cutoff)
            .order_by(Signal.created_at.desc())
            .limit(10)
        ).all()

        recent_news = db.scalars(
            select(NewsItem).order_by(NewsItem.published_at.desc()).limit(10)
        ).all()

        latest_port = db.scalar(
            select(PortfolioSnapshot).order_by(PortfolioSnapshot.snapshot_time.desc()).limit(1)
        )
        portfolio_fact = (
            {
                "total_equity_idr": latest_port.total_equity_idr,
                "daily_pnl_pct": latest_port.daily_pnl_pct,
                "drawdown_pct": latest_port.drawdown_pct,
                "open_positions_count": latest_port.open_positions_count,
                "warnings": latest_port.warnings_json,
            }
            if latest_port is not None
            else {"total_equity_idr": self.config.risk.default_equity_idr, "warnings": []}
        )

        return {
            "generated_at": datetime.now(UTC).isoformat(),
            "timeframe": self.config.timeframe,
            "assets": asset_facts,
            "recent_signals": [
                {
                    "exchange": s.exchange,
                    "symbol": s.symbol,
                    "direction": s.direction,
                    "strategy_slug": s.strategy_slug,
                    "entry_price": s.entry_price,
                    "invalidation_price": s.invalidation_price,
                    "target_price": s.target_price,
                    "regime": s.regime,
                }
                for s in recent_signals
            ],
            "news_items": [
                {
                    "source": n.source,
                    "title": n.title,
                    "sector": n.sector,
                    "sentiment": n.sentiment,
                    "url": n.url,
                }
                for n in recent_news
            ],
            "portfolio": portfolio_fact,
        }

    def generate_and_store(self, db: Session) -> DailyMarketBrief:
        facts = self.build_facts_bundle(db)
        brief = self.llm.generate_daily_brief(db, facts_bundle=facts)
        log_system_event(
            db,
            module="research",
            event_type="daily_brief",
            message=brief.headline,
            details=brief.model_dump(),
        )
        return brief

    def get_latest_brief(self, db: Session) -> dict[str, Any] | None:
        row = db.scalar(
            select(SystemLog)
            .where(SystemLog.event_type == "daily_brief")
            .order_by(SystemLog.created_at.desc())
            .limit(1)
        )
        if row is None or not row.details_json:
            return None
        return {"created_at": row.created_at.isoformat(), **row.details_json}
