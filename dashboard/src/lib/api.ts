export function getApiBase(): string {
  const configured = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim().replace(/\/$/, "");
  const normalized = configured.toLowerCase();
  if (!configured || normalized === "auto" || normalized === "proxy") {
    if (typeof window !== "undefined") {
      return "";
    }
    const apiPort = (process.env.NEXT_PUBLIC_API_PORT || "8010").trim();
    return `http://127.0.0.1:${apiPort}`;
  }
  return configured;
}

export const API_BASE = getApiBase();

export interface Asset {
  id: number;
  exchange: string;
  symbol: string;
  base_asset: string;
  quote_asset: string;
  exchange_symbol: string;
  sector: string;
  is_active: boolean;
}

export interface MarketCatalogItem {
  exchange: "indodax" | "tokocrypto";
  symbol: string;
  base_asset: string;
  quote_asset: string;
  exchange_symbol: string;
  sector: string;
  description: string;
  in_watchlist: boolean;
}

export interface MarketCatalogResponse {
  total_available: number;
  source: "live" | "fallback";
  items: MarketCatalogItem[];
}

export interface AssetCreateResponse {
  asset: Asset;
  candles_backfilled: number;
}

export const TIMEFRAME_OPTIONS = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type TimeframeOption = (typeof TIMEFRAME_OPTIONS)[number];

export interface LiveTicker {
  exchange: string;
  symbol: string;
  last_price: number;
  bid: number | null;
  ask: number | null;
  high_24h: number | null;
  low_24h: number | null;
  volume_24h: number | null;
  change_24h_pct: number | null;
  spread_bps: number | null;
  updated_at: string;
  source: string;
}

export interface MarketStreamTick {
  exchange: string;
  symbol: string;
  timeframe: string;
  server_time: string;
  source: string;
  ticker: {
    last_price: number;
    bid: number | null;
    ask: number | null;
    high_24h: number | null;
    low_24h: number | null;
    volume_24h: number | null;
    change_24h_pct: number | null;
    spread_bps: number | null;
    updated_at: string;
  };
  candle: {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    is_closed: boolean;
  };
}

export interface CandlePoint {
  time: number;
  open_time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  is_closed?: boolean;
  ema_20: number | null;
  ema_50: number | null;
  ma_200: number | null;
  bb_upper: number | null;
  bb_mid: number | null;
  bb_lower: number | null;
  rsi_14: number | null;
  adx_14: number | null;
  volume_zscore_20: number | null;
}

export interface CandlesResponse {
  exchange: string;
  symbol: string;
  timeframe: string;
  regime: string;
  regime_reason: string;
  updated_at?: string;
  available_timeframes?: string[];
  live_ticker?: LiveTicker | null;
  latest_indicators: Record<string, number | string | null>;
  candles: CandlePoint[];
}

export interface SignalOutcome {
  id: number;
  evaluated_at: string;
  horizon_bars: number;
  max_favorable_excursion_pct: number;
  max_adverse_excursion_pct: number;
  close_return_pct: number;
  hit_invalidation: boolean;
  hit_target: boolean;
  hypothetical_r_multiple: number;
  manual_execution_price: number | null;
  slippage_vs_signal_bps: number | null;
  notes: string;
}

export interface Signal {
  id: number;
  asset_id: number;
  exchange: string;
  symbol: string;
  timeframe: string;
  candle_time: string;
  strategy_slug: string;
  direction: string;
  status: string;
  regime: string;
  entry_price: number;
  invalidation_price: number;
  target_price: number;
  atr: number;
  volume_zscore: number;
  spread_bps: number | null;
  confidence: number;
  reasons: string[];
  risk_advice: {
    risk_per_trade_pct?: number;
    risk_amount_quote?: number;
    suggested_quantity?: number;
    suggested_notional_quote?: number;
    suggested_allocation_pct?: number;
    risk_reward_ratio?: number;
    stop_distance_pct?: number;
    is_blocked_by_warning?: boolean;
    warnings?: string[];
  };
  indicators_snapshot: Record<string, number | string | null>;
  created_at: string;
  outcome: SignalOutcome | null;
}

export interface StrategyCard {
  id: number;
  slug: string;
  name: string;
  version: string;
  hypothesis: string;
  allowed_regimes: string[];
  entry_rules: string[];
  exit_rules: string[];
  invalidation_rules: string[];
  parameters: Record<string, number | string>;
  validation_summary: {
    avg_oos_expectancy_r?: number;
    avg_oos_return_pct?: number;
    avg_oos_btc_return_pct?: number;
    oos_beats_btc_folds?: number;
    total_folds?: number;
    recommendation?: string;
    folds?: Array<{
      fold: number;
      bars: number;
      total_trades: number;
      win_rate_pct: number;
      expectancy_r: number;
      total_return_pct: number;
      btc_buy_and_hold_return_pct: number;
      max_drawdown_pct: number;
    }>;
  } | null;
  is_active: boolean;
}

