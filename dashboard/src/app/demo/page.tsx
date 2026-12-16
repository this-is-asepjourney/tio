"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  Database,
  FastForward,
  Pencil,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AssetSelectorBar } from "@/components/AssetSelectorBar";
import { CandlestickChart } from "@/components/CandlestickChart";
import { DemoAiAssistantPanel } from "@/components/DemoAiAssistantPanel";
import {
  DemoOrderTicket,
  type DemoOrderSubmitPayload,
  type DemoTicketSnapshot,
  type TicketExternalPreset,
} from "@/components/DemoOrderTicket";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import { useMarketStream } from "@/hooks/useMarketStream";
import {
  apiFetch,
  type Asset,
  type CandlesResponse,
  type DemoAutoCloseResponse,
  type DemoDisplayCurrency,
  type DemoOpenResponse,
  type DemoSimulateResponse,
  type DemoSummary,
  type DemoTicketReviewResponse,
  type RealtimeAnalysisResponse,
  type Signal,
} from "@/lib/api";
import {
  formatCoin,
  formatCurrency,
  formatPercent,
  formatPrice,
  parsePair,
  roundPriceForPreset,
} from "@/lib/format";
import { interpretRegime } from "@/lib/interpretations";

function DemoTradingInner() {
  const searchParams = useSearchParams();
  const signalIdParam = searchParams.get("signalId");
  const paramExchange = searchParams.get("exchange");
  const paramSymbol = searchParams.get("symbol");
  const paramEntry = searchParams.get("entry");
  const paramSl = searchParams.get("sl");
  const paramTp = searchParams.get("tp");
  const paramQty = searchParams.get("qty");

  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [timeframe, setTimeframe] = useState("15m");
  const [isLiveEnabled, setIsLiveEnabled] = useState(true);
  const [refreshIntervalSec, setRefreshIntervalSec] = useState(5);
  const [candlesData, setCandlesData] = useState<CandlesResponse | null>(null);
  const [realtimeAnalysis, setRealtimeAnalysis] = useState<RealtimeAnalysisResponse | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [ticketReview, setTicketReview] = useState<DemoTicketReviewResponse | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [summary, setSummary] = useState<DemoSummary | null>(null);

  // Settings & Currency Display
  const [displayCurrency, setDisplayCurrency] = useState<DemoDisplayCurrency>("IDR");
  const [showBalanceSettings, setShowBalanceSettings] = useState(false);
  const [capitalInputUnit, setCapitalInputUnit] = useState<"IDR" | "USD">("IDR");
  const [customCapitalInput, setCustomCapitalInput] = useState("100000000");
  const [autoCloseEnabled, setAutoCloseEnabled] = useState(true);
  const [trailingStopSetting, setTrailingStopSetting] = useState<number | null>(null);

  // Quick 3-Way Converter state
  const [convUnit, setConvUnit] = useState<"COIN" | "IDR" | "USD">("COIN");
  const [convInput, setConvInput] = useState("0.01");

  // Ticket Preset & Chart Lines
  const [externalPreset, setExternalPreset] = useState<TicketExternalPreset | null>(null);
  const [ticketSnapshot, setTicketSnapshot] = useState<DemoTicketSnapshot>({
    entryPrice: 0,
    stopLoss: 0,
    takeProfit: 0,
    quantity: 0,
    orderType: "MARKET",
    trailingStopPct: null,
  });

  // Inline Edit SL / TP on Open Trade
  const [editingTradeId, setEditingTradeId] = useState<number | null>(null);
  const [editSlVal, setEditSlVal] = useState("");
  const [editTpVal, setEditTpVal] = useState("");

  // Controls
  const [scenario, setScenario] = useState("neutral");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<DemoSimulateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const autoCloseBusyRef = useRef(false);
  const lastAutoCloseCheckRef = useRef(0);

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [assetList, sigList, demoSum] = await Promise.all([
        apiFetch<Asset[]>("/api/assets"),
        apiFetch<Signal[]>("/api/signals?limit=10"),
        apiFetch<DemoSummary>("/api/demo/summary"),
      ]);
      setAssets(assetList);
      setSignals(sigList);
      setSummary(demoSum);
      if (demoSum.settings) {
        setDisplayCurrency(demoSum.settings.display_currency);
        setAutoCloseEnabled(demoSum.settings.auto_close_enabled);
        setTrailingStopSetting(demoSum.settings.trailing_stop_pct);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal terhubung ke backend Agent Tio.");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeAsset = assets[selectedIdx];
  const usdtIdrRate = summary?.usdt_idr_rate || 16200;

  const loadChart = useCallback(
    async (asset: Asset | undefined) => {
      if (!asset) return;
      try {
        const res = await apiFetch<CandlesResponse>(
          `/api/candles?exchange=${encodeURIComponent(asset.exchange)}&symbol=${encodeURIComponent(
            asset.symbol
          )}&timeframe=${encodeURIComponent(timeframe)}&limit=180&live=${isLiveEnabled}`
        );
        setCandlesData(res);
      } catch {
        setCandlesData(null);
      }
    },
    [timeframe, isLiveEnabled]
  );

  const loadAnalysis = useCallback(
    async (asset: Asset | undefined, includeLlm = false, forceLlm = false) => {
      if (!asset) return;
      try {
        if (forceLlm || includeLlm) setLoadingAnalysis(true);
        const res = await apiFetch<RealtimeAnalysisResponse>(
          `/api/analysis/realtime?exchange=${encodeURIComponent(
            asset.exchange
          )}&symbol=${encodeURIComponent(asset.symbol)}&timeframe=${encodeURIComponent(
            timeframe
          )}&live=false&include_llm=${includeLlm}&force_llm=${forceLlm}`
        );
        setRealtimeAnalysis(res);
      } catch {
        setRealtimeAnalysis(null);
      } finally {
        setLoadingAnalysis(false);
      }
    },
    [timeframe]
  );

  useEffect(() => {
    void loadChart(activeAsset);
    void loadAnalysis(activeAsset, true, false);
    setTicketReview(null);
  }, [activeAsset, loadChart, loadAnalysis]);

  const { liveTick, streamStatus } = useMarketStream({
    exchange: activeAsset?.exchange,
    symbol: activeAsset?.symbol,
    timeframe,
    intervalSec: refreshIntervalSec,
    enabled: isLiveEnabled && Boolean(activeAsset),
    onPeriodicRefresh: () => {
      void loadChart(activeAsset);
      void loadAll();
    },
  });

  // Format IDR value according to selected DisplayCurrency
  const formatDemoMoney = useCallback(
    (idrVal: number | null | undefined, signed = false) => {
      if (idrVal === null || idrVal === undefined || Number.isNaN(idrVal)) return "-";
      const usdVal = idrVal / usdtIdrRate;
      const idrStr = formatCurrency(idrVal, "IDR", { compact: true, signed, trimZeros: true });
      const usdStr = formatCurrency(usdVal, "USD", { compact: true, signed, trimZeros: true });
      if (displayCurrency === "USD") return usdStr;
      if (displayCurrency === "DUAL") return `${idrStr} (${usdStr})`;
      return idrStr;
    },
    [displayCurrency, usdtIdrRate]
  );

  const formatExactMoneyTitle = useCallback(
    (idrVal: number | null | undefined, signed = false) => {
      if (idrVal === null || idrVal === undefined || Number.isNaN(idrVal)) return "";
      const usdVal = idrVal / usdtIdrRate;
      return `${formatCurrency(idrVal, "IDR", { signed })} • ${formatCurrency(usdVal, "USD", {
        signed,
      })}`;
    },
    [usdtIdrRate]
  );

  // Sync URL query parameters from Overview or Signal Links
  useEffect(() => {
    if (!paramEntry || assets.length === 0) return;
    if (paramExchange && paramSymbol) {
      const idx = assets.findIndex(
        (a) => a.exchange === paramExchange && a.symbol === paramSymbol
      );
      if (idx >= 0) setSelectedIdx(idx);
    }
    setExternalPreset({
      key: `param-${paramEntry}-${paramSl || ""}-${paramTp || ""}-${paramQty || ""}`,
      orderType: "LIMIT",
      entryPrice: paramEntry,
      stopLoss: paramSl || undefined,
      takeProfit: paramTp || undefined,
      quantity: paramQty || undefined,
      notes: "Latihan dari Rekomendasi Realtime Overview",
    });
  }, [paramExchange, paramSymbol, paramEntry, paramSl, paramTp, paramQty, assets]);

  useEffect(() => {
    if (!signalIdParam || signals.length === 0 || assets.length === 0) return;
    const targetSig = signals.find((s) => s.id === Number(signalIdParam));
    if (!targetSig) return;
    const idx = assets.findIndex(
      (a) => a.exchange === targetSig.exchange && a.symbol === targetSig.symbol
    );
    if (idx >= 0) setSelectedIdx(idx);
    const { quote } = parsePair(targetSig.symbol);
    const eqIdr = summary?.total_equity_idr ?? 100_000_000;
    const isSigIdr = quote === "IDR";
    const eqQuote = isSigIdr ? eqIdr : eqIdr / usdtIdrRate;
    const dist = Math.abs(targetSig.entry_price - targetSig.invalidation_price);
    const qtyStr = dist > 0 ? ((eqQuote * 0.0075) / dist).toFixed(6) : "0.01";
    setExternalPreset({
      key: `signal-${targetSig.id}`,
      orderType: "LIMIT",
      entryPrice: String(roundPriceForPreset(targetSig.entry_price, quote)),
      stopLoss: String(roundPriceForPreset(targetSig.invalidation_price, quote)),
      takeProfit: String(roundPriceForPreset(targetSig.target_price, quote)),
      quantity: qtyStr,
      signalId: targetSig.id,
      notes: `Praktik sinyal #${targetSig.id} (${targetSig.strategy_slug})`,
    });
  }, [signalIdParam, signals, assets, summary?.total_equity_idr, usdtIdrRate]);

  // Live Auto-Close Engine: triggers automatically when SSE liveTick crosses SL/TP or Trailing Stop ratchets
  const runAutoCloseCheck = useCallback(
    async (livePrices: Record<string, number> = {}, useLiveTickers = false) => {
      if (autoCloseBusyRef.current) return;
      try {
        autoCloseBusyRef.current = true;
        lastAutoCloseCheckRef.current = Date.now();
        const res = await apiFetch<DemoAutoCloseResponse>("/api/demo/check-auto-close", {
          method: "POST",
          body: JSON.stringify({
            live_prices: livePrices,
            use_live_tickers: useLiveTickers,
          }),
        });
        setSummary(res.summary);
        if (res.auto_closed_trades.length > 0) {
          const desc = res.auto_closed_trades
            .map(
              (t) =>
                `#${t.trade_id} ${t.symbol} (${t.reason} @ ${formatPrice(t.exit_price, t.symbol, {
                  compact: true,
                })}, Net ${formatPrice(t.realized_pnl, t.symbol, { compact: true, signed: true })})`
            )
            .join(" | ");
          setFeedback(`Auto-Close Live Terpicu: ${desc}`);
        } else if (res.trailing_updates.length > 0) {
          const tDesc = res.trailing_updates
            .map(
              (u) =>
                `#${u.trade_id} SL naik ke ${formatPrice(u.new_sl, u.symbol, { compact: true })}`
            )
            .join(", ");
          setFeedback(`Trailing Stop otomatis diperbarui: ${tDesc}`);
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        autoCloseBusyRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    if (!autoCloseEnabled || !liveTick || !summary || summary.open_trades.length === 0) return;
    const key = `${liveTick.exchange}:${liveTick.symbol}`;
    const tickPx = liveTick.ticker.last_price;
    if (!tickPx || tickPx <= 0) return;

    const matchingOpen = summary.open_trades.filter(
      (t) => t.exchange === liveTick.exchange && t.symbol === liveTick.symbol
    );
    if (matchingOpen.length === 0) return;

    const hitSlOrTp = matchingOpen.some(
      (t) =>
        (t.invalidation_price !== null && tickPx <= t.invalidation_price) ||
        (t.target_price !== null && tickPx >= t.target_price)
    );
    const needsTrailingCheck =
      trailingStopSetting !== null &&
      trailingStopSetting > 0 &&
      Date.now() - lastAutoCloseCheckRef.current > 15_000 &&
      matchingOpen.some((t) => tickPx > t.entry_price);

    if (hitSlOrTp || needsTrailingCheck) {
      void runAutoCloseCheck({ [key]: tickPx }, false);
    }
  }, [autoCloseEnabled, liveTick, summary, trailingStopSetting, runAutoCloseCheck]);

  // Settings Handlers
  const handleSaveSettings = async (resetTrades = false) => {
    const val = Number(customCapitalInput);
    if (!val || val <= 0) {
      setError("Masukkan nominal saldo virtual yang valid.");
      return;
    }
    try {
      setBusy(true);
      setError(null);
      const payload =
        capitalInputUnit === "USD"
          ? {
              initial_capital_usd: val,
              display_currency: displayCurrency,
              auto_close_enabled: autoCloseEnabled,
              trailing_stop_pct: trailingStopSetting ?? 0,
              reset_trades: resetTrades,
            }
          : {
              initial_capital_idr: val,
              display_currency: displayCurrency,
              auto_close_enabled: autoCloseEnabled,
              trailing_stop_pct: trailingStopSetting ?? 0,
              reset_trades: resetTrades,
            };
      const updated = await apiFetch<DemoSummary>("/api/demo/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setSummary(updated);
      setShowBalanceSettings(false);
      setFeedback(
        resetTrades
          ? `Akun Demo di-reset dengan saldo awal ${formatDemoMoney(updated.initial_capital_idr)}!`
          : `Saldo awal Demo diperbarui menjadi ${formatDemoMoney(updated.initial_capital_idr)}.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan pengaturan saldo demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleCurrencyChange = async (next: DemoDisplayCurrency) => {
    setDisplayCurrency(next);
    try {
      const updated = await apiFetch<DemoSummary>("/api/demo/settings", {
        method: "PUT",
        body: JSON.stringify({ display_currency: next }),
      });
      setSummary(updated);
    } catch {
      // Keep optimistic UI currency
    }
  };

  const handleToggleAutoClose = async () => {
    const nextVal = !autoCloseEnabled;
    setAutoCloseEnabled(nextVal);
    try {
      const updated = await apiFetch<DemoSummary>("/api/demo/settings", {
        method: "PUT",
        body: JSON.stringify({ auto_close_enabled: nextVal }),
      });
      setSummary(updated);
      setFeedback(`Auto-Close SL/TP Live sekarang ${nextVal ? "AKTIF" : "NONAKTIF"}.`);
    } catch {
      // Revert if failed
      setAutoCloseEnabled(!nextVal);
    }
  };

  const handleSeedDemo = async () => {
    try {
      setBusy(true);
      setError(null);
      await apiFetch("/api/demo/seed", { method: "POST", body: JSON.stringify({}) });
      setFeedback("Data demo (350 candle, sinyal, posisi latihan, & brief) berhasil dimuat!");
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateBar = async () => {
    try {
      setBusy(true);
      setError(null);
      const res = await apiFetch<DemoSimulateResponse>("/api/demo/simulate", {
        method: "POST",
        body: JSON.stringify({ bars: 1, scenario }),
      });
      setSimResult(res);
      setSummary(res.summary);
      setFeedback(
        `Simulasi +1 candle (${scenario}) selesai: ${res.auto_closed_trades.length} posisi kena SL/TP, ${res.new_signals_count} sinyal baru.`
      );
      await Promise.all([loadAll(), loadChart(activeAsset), loadAnalysis(activeAsset, false, false)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mensimulasikan candle.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      setBusy(true);
      setError(null);
      const res = await apiFetch<DemoSummary>("/api/demo/reset", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setSummary(res);
      setSimResult(null);
      setFeedback(
        `Akun Demo berhasil di-reset ke modal awal ${formatDemoMoney(res.initial_capital_idr)}.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mereset demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitOrder = async (payload: DemoOrderSubmitPayload) => {
    if (!activeAsset) return;
    try {
      setBusy(true);
      setError(null);
      const res = await apiFetch<DemoOpenResponse>("/api/demo/open", {
        method: "POST",
        body: JSON.stringify({
          exchange: activeAsset.exchange,
          symbol: activeAsset.symbol,
          side: "BUY",
          order_type: payload.order_type,
          entry_price: payload.entry_price,
          quantity: payload.quantity,
          risk_pct: payload.risk_pct,
          invalidation_price: payload.invalidation_price,
          target_price: payload.target_price,
          trailing_stop_pct: payload.trailing_stop_pct,
          signal_id: payload.signal_id,
          notes: payload.notes,
        }),
      });
      setSummary(res.summary);
      setTicketReview(null);
      setFeedback(
        `Posisi Demo [${payload.order_type}] BUY ${res.trade.symbol} (${formatCoin(
          res.trade.quantity,
          res.trade.symbol
        )}) dibuka di ${formatPrice(res.trade.entry_price, res.trade.symbol, { compact: true })}!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuka posisi demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleReviewTicket = async (snapshot: DemoTicketSnapshot) => {
    if (!activeAsset) return;
    try {
      setLoadingReview(true);
      setError(null);
      const res = await apiFetch<DemoTicketReviewResponse>("/api/demo/review-ticket", {
        method: "POST",
        body: JSON.stringify({
          exchange: activeAsset.exchange,
          symbol: activeAsset.symbol,
          timeframe,
          order_type: snapshot.orderType,
          entry_price: snapshot.entryPrice,
          invalidation_price: snapshot.stopLoss > 0 ? snapshot.stopLoss : undefined,
          target_price: snapshot.takeProfit > 0 ? snapshot.takeProfit : undefined,
          quantity: snapshot.quantity,
          trailing_stop_pct: snapshot.trailingStopPct ?? undefined,
          include_llm: true,
        }),
      });
      setTicketReview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengaudit order ticket dengan AI.");
    } finally {
      setLoadingReview(false);
    }
  };

  const handleApplyAiPlanToTicket = () => {
    if (!realtimeAnalysis || !activeAsset) return;
    const plan = realtimeAnalysis.trade_plan;
    const q = parsePair(activeAsset.symbol).quote;
    const isIdr = q === "IDR";
    const eqIdr = summary?.total_equity_idr ?? 100_000_000;
    const px = roundPriceForPreset(plan.entry_price, q);
    const sl = roundPriceForPreset(plan.invalidation_price, q);
    const tp = roundPriceForPreset(plan.target_price_1, q);
    const eqQuote = isIdr ? eqIdr : eqIdr / usdtIdrRate;
    const stopDist = Math.abs(px - sl);
    const calcQty = stopDist > 0 ? Number(((eqQuote * 0.0075) / stopDist).toFixed(6)) : plan.suggested_quantity;
    setExternalPreset({
      key: `ai-${activeAsset.symbol}-${Date.now()}`,
      orderType: plan.is_closed_candle_confirmed ? "LIMIT" : "MARKET",
      entryPrice: String(px),
      stopLoss: String(sl),
      takeProfit: String(tp),
      quantity: String(calcQty),
      notes: `Mengikuti Co-Pilot AI (${realtimeAnalysis.verdict}, Skor ${realtimeAnalysis.readiness_score}/100)`,
    });
  };

  const handleSaveInlineSlTp = async (tradeId: number) => {
    try {
      setBusy(true);
      setError(null);
      const res = await apiFetch<{ trade: DemoOpenResponse["trade"]; summary: DemoSummary }>(
        `/api/demo/trades/${tradeId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            invalidation_price: Number(editSlVal) || undefined,
            target_price: Number(editTpVal) || undefined,
          }),
        }
      );
      setSummary(res.summary);
      setEditingTradeId(null);
      setFeedback(`Level Auto-Close SL/TP untuk posisi #${tradeId} berhasil diperbarui!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui SL/TP.");
    } finally {
      setBusy(false);
    }
  };

  const handleCloseAtMarket = async (tradeId: number) => {
    try {
      setBusy(true);
      setError(null);
      const res = await apiFetch<{ trade: DemoOpenResponse["trade"]; summary: DemoSummary }>(
        `/api/demo/trades/${tradeId}/close`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setSummary(res.summary);
      setFeedback(
        `Posisi #${tradeId} ditutup di harga pasar ${formatPrice(
          res.trade.exit_price,
          res.trade.symbol,
          { compact: true }
        )} (Net PnL: ${formatPrice(res.trade.realized_pnl, res.trade.symbol, {
          compact: true,
          signed: true,
        })}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menutup posisi.");
    } finally {
      setBusy(false);
    }
  };

  // Live price & ATR for active pair
  const livePrice =
    liveTick?.ticker.last_price ??
    candlesData?.live_ticker?.last_price ??
    (candlesData && candlesData.candles.length > 0
      ? candlesData.candles[candlesData.candles.length - 1].close
      : null);

  const atrVal =
    candlesData?.latest_indicators?.atr_14 !== undefined &&
    candlesData?.latest_indicators?.atr_14 !== null
      ? Number(candlesData.latest_indicators.atr_14)
      : null;

  // Quick 3-Way Converter derived values
  const converterValues = useMemo(() => {
    const raw = Number(convInput) || 0;
    const px = livePrice || 0;
    const quote = activeAsset?.quote_asset.toUpperCase() || "IDR";
    const isIdr = quote === "IDR";
    if (raw <= 0 || px <= 0) {
      return { coin: 0, idr: 0, usd: 0 };
    }
    if (convUnit === "COIN") {
      const valQuote = raw * px;
      const idr = isIdr ? valQuote : valQuote * usdtIdrRate;
      const usd = isIdr ? valQuote / usdtIdrRate : valQuote;
      return { coin: raw, idr, usd };
    }
    if (convUnit === "IDR") {
      const usd = raw / usdtIdrRate;
      const valQuote = isIdr ? raw : usd;
      return { coin: valQuote / px, idr: raw, usd };
    }
    // USD
    const idr = raw * usdtIdrRate;
    const valQuote = isIdr ? idr : raw;
    return { coin: valQuote / px, idr, usd: raw };
  }, [activeAsset?.quote_asset, convInput, convUnit, livePrice, usdtIdrRate]);

  // Memoized horizontal lines for CandlestickChart (zero-reset!)
  const tradePlanLines = useMemo(
    () =>
      ticketSnapshot.entryPrice > 0
        ? {
            entry: ticketSnapshot.entryPrice,
            stopLoss: ticketSnapshot.stopLoss > 0 ? ticketSnapshot.stopLoss : undefined,
            target1: ticketSnapshot.takeProfit > 0 ? ticketSnapshot.takeProfit : undefined,
          }
        : null,
    [ticketSnapshot.entryPrice, ticketSnapshot.stopLoss, ticketSnapshot.takeProfit]
  );

  const regimeInfo = candlesData ? interpretRegime(candlesData.regime) : null;
  const activeBase =
    activeAsset?.base_asset.toUpperCase() || parsePair(activeAsset?.symbol).base || "BTC";

  return (
    <div className="space-y-6">
      {/* Header + Toolbar */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                SIMULATOR PRO • SALDO VIRTUAL BEBAS ATUR
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] text-slate-300 tabular-nums">
                Kurs Live: 1 USDT = {formatCurrency(usdtIdrRate, "IDR")}
              </span>
            </div>
            <h1 className="mt-1.5 text-xl font-semibold text-white">
              Demo Trading Pro, Konverter & Auto-Close AI
            </h1>
            <p className="text-xs text-slate-300">
              Atur modal virtual Anda sendiri (IDR / USD), uji Market/Limit Order dengan konversi
              otomatis, minta audit Gemini AI, dan aktifkan Auto-Close SL/TP/Trailing Stop realtime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Display Currency Toggle */}
            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
              {(
                [
                  { id: "IDR", label: "Rp IDR" },
                  { id: "USD", label: "$ USD" },
                  { id: "DUAL", label: "Dual Rp/$" },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void handleCurrencyChange(c.id)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    displayCurrency === c.id
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowBalanceSettings((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Atur Saldo & Auto-Close
            </button>

            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              Muat Data Demo
            </button>

            <button
              type="button"
              onClick={handleResetDemo}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Trade
            </button>
          </div>
        </div>

        {/* Expandable Custom Balance & Auto-Close Settings Drawer */}
        {showBalanceSettings && (
          <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-white">
                Pengaturan Modal Virtual & Auto-Close Mesin
              </div>
              <button
                type="button"
                onClick={() => void handleToggleAutoClose()}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                  autoCloseEnabled
                    ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                    : "border-slate-700 bg-slate-900 text-slate-400"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Auto-Close SL/TP Live: {autoCloseEnabled ? "AKTIF" : "MATI"}
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-12 items-end">
              <div className="md:col-span-5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Nominal Modal Awal Simulasi</span>
                  <div className="flex gap-1">
                    {(["IDR", "USD"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => {
                          setCapitalInputUnit(u);
                          setCustomCapitalInput(u === "USD" ? "1000" : "10000000");
                        }}
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                          capitalInputUnit === u
                            ? "bg-sky-600 text-white"
                            : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
                <FormattedNumberInput
                  mode={capitalInputUnit === "USD" ? "USDT" : "IDR"}
                  unit={capitalInputUnit}
                  value={customCapitalInput}
                  onChange={setCustomCapitalInput}
                  ariaLabel="Nominal Modal Awal"
                />
                <div className="flex flex-wrap gap-1 text-[10px]">
                  {(capitalInputUnit === "IDR"
                    ? [
                        { label: "Rp 1 jt", val: "1000000" },
                        { label: "Rp 5 jt", val: "5000000" },
                        { label: "Rp 10 jt", val: "10000000" },
                        { label: "Rp 50 jt", val: "50000000" },
                        { label: "Rp 100 jt", val: "100000000" },
                      ]
                    : [
                        { label: "$100", val: "100" },
                        { label: "$500", val: "500" },
                        { label: "$1,000", val: "1000" },
                        { label: "$5,000", val: "5000" },
                        { label: "$10,000", val: "10000" },
                      ]
                  ).map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setCustomCapitalInput(p.val)}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-emerald-500"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-3 space-y-1.5">
                <div className="text-[11px] text-slate-400">Default Trailing Stop</div>
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { label: "Off", val: null },
                    { label: "1.5%", val: 1.5 },
                    { label: "2.5%", val: 2.5 },
                    { label: "4%", val: 4.0 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setTrailingStopSetting(opt.val)}
                      className={`rounded border py-2 text-[11px] font-medium ${
                        trailingStopSetting === opt.val
                          ? "border-purple-500 bg-purple-500/20 text-purple-200"
                          : "border-slate-700 bg-slate-900 text-slate-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveSettings(false)}
                  className="flex-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Terapkan Saldo
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveSettings(true)}
                  className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  Reset + Pakai Saldo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Simulation Bar & Auto-Close Quick Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/20 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="neutral">Skenario: Normal</option>
              <option value="bullish">Skenario: Bullish (+)</option>
              <option value="bearish">Skenario: Bearish (-)</option>
              <option value="volatile">Skenario: Volatil</option>
            </select>
            <button
              type="button"
              onClick={handleSimulateBar}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5" />
              Simulasi +1 Candle (15m)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                autoCloseEnabled
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              Auto-Close: {autoCloseEnabled ? "ON" : "OFF"}
              {trailingStopSetting ? ` • Trail ${trailingStopSetting}%` : ""}
            </span>
            <button
              type="button"
              onClick={() => void runAutoCloseCheck({}, true)}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              Cek Auto-Close Live
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200 space-y-1">
          <div className="font-medium">{feedback}</div>
          {simResult && simResult.auto_closed_trades.length > 0 && (
            <div className="text-[11px] text-amber-200">
              Auto-Close tersentuh:{" "}
              {simResult.auto_closed_trades
                .map(
                  (t) =>
                    `#${t.trade_id} ${t.symbol} (${t.reason} @ ${formatPrice(
                      t.exit_price,
                      t.symbol,
                      { compact: true }
                    )}, Net ${formatPrice(t.realized_pnl, t.symbol, {
                      compact: true,
                      signed: true,
                    })})`
                )
                .join(" | ")}
            </div>
          )}
        </div>
      )}

      {/* 5 KPI Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">
              Ekuitas Virtual <InfoTooltip termKey="unrealized_pnl" />
            </div>
            <div
              className="mt-1 text-base font-bold text-white tabular-nums"
              title={formatExactMoneyTitle(summary.total_equity_idr)}
            >
              {formatDemoMoney(summary.total_equity_idr)}
            </div>
            <div
              className="text-[11px] text-slate-400 tabular-nums"
              title={formatExactMoneyTitle(summary.initial_capital_idr)}
            >
              Modal awal: {formatDemoMoney(summary.initial_capital_idr)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">Kas Tersedia</div>
            <div
              className="mt-1 text-base font-bold text-slate-100 tabular-nums"
              title={formatExactMoneyTitle(summary.cash_idr)}
            >
              {formatDemoMoney(summary.cash_idr)}
            </div>
            <div className="text-[11px] text-slate-400">
              Eksposur: {summary.open_exposure_pct.toFixed(1)}% ({summary.open_positions_count}/5)
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">
              Unrealized PnL <InfoTooltip termKey="unrealized_pnl" />
            </div>
            <div
              title={formatExactMoneyTitle(summary.unrealized_pnl_idr, true)}
              className={`mt-1 text-base font-bold tabular-nums ${
                summary.unrealized_pnl_idr >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {formatDemoMoney(summary.unrealized_pnl_idr, true)}
            </div>
            <div
              className="text-[11px] text-slate-400 tabular-nums"
              title={formatExactMoneyTitle(summary.realized_pnl_idr, true)}
            >
              Realized: {formatDemoMoney(summary.realized_pnl_idr, true)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">
              Win Rate & Profit Factor <InfoTooltip termKey="profit_factor" />
            </div>
            <div className="mt-1 text-base font-bold text-white">
              {summary.win_rate_pct.toFixed(0)}% • PF {summary.profit_factor.toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-400">
              Total closed: {summary.total_closed_trades} trade
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">
              Drawdown (Maks 10%) <InfoTooltip termKey="drawdown" align="right" />
            </div>
            <div
              className={`mt-1 text-base font-bold ${
                summary.drawdown_pct >= 10 ? "text-rose-400" : "text-slate-100"
              }`}
            >
              {summary.drawdown_pct.toFixed(2)}%
            </div>
            <div className="text-[11px] text-slate-400">
              PnL Harian: {summary.daily_pnl_pct.toFixed(2)}%
            </div>
          </div>
        </div>
      )}

      {summary && summary.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
          {summary.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Main 2-column Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Asset Selector + Chart + Quick Converter + AI Assistant + Open Positions */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <AssetSelectorBar
            assets={assets}
            selectedAsset={activeAsset}
            onSelectAsset={(asset) => {
              const idx = assets.findIndex(
                (x) => x.exchange === asset.exchange && x.symbol === asset.symbol
              );
              if (idx >= 0) setSelectedIdx(idx);
            }}
            onAssetsUpdated={async (preferred) => {
              const fresh = await apiFetch<Asset[]>("/api/assets");
              setAssets(fresh);
              if (preferred) {
                const idx = fresh.findIndex(
                  (x) => x.exchange === preferred.exchange && x.symbol === preferred.symbol
                );
                if (idx >= 0) setSelectedIdx(idx);
              } else if (selectedIdx >= fresh.length) {
                setSelectedIdx(0);
              }
            }}
            rightSlot={
              regimeInfo &&
              candlesData && (
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1 text-xs">
                  <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
                  <span className="text-slate-400">Regime:</span>
                  <span className="font-semibold text-white">{regimeInfo.label}</span>
                  <InfoTooltip termKey="regime" align="right" />
                </div>
              )
            }
          />

          {candlesData && activeAsset ? (
            <CandlestickChart
              candles={candlesData.candles}
              signals={signals}
              symbol={activeAsset.symbol}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              liveTick={liveTick}
              liveTicker={candlesData.live_ticker}
              isLiveEnabled={isLiveEnabled}
              onToggleLive={() => setIsLiveEnabled((v) => !v)}
              refreshIntervalSec={refreshIntervalSec}
              onRefreshIntervalChange={setRefreshIntervalSec}
              streamStatus={streamStatus}
              tradePlanLines={tradePlanLines}
            />
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-10 text-center space-y-3">
              <div className="text-sm text-slate-300">
                Belum ada candle di database. Klik <strong>Muat Data Demo</strong> untuk mengisi
                350 candle & skenario latihan instan!
              </div>
              <button
                type="button"
                onClick={handleSeedDemo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Sparkles className="h-4 w-4" />
                Muat Data Demo Sekarang
              </button>
            </div>
          )}

          {/* Quick 3-Way Crypto <-> IDR <-> USD Converter */}
          {activeAsset && livePrice && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-sky-400" />
                  Konverter Cepat: {activeBase} ↔ IDR ↔ USD
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (converterValues.coin > 0 && livePrice) {
                      const q = parsePair(activeAsset.symbol).quote;
                      const px = roundPriceForPreset(livePrice, q);
                      setExternalPreset({
                        key: `conv-${Date.now()}`,
                        entryPrice: String(px),
                        quantity: String(Number(converterValues.coin.toFixed(6))),
                      });
                    }
                  }}
                  className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  Pakai ke Order Ticket
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-12 items-center">
                <div className="sm:col-span-5 flex gap-1.5">
                  <select
                    value={convUnit}
                    onChange={(e) => setConvUnit(e.target.value as "COIN" | "IDR" | "USD")}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="COIN">{activeBase}</option>
                    <option value="IDR">IDR (Rp)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                  <FormattedNumberInput
                    className="flex-1"
                    mode={convUnit === "IDR" ? "IDR" : convUnit === "USD" ? "USDT" : "COIN"}
                    value={convInput}
                    onChange={setConvInput}
                    ariaLabel="Nominal Konverter"
                  />
                </div>
                <div className="sm:col-span-7 grid grid-cols-3 gap-2 rounded-lg bg-slate-950/80 px-3 py-2 text-[11px] tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">{activeBase}</div>
                    <div className="font-semibold text-white truncate">
                      {formatCoin(converterValues.coin, activeBase)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Rupiah (IDR)</div>
                    <div className="font-semibold text-emerald-300 truncate">
                      {formatCurrency(converterValues.idr, "IDR", { compact: true, trimZeros: true })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Dolar (USD)</div>
                    <div className="font-semibold text-sky-300 truncate">
                      {formatCurrency(converterValues.usd, "USD", { compact: true, trimZeros: true })}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* AI Analysis & Order Ticket Audit Panel */}
          <DemoAiAssistantPanel
            analysis={realtimeAnalysis}
            ticketReview={ticketReview}
            loadingAnalysis={loadingAnalysis}
            loadingReview={loadingReview}
            usdtIdrRate={usdtIdrRate}
            displayCurrency={displayCurrency}
            onRefreshAi={() => void loadAnalysis(activeAsset, true, true)}
            onApplyToTicket={handleApplyAiPlanToTicket}
          />

          {/* Open Demo Positions */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Posisi Terbuka Demo ({summary?.open_trades.length ?? 0})
              </h2>
              <span className="text-[11px] text-slate-400">
                Auto-Close memantau harga live SSE, Simulasi Candle, & Worker
              </span>
            </div>

            {!summary || summary.open_trades.length === 0 ? (
              <div className="rounded-lg bg-slate-950/60 p-4 text-xs text-slate-400">
                Belum ada posisi terbuka. Gunakan Order Ticket Pro di kanan untuk simulasi Open
                Position.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Pair</th>
                      <th className="py-2 pr-3">Entry → Kini</th>
                      <th className="py-2 pr-3">SL / Target & Progress</th>
                      <th className="py-2 pr-3">Unrealized PnL</th>
                      <th className="py-2 pr-3">R</th>
                      <th className="py-2">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {summary.open_trades.map((tr) => {
                      const isIdr = tr.symbol.toUpperCase().endsWith("/IDR");
                      const pnlIdr =
                        tr.unrealized_pnl !== null
                          ? isIdr
                            ? tr.unrealized_pnl
                            : tr.unrealized_pnl * usdtIdrRate
                          : null;
                      const sl = tr.invalidation_price;
                      const tp = tr.target_price;
                      const mark = tr.current_price ?? tr.entry_price;
                      const pctAlong =
                        sl && tp && tp > sl
                          ? Math.min(100, Math.max(0, ((mark - sl) / (tp - sl)) * 100))
                          : 50;

                      return (
                        <tr key={tr.id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-white">{tr.symbol}</div>
                            <div className="text-[10px] text-slate-400 tabular-nums">
                              {tr.exchange.toUpperCase()} • {formatCoin(tr.quantity, tr.symbol)}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">
                            <div title={formatPrice(tr.entry_price, tr.symbol)}>
                              {formatPrice(tr.entry_price, tr.symbol, { compact: true })}
                            </div>
                            <div
                              className="text-[11px] text-sky-300"
                              title={formatPrice(tr.current_price, tr.symbol)}
                            >
                              → {formatPrice(tr.current_price, tr.symbol, { compact: true })}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-[11px] tabular-nums min-w-[170px]">
                            {editingTradeId === tr.id ? (
                              <div className="space-y-1">
                                <input
                                  type="number"
                                  step="any"
                                  value={editSlVal}
                                  onChange={(e) => setEditSlVal(e.target.value)}
                                  placeholder="SL baru"
                                  className="w-28 rounded border border-rose-500/40 bg-slate-950 px-1.5 py-0.5 text-[11px] text-white"
                                />
                                <input
                                  type="number"
                                  step="any"
                                  value={editTpVal}
                                  onChange={(e) => setEditTpVal(e.target.value)}
                                  placeholder="TP baru"
                                  className="w-28 rounded border border-emerald-500/40 bg-slate-950 px-1.5 py-0.5 text-[11px] text-white"
                                />
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveInlineSlTp(tr.id)}
                                    className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] text-white"
                                  >
                                    Simpan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTradeId(null)}
                                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300"
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="text-rose-300">
                                  SL: {formatPrice(sl, tr.symbol, { compact: true })} (
                                  {tr.distance_to_sl_pct !== null && tr.distance_to_sl_pct !== undefined
                                    ? `-${Math.abs(tr.distance_to_sl_pct).toFixed(2)}%`
                                    : "-"}
                                  )
                                </div>
                                <div className="text-emerald-300">
                                  TP: {formatPrice(tp, tr.symbol, { compact: true })} (
                                  {tr.distance_to_tp_pct !== null && tr.distance_to_tp_pct !== undefined
                                    ? `+${Math.abs(tr.distance_to_tp_pct).toFixed(2)}%`
                                    : "-"}
                                  )
                                </div>
                                <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      pctAlong >= 50 ? "bg-emerald-500" : "bg-rose-400"
                                    }`}
                                    style={{ width: `${pctAlong}%` }}
                                  />
                                </div>
                              </>
                            )}
                          </td>
                          <td
                            className={`py-2.5 pr-3 font-semibold tabular-nums ${
                              (tr.unrealized_pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            <div title={formatExactMoneyTitle(pnlIdr, true)}>
                              {formatDemoMoney(pnlIdr, true)}
                            </div>
                            <div className="text-[10px]">
                              ({formatPercent(tr.unrealized_pnl_pct ?? 0, { signed: true })})
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            {tr.unrealized_r_multiple !== null
                              ? `${tr.unrealized_r_multiple.toFixed(2)}R`
                              : "-"}
                          </td>
                          <td className="py-2.5 space-y-1">
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTradeId(tr.id);
                                  setEditSlVal(tr.invalidation_price ? String(tr.invalidation_price) : "");
                                  setEditTpVal(tr.target_price ? String(tr.target_price) : "");
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-300 hover:border-sky-500"
                                title="Edit SL/TP"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit SL/TP
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCloseAtMarket(tr.id)}
                                disabled={busy}
                                className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                              >
                                Tutup
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Order Ticket Pro */}
        <div className="lg:col-span-5 xl:col-span-4">
          <DemoOrderTicket
            activeAsset={activeAsset}
            livePrice={livePrice}
            usdtIdrRate={usdtIdrRate}
            cashIdr={summary?.cash_idr ?? 100_000_000}
            totalEquityIdr={summary?.total_equity_idr ?? 100_000_000}
            atr={atrVal}
            signals={signals}
            assets={assets}
            busy={busy}
            reviewBusy={loadingReview}
            displayCurrency={displayCurrency}
            defaultTrailingStopPct={trailingStopSetting}
            externalPreset={externalPreset}
            hasAiPlan={Boolean(realtimeAnalysis)}
            onSelectSignalAsset={(exch, sym) => {
              const idx = assets.findIndex((a) => a.exchange === exch && a.symbol === sym);
              if (idx >= 0) setSelectedIdx(idx);
            }}
            onTicketChange={setTicketSnapshot}
            onApplyAiPlan={handleApplyAiPlanToTicket}
            onReviewTicket={(snap) => void handleReviewTicket(snap)}
            onSubmitOrder={(payload) => void handleSubmitOrder(payload)}
          />
        </div>
      </div>

      {/* Closed Demo History */}
      {summary && summary.closed_trades.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Riwayat Transaksi Demo Selesai ({summary.closed_trades.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Pair</th>
                  <th className="py-2 pr-3">Entry → Exit</th>
                  <th className="py-2 pr-3">Qty</th>
                  <th className="py-2 pr-3">Net PnL (Setelah Fee & Pajak)</th>
                  <th className="py-2 pr-3">R-Multiple</th>
                  <th className="py-2">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {summary.closed_trades.map((tr) => {
                  const isIdr = tr.symbol.toUpperCase().endsWith("/IDR");
                  const realizedIdr =
                    tr.realized_pnl !== null
                      ? isIdr
                        ? tr.realized_pnl
                        : tr.realized_pnl * usdtIdrRate
                      : null;
                  return (
                    <tr key={tr.id}>
                      <td className="py-2 pr-3 font-medium text-white">
                        {tr.symbol} ({tr.exchange})
                      </td>
                      <td
                        className="py-2 pr-3 tabular-nums"
                        title={`${formatPrice(tr.entry_price, tr.symbol)} → ${formatPrice(
                          tr.exit_price,
                          tr.symbol
                        )}`}
                      >
                        {formatPrice(tr.entry_price, tr.symbol, { compact: true })} →{" "}
                        {formatPrice(tr.exit_price, tr.symbol, { compact: true })}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatCoin(tr.quantity, tr.symbol)}
                      </td>
                      <td
                        title={formatExactMoneyTitle(realizedIdr, true)}
                        className={`py-2 pr-3 font-semibold tabular-nums ${
                          (tr.realized_pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatDemoMoney(realizedIdr, true)} (
                        {formatPercent(tr.realized_pnl_pct ?? 0, { signed: true })})
                      </td>
                      <td className="py-2 pr-3">
                        {tr.r_multiple !== null ? `${tr.r_multiple.toFixed(2)}R` : "-"}
                      </td>
                      <td className="py-2 text-slate-400">{tr.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default function DemoTradingPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
          Memuat Simulator Demo Trading Pro...
        </div>
      }
    >
      <DemoTradingInner />
    </Suspense>
  );
}
