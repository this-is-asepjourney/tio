from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class AssetCreateRequest(BaseModel):
    exchange: Literal["indodax", "tokocrypto"] = "indodax"
    symbol: str = Field(min_length=3, max_length=32)
    exchange_symbol: str | None = None
    sector: str | None = None
    backfill: bool = True


class AssetOut(BaseModel):
    id: int
    exchange: str
    symbol: str
    base_asset: str
    quote_asset: str
    exchange_symbol: str
    sector: str
    is_active: bool


class CandleWithIndicatorsOut(BaseModel):
    time: int
    open_time: datetime
    open: float
    high: float
    low: float
    close: float
    volume: float
    is_closed: bool = True
    ema_20: float | None = None
    ema_50: float | None = None
    ma_200: float | None = None
    bb_upper: float | None = None
    bb_mid: float | None = None
    bb_lower: float | None = None
    rsi_14: float | None = None
    adx_14: float | None = None
    volume_zscore_20: float | None = None


class LiveTickerOut(BaseModel):
    exchange: str
    symbol: str
    last_price: float
    bid: float | None = None
    ask: float | None = None
    high_24h: float | None = None
    low_24h: float | None = None
    volume_24h: float | None = None
    change_24h_pct: float | None = None
    spread_bps: float | None = None
    updated_at: datetime
    source: str = "live"


class CandlesResponse(BaseModel):
    exchange: str
    symbol: str
    timeframe: str
    regime: str
    regime_reason: str
    updated_at: datetime
    available_timeframes: list[str]
    live_ticker: LiveTickerOut | None = None
    latest_indicators: dict[str, Any]
    candles: list[CandleWithIndicatorsOut]


class SignalOutcomeOut(BaseModel):
    id: int
    evaluated_at: datetime
    horizon_bars: int
    max_favorable_excursion_pct: float
    max_adverse_excursion_pct: float
    close_return_pct: float
    hit_invalidation: bool
    hit_target: bool
    hypothetical_r_multiple: float
    manual_execution_price: float | None = None
    slippage_vs_signal_bps: float | None = None
    notes: str


class SignalOut(BaseModel):
    id: int
    asset_id: int
    exchange: str
    symbol: str
    timeframe: str
    candle_time: datetime
    strategy_slug: str
    direction: str
    status: str
    regime: str
    entry_price: float
    invalidation_price: float
    target_price: float
    atr: float
    volume_zscore: float
    spread_bps: float | None = None
    confidence: float
    reasons: list[str]
    risk_advice: dict[str, Any]
    indicators_snapshot: dict[str, Any]
    created_at: datetime
    outcome: SignalOutcomeOut | None = None


class StrategyOut(BaseModel):
    id: int
    slug: str
    name: str
    version: str
    hypothesis: str
    allowed_regimes: list[str]
    entry_rules: list[str]
    exit_rules: list[str]
    invalidation_rules: list[str]
    parameters: dict[str, Any]
    validation_summary: dict[str, Any] | None = None
    is_active: bool


class BacktestRequest(BaseModel):
    strategy_slug: str = "trend_donchian_ma"
    exchange: str = "indodax"
    symbol: str = "BTC/IDR"
    timeframe: str = "15m"
    initial_equity: float = 100_000_000.0
    fee_pct: float | None = None
    tax_pct: float | None = None
    slippage_bps: float | None = None
    run_walk_forward: bool = True


class JournalTradeCreate(BaseModel):
    signal_id: int | None = None
    exchange: str
    symbol: str
    side: str = "BUY"
    entry_price: float = Field(gt=0)
    quantity: float = Field(gt=0)
    fee_amount: float = 0.0
    tax_amount: float = 0.0
    invalidation_price: float | None = None
    target_price: float | None = None
    is_demo: bool = False
    emotions_tag: str = "disiplin"
    notes: str = ""


class JournalTradeClose(BaseModel):
    exit_price: float = Field(gt=0)
    exit_fee_amount: float = 0.0
    exit_tax_amount: float = 0.0
    notes: str | None = None