export interface BacktestResponse {
  strategy_slug: string;
  exchange: string;
  symbol: string;
  timeframe: string;
  fee_pct_per_side: number;
  tax_pct_per_side: number;
  slippage_bps_per_side: number;
  metrics: {
    total_trades: number;
    win_rate_pct: number;
    expectancy_r: number;
    expectancy_pct: number;
    profit_factor: number;
    max_drawdown_pct: number;
    sharpe_ratio: number;
    sortino_ratio: number;
    total_return_pct: number;
    btc_buy_and_hold_return_pct: number;
    excess_return_vs_btc_pct: number;
    underperforms_btc_benchmark: boolean;
    recommendation: string;
  };
  equity_curve: Array<{ time: string; equity: number }>;
  trades: Array<{
    entry_time: string;
    exit_time: string;
    entry_price: number;
    exit_price: number;
    net_pnl: number;
    return_pct: number;
    r_multiple: number;
    exit_reason: string;
  }>;
  walk_forward: StrategyCard["validation_summary"];
}

export interface JournalTrade {
  id: number;
  signal_id: number | null;
  exchange: string;
  symbol: string;
  side: string;
  status: string;
  entry_time: string;
  entry_price: number;
  quantity: number;
  fee_amount: number;
  tax_amount: number;
  exit_time: string | null;
  exit_price: number | null;
  invalidation_price: number | null;
  target_price: number | null;
  is_demo: boolean;
  planned_risk_amount: number | null;
  realized_pnl: number | null;
  realized_pnl_pct: number | null;
  r_multiple: number | null;
  signal_vs_exec_slippage_bps: number | null;
  emotions_tag: string;
  notes: string;
  current_price: number | null;
  notional_value: number | null;
  unrealized_pnl: number | null;
  unrealized_pnl_pct: number | null;
  unrealized_r_multiple: number | null;
  distance_to_sl_pct: number | null;
  distance_to_tp_pct: number | null;
}

export type DemoDisplayCurrency = "IDR" | "USD" | "DUAL";

export interface DemoSettings {
  initial_capital_idr: number;
  display_currency: DemoDisplayCurrency;
  auto_close_enabled: boolean;
  trailing_stop_pct: number | null;
  usdt_idr_rate?: number;
}

export interface DemoSummary {
  snapshot_time: string;
  initial_capital_idr: number;
  total_equity_idr: number;
  cash_idr: number;
  realized_pnl_idr: number;
  unrealized_pnl_idr: number;
  open_positions_count: number;
  open_exposure_pct: number;
  daily_pnl_idr: number;
  daily_pnl_pct: number;
  peak_equity_idr: number;
  drawdown_pct: number;
  total_closed_trades: number;
  win_rate_pct: number;
  profit_factor: number;
  usdt_idr_rate?: number;
  settings?: DemoSettings;
  holdings: Record<string, number>;
  warnings: string[];
  open_trades: JournalTrade[];
  closed_trades: JournalTrade[];
}

export interface DemoAutoCloseResponse {
  auto_close_enabled: boolean;
  checked_count: number;
  auto_closed_trades: Array<{
    trade_id: number;
    symbol: string;
    reason: string;
    exit_price: number;
    realized_pnl: number;
  }>;
  trailing_updates: Array<{
    trade_id: number;
    symbol: string;
    new_sl: number;
    mark_price: number;
  }>;
  summary: DemoSummary;
}

export interface DemoTicketReviewResponse {
  grade: string;
  verdict: "LAYAK_UJI" | "REVISI_DULU" | "RISIKO_TINGGI";
  ringkasan: string;
  catatan_positif: string[];
  peringatan_risiko: string[];
  saran_perbaikan: string[];
  used_llm: boolean;
  model_name: string;
  market_verdict: string;
  market_readiness_score: number;
  market_regime: string;
  metrics: {
    entry_price: number;
    invalidation_price: number | null;
    target_price: number | null;
    break_even_price: number;
    quantity: number;
    notional_idr: number;
    notional_usd: number;
    allocation_pct: number;
    risk_pct_of_equity: number;
    risk_reward_ratio: number;
    stop_atr_multiple: number | null;
    tp_above_break_even: boolean;
    cash_sufficient: boolean;
  };
}

export interface DemoOpenResponse {
  trade: JournalTrade;
  risk_warnings: string[];
  summary: DemoSummary;
}

export interface DemoSimulateResponse {
  bars_simulated: number;
  scenario: string;
  price_updates: Array<{
    exchange: string;
    symbol: string;
    new_close: number;
    change_pct: number;
  }>;
  auto_closed_trades: Array<{
    trade_id: number;
    symbol: string;
    reason: string;
    exit_price: number;
    realized_pnl: number;
  }>;
  new_signals_count: number;
  new_anomalies_count: number;
  summary: DemoSummary;
}

