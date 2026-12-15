"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Database,
  FastForward,
  PlayCircle,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { CandlestickChart } from "@/components/CandlestickChart";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import { useMarketStream } from "@/hooks/useMarketStream";
import {
  apiFetch,
  type Asset,
  type CandlesResponse,
  type DemoOpenResponse,
  type DemoSimulateResponse,
  type DemoSummary,
  type Signal,
} from "@/lib/api";
import {
  formatCoin,
  formatCurrency,
  formatPercent,
  formatPrice,
  parsePair,
  roundPriceForPreset,
  type NumericInputMode,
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
  const [signals, setSignals] = useState<Signal[]>([]);
  const [summary, setSummary] = useState<DemoSummary | null>(null);

  // Order Ticket state
  const [entryPrice, setEntryPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [quantity, setQuantity] = useState("");
  const [riskPct, setRiskPct] = useState<number>(0.75);
  const [linkedSignalId, setLinkedSignalId] = useState<number | null>(null);
  const [notes, setNotes] = useState("");

  // Controls
  const [scenario, setScenario] = useState("neutral");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<DemoSimulateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal terhubung ke backend Agent Tio.");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeAsset = assets[selectedIdx];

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

  useEffect(() => {
    void loadChart(activeAsset);
  }, [activeAsset, loadChart]);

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

  // Helper to pre-fill ticket from market price or signal
  const applyPresetFromPrice = useCallback(
    (
      px: number,
      sl?: number,
      tp?: number,
      rPct = 0.75,
      equityIdr = 100_000_000,
      quoteOverride?: string
    ) => {
      if (px <= 0) return;
      const quote = (quoteOverride ?? activeAsset?.quote_asset ?? "IDR").toUpperCase();
      const roundedPx = roundPriceForPreset(px, quote);
      const slVal = roundPriceForPreset(sl ?? px * 0.975, quote);
      const tpVal = roundPriceForPreset(tp ?? px * 1.038, quote);
      setEntryPrice(String(roundedPx));
      setStopLoss(String(slVal));
      setTakeProfit(String(tpVal));
      const isIdr = quote === "IDR";
      const eqQuote = isIdr ? equityIdr : equityIdr / 16200;
      const stopDist = Math.abs(roundedPx - slVal);
      if (stopDist > 0) {
        const calcQty = (eqQuote * (rPct / 100)) / stopDist;
        setQuantity(calcQty.toFixed(6));
      }
    },
    [activeAsset]
  );

  // Auto-fill ticket when asset candles load (if entryPrice empty)
  useEffect(() => {
    if (!candlesData || candlesData.candles.length === 0) return;
    const latestClose = candlesData.candles[candlesData.candles.length - 1].close;
    if (!entryPrice && !signalIdParam && !paramEntry) {
      applyPresetFromPrice(
        latestClose,
        undefined,
        undefined,
        riskPct,
        summary?.total_equity_idr ?? 100_000_000
      );
    }
  }, [candlesData, entryPrice, signalIdParam, paramEntry, applyPresetFromPrice, riskPct, summary]);

  // If navigated via /demo?exchange=...&symbol=...&entry=...&sl=...&tp=...&qty=...
  useEffect(() => {
    if (!paramEntry || assets.length === 0) return;
    if (paramExchange && paramSymbol) {
      const idx = assets.findIndex(
        (a) => a.exchange === paramExchange && a.symbol === paramSymbol
      );
      if (idx >= 0) setSelectedIdx(idx);
    }
    setEntryPrice(paramEntry);
    if (paramSl) setStopLoss(paramSl);
    if (paramTp) setTakeProfit(paramTp);
    if (paramQty) setQuantity(paramQty);
    setNotes("Latihan dari Rekomendasi Realtime Overview");
  }, [paramExchange, paramSymbol, paramEntry, paramSl, paramTp, paramQty, assets]);

  // If navigated via /demo?signalId=...
  useEffect(() => {
    if (!signalIdParam || signals.length === 0 || assets.length === 0) return;
    const targetSig = signals.find((s) => s.id === Number(signalIdParam));
    if (!targetSig) return;
    const idx = assets.findIndex(
      (a) => a.exchange === targetSig.exchange && a.symbol === targetSig.symbol
    );
    if (idx >= 0) setSelectedIdx(idx);
    setLinkedSignalId(targetSig.id);
    const { quote } = parsePair(targetSig.symbol);
    setEntryPrice(String(roundPriceForPreset(targetSig.entry_price, quote)));
    setStopLoss(String(roundPriceForPreset(targetSig.invalidation_price, quote)));
    setTakeProfit(String(roundPriceForPreset(targetSig.target_price, quote)));
    setNotes(`Praktik sinyal #${targetSig.id} (${targetSig.strategy_slug})`);
    const eq = summary?.total_equity_idr ?? 100_000_000;
    const isIdr = quote === "IDR";
    const eqQuote = isIdr ? eq : eq / 16200;
    const dist = Math.abs(targetSig.entry_price - targetSig.invalidation_price);
    if (dist > 0) {
      setQuantity(((eqQuote * (riskPct / 100)) / dist).toFixed(6));
    }
  }, [signalIdParam, signals, assets, summary, riskPct]);

  const handleSelectAsset = (idx: number) => {
    setSelectedIdx(idx);
    setLinkedSignalId(null);
    setEntryPrice("");
  };

  const handleRiskPreset = (pct: number) => {
    setRiskPct(pct);
    const px = Number(entryPrice);
    const sl = Number(stopLoss);
    const eq = summary?.total_equity_idr ?? 100_000_000;
    const isIdr = activeAsset?.quote_asset.toUpperCase() === "IDR";
    const eqQuote = isIdr ? eq : eq / 16200;
    if (px > 0 && sl > 0 && Math.abs(px - sl) > 0) {
      setQuantity((((eqQuote * pct) / 100) / Math.abs(px - sl)).toFixed(6));
    }
  };

  const handleSeedDemo = async () => {
    try {
      setBusy(true);
      setError(null);
      await apiFetch("/api/demo/seed", { method: "POST", body: JSON.stringify({}) });
      setFeedback("Data demo (350 candle, sinyal, posisi latihan, & brief) berhasil dimuat!");
      setEntryPrice("");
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
      await Promise.all([loadAll(), loadChart(activeAsset)]);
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
      const res = await apiFetch<DemoSummary>("/api/demo/reset", { method: "POST" });
      setSummary(res);
      setSimResult(null);
      setFeedback("Akun Demo berhasil di-reset ke modal awal Rp 100.000.000.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mereset demo.");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPosition = async (e: React.FormEvent) => {
    e.preventDefault();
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
          entry_price: Number(entryPrice) || undefined,
          quantity: Number(quantity) || undefined,
          risk_pct: riskPct,
          invalidation_price: Number(stopLoss) || undefined,
          target_price: Number(takeProfit) || undefined,
          signal_id: linkedSignalId,
          notes,
        }),
      });
      setSummary(res.summary);
      setFeedback(
        `Posisi Demo BUY ${res.trade.symbol} (${formatCoin(
          res.trade.quantity,
          res.trade.symbol
        )}) dibuka di ${formatPrice(res.trade.entry_price, res.trade.symbol, { compact: true })}!`
      );
      setNotes("");
      setLinkedSignalId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuka posisi demo.");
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

  // Live Order Preview calculation
  const preview = useMemo(() => {
    const px = Number(entryPrice) || 0;
    const sl = Number(stopLoss) || 0;
    const tp = Number(takeProfit) || 0;
    const qty = Number(quantity) || 0;
    const notional = px * qty;
    const feeRate = activeAsset?.exchange === "indodax" ? 0.003 : 0.001;
    const estCost = notional * (feeRate + 0.0021);
    const maxLoss = sl > 0 && px > sl ? (px - sl) * qty + estCost : 0;
    const maxProfit = tp > px ? (tp - px) * qty - estCost * 2 : 0;
    const rr = px > sl && tp > px ? (tp - px) / (px - sl) : 0;
    return { notional, estCost, maxLoss, maxProfit, rr };
  }, [entryPrice, stopLoss, takeProfit, quantity, activeAsset]);

  const regimeInfo = candlesData ? interpretRegime(candlesData.regime) : null;
  const activeQuote = activeAsset?.quote_asset.toUpperCase() || "IDR";
  const activeBase =
    activeAsset?.base_asset.toUpperCase() || parsePair(activeAsset?.symbol).base || "KOIN";
  const priceInputMode: NumericInputMode = activeQuote === "IDR" ? "IDR" : "USDT";

  const entryNum = Number(entryPrice) || 0;
  const slNum = Number(stopLoss) || 0;
  const tpNum = Number(takeProfit) || 0;
  const slDiffPct = entryNum > 0 && slNum > 0 ? ((slNum - entryNum) / entryNum) * 100 : null;
  const tpDiffPct = entryNum > 0 && tpNum > 0 ? ((tpNum - entryNum) / entryNum) * 100 : null;

  return (
    <div className="space-y-6">
      {/* Header + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
              MODE SIMULASI VIRTUAL • TANPA UANG ASLI
            </span>
          </div>
          <h1 className="mt-1.5 text-xl font-semibold text-white">
            Demo Trading & Simulator Eksekusi
          </h1>
          <p className="text-xs text-slate-300">
            Latih cara membuka posisi (Open Position), memasang Stop Loss & Target Profit,
            menghitung Position Sizing, dan menguji pergerakan candle tanpa risiko kehilangan modal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSeedDemo}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Database className="h-3.5 w-3.5" />
            Muat Data Demo
          </button>

          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-200"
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
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <FastForward className="h-3.5 w-3.5" />
            Simulasi +1 Candle (15m)
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Demo
          </button>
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
              title={formatCurrency(summary.total_equity_idr, "IDR")}
            >
              {formatCurrency(summary.total_equity_idr, "IDR", {
                compact: true,
                trimZeros: true,
              })}
            </div>
            <div
              className="text-[11px] text-slate-400 tabular-nums"
              title={formatCurrency(summary.initial_capital_idr, "IDR")}
            >
              Modal awal:{" "}
              {formatCurrency(summary.initial_capital_idr, "IDR", {
                compact: true,
                trimZeros: true,
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-[11px] text-slate-400">Kas Tersedia</div>
            <div
              className="mt-1 text-base font-bold text-slate-100 tabular-nums"
              title={formatCurrency(summary.cash_idr, "IDR")}
            >
              {formatCurrency(summary.cash_idr, "IDR", { compact: true, trimZeros: true })}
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
              title={formatCurrency(summary.unrealized_pnl_idr, "IDR", { signed: true })}
              className={`mt-1 text-base font-bold tabular-nums ${
                summary.unrealized_pnl_idr >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {formatCurrency(summary.unrealized_pnl_idr, "IDR", {
                compact: true,
                signed: true,
                trimZeros: true,
              })}
            </div>
            <div
              className="text-[11px] text-slate-400 tabular-nums"
              title={formatCurrency(summary.realized_pnl_idr, "IDR", { signed: true })}
            >
              Realized:{" "}
              {formatCurrency(summary.realized_pnl_idr, "IDR", {
                compact: true,
                signed: true,
                trimZeros: true,
              })}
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
        {/* Left: Chart + Open Positions */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {assets.map((a, idx) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => handleSelectAsset(idx)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    idx === selectedIdx
                      ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-800 bg-slate-900 text-slate-300"
                  }`}
                >
                  <span className="text-[10px] uppercase text-slate-400 mr-1">{a.exchange}</span>
                  {a.symbol}
                </button>
              ))}
            </div>
            {regimeInfo && candlesData && (
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 text-xs">
                <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
                <span className="text-slate-400">Regime:</span>
                <span className="font-semibold text-white">{regimeInfo.label}</span>
                <InfoTooltip termKey="regime" align="right" />
              </div>
            )}
          </div>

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

          {/* Open Demo Positions */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Posisi Terbuka Demo ({summary?.open_trades.length ?? 0})
              </h2>
              <span className="text-[11px] text-slate-400">
                SL/TP otomatis terpicu saat Anda klik Simulasi +1 Candle
              </span>
            </div>

            {!summary || summary.open_trades.length === 0 ? (
              <div className="rounded-lg bg-slate-950/60 p-4 text-xs text-slate-400">
                Belum ada posisi terbuka. Gunakan Order Ticket di kanan untuk simulasi Open
                Position.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Pair</th>
                      <th className="py-2 pr-3">Entry → Harga Kini</th>
                      <th className="py-2 pr-3">SL / TP</th>
                      <th className="py-2 pr-3">Unrealized PnL</th>
                      <th className="py-2 pr-3">R</th>
                      <th className="py-2">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {summary.open_trades.map((tr) => (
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
                        <td className="py-2.5 pr-3 text-[11px] tabular-nums">
                          <div
                            className="text-rose-300"
                            title={formatPrice(tr.invalidation_price, tr.symbol)}
                          >
                            SL: {formatPrice(tr.invalidation_price, tr.symbol, { compact: true })} (
                            {tr.distance_to_sl_pct !== null && tr.distance_to_sl_pct !== undefined
                              ? `-${Math.abs(tr.distance_to_sl_pct).toFixed(2)}%`
                              : "-"}
                            )
                          </div>
                          <div
                            className="text-emerald-300"
                            title={formatPrice(tr.target_price, tr.symbol)}
                          >
                            TP: {formatPrice(tr.target_price, tr.symbol, { compact: true })} (
                            {tr.distance_to_tp_pct !== null && tr.distance_to_tp_pct !== undefined
                              ? `+${Math.abs(tr.distance_to_tp_pct).toFixed(2)}%`
                              : "-"}
                            )
                          </div>
                        </td>
                        <td
                          className={`py-2.5 pr-3 font-semibold tabular-nums ${
                            (tr.unrealized_pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          <div title={formatPrice(tr.unrealized_pnl, tr.symbol, { signed: true })}>
                            {formatPrice(tr.unrealized_pnl, tr.symbol, {
                              compact: true,
                              signed: true,
                            })}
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
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => handleCloseAtMarket(tr.id)}
                            disabled={busy}
                            className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
                          >
                            Tutup di Harga Pasar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Order Ticket Simulasi */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleOpenPosition}
            className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <PlayCircle className="h-4 w-4 text-emerald-400" />
                Order Ticket Simulasi (BUY)
              </div>
              {activeAsset && (
                <span className="text-xs font-medium text-emerald-300">
                  {activeAsset.symbol}
                </span>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>
                  Pilih Risiko Modal (Position Sizing) <InfoTooltip termKey="position_sizing" align="right" />
                </span>
                <span className="text-emerald-300 font-semibold">{riskPct}% modal</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[0.5, 0.75, 1.0].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleRiskPreset(pct)}
                    className={`rounded-lg border py-1.5 text-xs font-medium ${
                      riskPct === pct
                        ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                        : "border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    {pct}% {pct === 0.75 ? "(Ideal)" : ""}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>
                  Harga Entry <InfoTooltip termKey="entry_price" />
                </span>
                {entryNum > 0 && (
                  <span className="text-slate-300 font-medium tabular-nums">
                    {formatCurrency(entryNum, activeQuote, { compact: true })}
                  </span>
                )}
              </div>
              <FormattedNumberInput
                mode={priceInputMode}
                unit={activeQuote}
                value={entryPrice}
                onChange={setEntryPrice}
                required
                ariaLabel="Harga Entry"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-rose-300 mb-1">
                  <span>
                    Stop Loss <InfoTooltip termKey="invalidation_sl" />
                  </span>
                  {slNum > 0 && (
                    <span className="text-[10px] text-rose-200/80 tabular-nums">
                      {formatCurrency(slNum, activeQuote, { compact: true })}
                      {slDiffPct !== null ? ` (${formatPercent(slDiffPct, { signed: true })})` : ""}
                    </span>
                  )}
                </div>
                <FormattedNumberInput
                  mode={priceInputMode}
                  unit={activeQuote}
                  value={stopLoss}
                  onChange={setStopLoss}
                  required
                  ariaLabel="Stop Loss / Invalidasi"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-emerald-300 mb-1">
                  <span>
                    Target Profit <InfoTooltip termKey="target_tp" align="right" />
                  </span>
                  {tpNum > 0 && (
                    <span className="text-[10px] text-emerald-200/80 tabular-nums">
                      {formatCurrency(tpNum, activeQuote, { compact: true })}
                      {tpDiffPct !== null ? ` (${formatPercent(tpDiffPct, { signed: true })})` : ""}
                    </span>
                  )}
                </div>
                <FormattedNumberInput
                  mode={priceInputMode}
                  unit={activeQuote}
                  value={takeProfit}
                  onChange={setTakeProfit}
                  required
                  ariaLabel="Target Profit (TP)"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>
                  Jumlah Koin ({activeBase}) — risiko {riskPct}%
                </span>
                {Number(quantity) > 0 && (
                  <span className="text-slate-300 font-medium tabular-nums">
                    {formatCoin(Number(quantity), activeBase)}
                  </span>
                )}
              </div>
              <FormattedNumberInput
                mode="COIN"
                unit={activeBase}
                value={quantity}
                onChange={setQuantity}
                required
                ariaLabel="Jumlah Koin (Quantity)"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Catatan Latihan</label>
              <input
                placeholder="Misal: latihan breakout Donchian..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            {/* Live Risk & Cost Preview */}
            <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 text-[11px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Nilai Posisi:</span>
                <span
                  className="font-medium text-white tabular-nums"
                  title={formatCurrency(preview.notional, activeQuote)}
                >
                  {formatCurrency(preview.notional, activeQuote, {
                    compact: true,
                    trimZeros: true,
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">
                  Est. Fee + Pajak <InfoTooltip termKey="fee_tax_id" />:
                </span>
                <span
                  className="text-slate-300 tabular-nums"
                  title={formatCurrency(preview.estCost, activeQuote)}
                >
                  {formatCurrency(preview.estCost, activeQuote, { compact: true })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">
                  Risk : Reward <InfoTooltip termKey="risk_reward" />:
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    preview.rr >= 1.5 ? "text-emerald-400" : "text-amber-300"
                  }`}
                >
                  1 : {preview.rr.toFixed(2)}
                </span>
              </div>
              <div className="border-t border-slate-800 pt-1.5 text-slate-300 leading-relaxed">
                Jika menyentuh Stop Loss, rugi maksimal Anda sekitar{" "}
                <strong
                  className="text-rose-300 tabular-nums"
                  title={formatCurrency(preview.maxLoss, activeQuote)}
                >
                  {formatCurrency(preview.maxLoss, activeQuote, { compact: true })}
                </strong>
                . Jika mencapai TP, estimasi untung bersih{" "}
                <strong
                  className="text-emerald-300 tabular-nums"
                  title={formatCurrency(preview.maxProfit, activeQuote)}
                >
                  {formatCurrency(preview.maxProfit, activeQuote, { compact: true })}
                </strong>
                .
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || !activeAsset}
              className="w-full rounded-lg bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Open Posisi Demo (BUY)
            </button>
          </form>

          {/* Ready-to-Practice Signals */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-white">
              Sinyal Siap Praktik (1-Klik Isi Ticket)
            </div>
            {signals.length === 0 ? (
              <div className="text-[11px] text-slate-400">
                Belum ada sinyal. Coba klik Simulasi +1 Candle atau Muat Data Demo.
              </div>
            ) : (
              signals.slice(0, 3).map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">
                      {s.symbol} ({s.exchange})
                    </span>
                    <span className="text-[10px] text-emerald-300">{s.strategy_slug}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    Entry {formatPrice(s.entry_price, s.symbol, { compact: true })} • SL{" "}
                    {formatPrice(s.invalidation_price, s.symbol, { compact: true })} • TP{" "}
                    {formatPrice(s.target_price, s.symbol, { compact: true })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = assets.findIndex(
                        (a) => a.exchange === s.exchange && a.symbol === s.symbol
                      );
                      if (idx >= 0) setSelectedIdx(idx);
                      setLinkedSignalId(s.id);
                      applyPresetFromPrice(
                        s.entry_price,
                        s.invalidation_price,
                        s.target_price,
                        riskPct,
                        summary?.total_equity_idr ?? 100_000_000,
                        parsePair(s.symbol).quote
                      );
                      setNotes(`Praktik sinyal #${s.id} (${s.strategy_slug})`);
                    }}
                    className="w-full rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                  >
                    Isi ke Order Ticket
                  </button>
                </div>
              ))
            )}
          </div>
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
                {summary.closed_trades.map((tr) => (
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
                      title={formatPrice(tr.realized_pnl, tr.symbol, { signed: true })}
                      className={`py-2 pr-3 font-semibold tabular-nums ${
                        (tr.realized_pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {formatPrice(tr.realized_pnl, tr.symbol, {
                        compact: true,
                        signed: true,
                      })}{" "}
                      ({formatPercent(tr.realized_pnl_pct ?? 0, { signed: true })})
                    </td>
                    <td className="py-2 pr-3">
                      {tr.r_multiple !== null ? `${tr.r_multiple.toFixed(2)}R` : "-"}
                    </td>
                    <td className="py-2 text-slate-400">{tr.notes}</td>
                  </tr>
                ))}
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
          Memuat Simulator Demo Trading...
        </div>
      }
    >
      <DemoTradingInner />
    </Suspense>
  );
}