class JournalTradeOut(BaseModel):
    id: int
    signal_id: int | None = None
    exchange: str
    symbol: str
    side: str
    status: str
    entry_time: datetime
    entry_price: float
    quantity: float
    fee_amount: float
    tax_amount: float
    exit_time: datetime | None = None
    exit_price: float | None = None
    exit_fee_amount: float
    exit_tax_amount: float
    invalidation_price: float | None = None
    target_price: float | None = None
    is_demo: bool = False
    planned_risk_amount: float | None = None
    realized_pnl: float | None = None
    realized_pnl_pct: float | None = None
    r_multiple: float | None = None
    signal_vs_exec_slippage_bps: float | None = None
    emotions_tag: str
    notes: str
    current_price: float | None = None
    notional_value: float | None = None
    unrealized_pnl: float | None = None
    unrealized_pnl_pct: float | None = None
    unrealized_r_multiple: float | None = None
    distance_to_sl_pct: float | None = None
    distance_to_tp_pct: float | None = None


class DemoSeedRequest(BaseModel):
    reset_candles: bool = False
    initial_capital_idr: float = 100_000_000.0


class DemoOpenRequest(BaseModel):
    exchange: str = "indodax"
    symbol: str = "BTC/IDR"
    side: str = "BUY"
    order_type: Literal["MARKET", "LIMIT"] = "MARKET"
    entry_price: float | None = Field(default=None, gt=0)
    quantity: float | None = Field(default=None, gt=0)
    notional_idr: float | None = Field(default=None, gt=0)
    notional_usd: float | None = Field(default=None, gt=0)
    risk_pct: float | None = Field(default=0.75, gt=0, le=5.0)
    invalidation_price: float | None = Field(default=None, gt=0)
    target_price: float | None = Field(default=None, gt=0)
    auto_close_enabled: bool = True
    trailing_stop_pct: float | None = Field(default=None, ge=0.2, le=25.0)
    signal_id: int | None = None
    emotions_tag: str = "latihan_demo"
    notes: str = ""


class DemoSettingsUpdateRequest(BaseModel):
    initial_capital_idr: float | None = Field(default=None, ge=100_000, le=100_000_000_000)
    initial_capital_usd: float | None = Field(default=None, ge=10, le=10_000_000)
    display_currency: Literal["IDR", "USD", "DUAL"] | None = None
    auto_close_enabled: bool | None = None
    trailing_stop_pct: float | None = Field(default=None, ge=0.0, le=25.0)
    reset_trades: bool = False


class DemoResetRequest(BaseModel):
    initial_capital_idr: float | None = Field(default=None, ge=100_000, le=100_000_000_000)
    initial_capital_usd: float | None = Field(default=None, ge=10, le=10_000_000)


class DemoTradeUpdateRequest(BaseModel):
    invalidation_price: float | None = Field(default=None, gt=0)
    target_price: float | None = Field(default=None, gt=0)
    notes: str | None = None


class DemoAutoCloseCheckRequest(BaseModel):
    live_prices: dict[str, float] = Field(default_factory=dict)
    use_live_tickers: bool = False


class DemoTicketReviewRequest(BaseModel):
    exchange: str = "indodax"
    symbol: str = "BTC/IDR"
    timeframe: str = "15m"
    order_type: Literal["MARKET", "LIMIT"] = "MARKET"
    entry_price: float = Field(gt=0)
    invalidation_price: float | None = Field(default=None, gt=0)
    target_price: float | None = Field(default=None, gt=0)
    quantity: float = Field(gt=0)
    trailing_stop_pct: float | None = Field(default=None, ge=0.0, le=25.0)
    include_llm: bool = True


class DemoCloseRequest(BaseModel):
    exit_price: float | None = Field(default=None, gt=0)
    notes: str | None = None


class DemoSimulateRequest(BaseModel):
    bars: int = Field(default=1, ge=1, le=20)
    scenario: str = "neutral"


class AskAdvisorRequest(BaseModel):
    exchange: str = "indodax"
    symbol: str = "BTC/IDR"
    timeframe: str = "15m"
    question: str = Field(min_length=3, max_length=400)
    live: bool = False
