from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class WatchlistItem(BaseModel):
    exchange: str
    symbol: str
    exchange_symbol: str
    base_asset: str
    quote_asset: str
    sector: str = "Crypto"


class LiquidityConfig(BaseModel):
    max_spread_bps: float = 40.0
    min_depth_idr: float = 50_000_000.0
    min_depth_usdt: float = 3_000.0
    max_estimated_slippage_bps: float = 30.0
    reference_order_idr: float = 10_000_000.0
    reference_order_usdt: float = 650.0


class RiskConfig(BaseModel):
    default_equity_idr: float = 100_000_000.0
    usdt_idr_fallback_rate: float = 16_200.0
    risk_per_trade_pct: float = 0.75
    min_risk_per_trade_pct: float = 0.5
    max_risk_per_trade_pct: float = 1.0
    max_asset_allocation_pct: float = 10.0
    core_assets: list[str] = Field(default_factory=lambda: ["BTC", "ETH"])
    max_open_positions: int = 5
    daily_loss_warning_pct: float = 2.0
    max_drawdown_warning_pct: float = 10.0
    atr_stop_multiplier: float = 2.0
    atr_target_multiplier: float = 3.0


class CostsConfig(BaseModel):
    indodax_fee_pct: float = 0.30
    tokocrypto_fee_pct: float = 0.10
    indonesia_tax_pct: float = 0.21
    default_slippage_bps: float = 15.0


class RssFeedConfig(BaseModel):
    name: str
    url: str


class AppConfig(BaseModel):
    timeframe: str = "15m"
    poll_interval_seconds: int = 60
    backfill_bars: int = 400
    max_staleness_minutes: int = 35
    max_missing_bars_in_lookback: int = 2
    watchlist: list[WatchlistItem] = Field(default_factory=list)
    liquidity: LiquidityConfig = Field(default_factory=LiquidityConfig)
    risk: RiskConfig = Field(default_factory=RiskConfig)
    costs: CostsConfig = Field(default_factory=CostsConfig)
    rss_feeds: list[RssFeedConfig] = Field(default_factory=list)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="TIO_",
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "sqlite:///./tio_local.db"
    config_path: str = ""
    timeframe: str = "15m"
    poll_interval_seconds: int = 60
    enable_scheduler: bool = False

    llm_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    llm_api_key: str = ""
    llm_small_model: str = "gemini-3.5-flash-lite"
    llm_large_model: str = "gemini-3.5-flash"
    llm_daily_budget_usd: float = 1.0

    telegram_bot_token: str = ""
    telegram_chat_id: str = ""

    api_bind_host: str = "127.0.0.1"
    api_port: int = 8010
    tz: str = "Asia/Jakarta"
    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:3010,http://127.0.0.1:3010"
    )

    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


def _resolve_config_path(config_path: str | None = None) -> Path | None:
    candidates: list[Path] = []
    if config_path:
        candidates.append(Path(config_path))
    env_path = get_settings().config_path
    if env_path:
        candidates.append(Path(env_path))

    here = Path(__file__).resolve()
    candidates.extend(
        [
            Path.cwd() / "config" / "settings.yaml",
            Path.cwd().parent / "config" / "settings.yaml",
            here.parents[2] / "config" / "settings.yaml",
            here.parents[3] / "config" / "settings.yaml",
        ]
    )
    for path in candidates:
        if path.is_file():
            return path
    return None


def load_app_config(config_path: str | None = None) -> AppConfig:
    resolved = _resolve_config_path(config_path)
    raw: dict[str, Any] = {}
    if resolved is not None:
        with resolved.open("r", encoding="utf-8") as fh:
            loaded = yaml.safe_load(fh)
            if isinstance(loaded, dict):
                raw = loaded
    cfg = AppConfig.model_validate(raw)
    settings = get_settings()
    if settings.timeframe:
        cfg.timeframe = settings.timeframe
    if settings.poll_interval_seconds:
        cfg.poll_interval_seconds = settings.poll_interval_seconds
    return cfg