export interface PortfolioSummary {
  snapshot_time: string;
  total_equity_idr: number;
  cash_idr: number;
  open_positions_count: number;
  open_exposure_pct: number;
  daily_pnl_idr: number;
  daily_pnl_pct: number;
  peak_equity_idr: number;
  drawdown_pct: number;
  holdings: Record<string, number>;
  warnings: string[];
  usdt_idr_rate?: number;
}

export interface NewsItem {
  id: number;
  source: string;
  title: string;
  url: string;
  published_at: string;
  sector: string | null;
  sentiment: string | null;
  impact_score: number | null;
  llm_summary: string | null;
}

export interface DailyBrief {
  created_at?: string;
  headline: string;
  market_regime_summary: string;
  top_movers_summary: string;
  signal_highlights: string[];
  narrative_summary: string;
  risk_reminders: string[];
  cited_sources: string[];
  used_llm: boolean;
}

export interface HealthResponse {
  status: string;
  timeframe: string;
  assets_count: number;
  llm_remaining_budget_usd: number;
  freshness: Array<{
    exchange: string;
    symbol: string;
    timeframe: string;
    is_healthy: boolean;
    is_stale: boolean;
    staleness_minutes: number | null;
    closed_bars_count: number;
    missing_bars: number;
    latest_closed_candle_time: string | null;
    reasons: string[];
  }>;
}

export interface AnomalyItem {
  id: number;
  created_at: string;
  message: string;
  exchange?: string;
  symbol?: string;
  anomaly_type?: string;
  severity?: string;
  volume_zscore?: number;
  price_change_pct?: number;
}

export interface SystemLogItem {
  id: number;
  created_at: string;
  level: string;
  module: string;
  event_type: string;
  message: string;
}

export interface RealtimeAnalysisLayer {
  layer: string;
  title: string;
  status: "PASS" | "WATCH" | "FAIL";
  score: number;
  max_score: number;
  summary: string;
  metrics: Record<string, unknown>;
}

export interface RealtimeTradePlan {
  action_label: string;
  strategy_recommended: string;
  is_closed_candle_confirmed: boolean;
  current_price: number;
  closed_candle_price: number;
  entry_price: number;
  entry_zone_low: number;
  entry_zone_high: number;
  invalidation_price: number;
  target_price_1: number;
  target_price_2: number;
  support_level: number;
  resistance_level: number;
  ma200_price?: number | null;
  distance_to_ma200_pct?: number | null;
  ma200_locked?: boolean;
  break_even_price?: number;
  round_trip_cost_pct?: number;
  trigger_price_bullish?: number;
  risk_reward_ratio: number;
  stop_distance_pct: number;
  target_1_pct: number;
  risk_per_trade_pct: number;
  suggested_quantity: number;
  suggested_notional_quote: number;
  suggested_allocation_pct: number;
  estimated_fee_tax_quote: number;
  max_loss_quote: number;
  warnings: string[];
}

export interface RealtimeLLMExplanation {
  ringkasan_eksekutif: string;
  kenapa_keputusan_ini: string;
  skenario_entry: string;
  skenario_batal_risiko: string;
  langkah_eksekusi_manual: string[];
  used_llm: boolean;
  model_name: string;
}

export interface RealtimeAnalysisResponse {
  exchange: string;
  symbol: string;
  timeframe: string;
  generated_at: string;
  verdict: "BUY_SETUP" | "WATCH_WAIT" | "AVOID";
  action_label: string;
  readiness_score: number;
  regime: string;
  regime_reason: string;
  latest_indicators: Record<string, number | string | null>;
  layers: RealtimeAnalysisLayer[];
  waiting_conditions: string[];
  trade_plan: RealtimeTradePlan;
  stages?: {
    stage_1_filter: {
      status: "READY" | "LOCKED_WAIT" | "BLOCKED";
      ma200_locked: boolean;
      distance_to_ma200_pct: number | null;
      readiness_score: number;
      min_score_required: number;
      summary: string;
    };
    stage_2_plan: {
      break_even_price: number;
      round_trip_cost_pct: number;
      trigger_price_bullish: number;
      trigger_price_invalidation: number;
      risk_per_trade_pct: number;
      atr_stop_multiplier: number;
    };
    stage_3_execution: {
      can_execute_now: boolean;
      recommended_mode: string;
      checklist: string[];
    };
  };
  llm_explanation: RealtimeLLMExplanation;
}

export interface AdvisorAskResponse {
  answer: string;
  key_numbers_used: string[];
  caution_note: string;
  used_llm: boolean;
  model_name: string;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    let detailMessage = text;
    if (text) {
      try {
        const parsed = JSON.parse(text) as { detail?: unknown };
        if (typeof parsed?.detail === "string" && parsed.detail.trim()) {
          detailMessage = parsed.detail;
        }
      } catch {
        // Keep raw text when response is not JSON
      }
    }
    throw new Error(detailMessage || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function formatNumber(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "-";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits }).format(val);
}
