"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  PlayCircle,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AssetSelectorBar } from "@/components/AssetSelectorBar";
import { CandlestickChart } from "@/components/CandlestickChart";
import { InfoTooltip } from "@/components/InfoTooltip";
import { RealtimeAdvisorPanel } from "@/components/RealtimeAdvisorPanel";
import { useMarketStream } from "@/hooks/useMarketStream";
import {
  TIMEFRAME_OPTIONS,
  apiFetch,
  formatNumber,
  type Asset,
  type CandlesResponse,
  type PortfolioSummary,
  type RealtimeAnalysisResponse,
  type Signal,
} from "@/lib/api";
import { formatCoin, formatCurrency, formatPrice } from "@/lib/format";
import {
  interpretADX,
  interpretRSI,
  interpretRegime,
  interpretVolumeZ,
  interpretWyckoff,
} from "@/lib/interpretations";

function OverviewInner() {
  const searchParams = useSearchParams();
  const paramExchange = searchParams.get("exchange");
  const paramSymbol = searchParams.get("symbol");
  const paramTimeframe = searchParams.get("timeframe");

  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [timeframe, setTimeframe] = useState("15m");
  const [isLiveEnabled, setIsLiveEnabled] = useState(true);
  const [refreshIntervalSec, setRefreshIntervalSec] = useState(5);
  const [candlesData, setCandlesData] = useState<CandlesResponse | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);
  const [realtimeAnalysis, setRealtimeAnalysis] = useState<RealtimeAnalysisResponse | null>(null);
  const [loadingLlm, setLoadingLlm] = useState(false);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);
  const appliedUrlRef = useRef(false);
  const prevSelectionKeyRef = useRef("");

  const loadBase = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const [assetList, signalList, port] = await Promise.all([
        apiFetch<Asset[]>("/api/assets"),
        apiFetch<Signal[]>("/api/signals?limit=10"),
        apiFetch<PortfolioSummary>("/api/portfolio/summary"),
      ]);
      setAssets(assetList);
      setSignals(signalList);
      setPortfolio(port);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal terhubung ke backend Agent Tio.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBase(false);
  }, [loadBase]);

  // Apply deep-link ?exchange=...&symbol=...&timeframe=... once when assets arrive
  useEffect(() => {
    if (appliedUrlRef.current || assets.length === 0) return;
    appliedUrlRef.current = true;
    if (paramExchange && paramSymbol) {
      const idx = assets.findIndex(
        (a) =>
          a.exchange.toLowerCase() === paramExchange.toLowerCase() &&
          a.symbol.toUpperCase() === paramSymbol.toUpperCase()
      );
      if (idx >= 0) setSelectedIdx(idx);
    }
    if (
      paramTimeframe &&
      (TIMEFRAME_OPTIONS as readonly string[]).includes(paramTimeframe)
    ) {
      setTimeframe(paramTimeframe);
    }
  }, [assets, paramExchange, paramSymbol, paramTimeframe]);

  const activeAsset = assets[selectedIdx];

  const loadCandles = useCallback(
    async (showLoader = false) => {
      if (!activeAsset) return;
      try {
        if (showLoader) setLoadingChart(true);
        const res = await apiFetch<CandlesResponse>(
          `/api/candles?exchange=${encodeURIComponent(activeAsset.exchange)}&symbol=${encodeURIComponent(
            activeAsset.symbol
          )}&timeframe=${encodeURIComponent(timeframe)}&limit=200&live=${isLiveEnabled}`
        );
        setCandlesData(res);
      } catch {
        setCandlesData(null);
      } finally {
        if (showLoader) setLoadingChart(false);
      }
    },
    [activeAsset, timeframe, isLiveEnabled]
  );

  const loadAnalysis = useCallback(
    async (includeLlm: boolean, forceLlm = false) => {
      if (!activeAsset) return;
      try {
        if (forceLlm) setLoadingLlm(true);
        const res = await apiFetch<RealtimeAnalysisResponse>(
          `/api/analysis/realtime?exchange=${encodeURIComponent(
            activeAsset.exchange
          )}&symbol=${encodeURIComponent(activeAsset.symbol)}&timeframe=${encodeURIComponent(
            timeframe
          )}&live=${isLiveEnabled}&include_llm=${includeLlm}&force_llm=${forceLlm}`
        );
        setRealtimeAnalysis(res);
      } catch {
        setRealtimeAnalysis(null);
      } finally {
        if (forceLlm) setLoadingLlm(false);
      }
    },
    [activeAsset, timeframe, isLiveEnabled]
  );

  useEffect(() => {
    if (!activeAsset) return;
    const key = `${activeAsset.exchange}:${activeAsset.symbol}:${timeframe}`;
    const selectionChanged = prevSelectionKeyRef.current !== key;
    prevSelectionKeyRef.current = key;
    void loadCandles(selectionChanged);
    void loadAnalysis(true, false);
  }, [activeAsset, timeframe, loadCandles, loadAnalysis]);

  const { liveTick, streamStatus } = useMarketStream({
    exchange: activeAsset?.exchange,
    symbol: activeAsset?.symbol,
    timeframe,
    intervalSec: refreshIntervalSec,
    enabled: isLiveEnabled && Boolean(activeAsset),
    onPeriodicRefresh: () => {
      void loadCandles(false);
      void loadAnalysis(false, false);
      void loadBase(true);
    },
  });

  const handleLoadLiveForSelected = async () => {
    if (!activeAsset) return;
    try {
      setLoadingChart(true);
      setError(null);
      const res = await apiFetch<CandlesResponse>(
        `/api/candles?exchange=${encodeURIComponent(activeAsset.exchange)}&symbol=${encodeURIComponent(
          activeAsset.symbol
        )}&timeframe=${encodeURIComponent(timeframe)}&limit=200&live=true`
      );
      setCandlesData(res);
      await loadAnalysis(true, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat chart live dari exchange.");
    } finally {
      setLoadingChart(false);
    }
  };

  const handleRunCollector = async () => {
    try {
      setCollecting(true);
      await apiFetch("/api/collector/run", { method: "POST" });
      await loadBase(true);
      await loadCandles();
      await loadAnalysis(false, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Collector gagal dijalankan.");
    } finally {
      setCollecting(false);
    }
  };

  const handleQuickDemoSeed = async () => {
    try {
      setCollecting(true);
      await apiFetch("/api/demo/seed", { method: "POST", body: JSON.stringify({}) });
      await loadBase(false);
      await loadCandles();
      await loadAnalysis(true, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data demo.");
    } finally {
      setCollecting(false);
    }
  };

  const planEntry = realtimeAnalysis?.trade_plan.entry_price;
  const planSl = realtimeAnalysis?.trade_plan.invalidation_price;
  const planTp1 = realtimeAnalysis?.trade_plan.target_price_1;
  const planSup = realtimeAnalysis?.trade_plan.support_level;
  const planRes = realtimeAnalysis?.trade_plan.resistance_level;

  const tradePlanLines = useMemo(
    () =>
      planEntry
        ? {
            entry: planEntry,
            stopLoss: planSl,
            target1: planTp1,
            support: planSup,
            resistance: planRes,
          }
        : null,
    [planEntry, planSl, planTp1, planSup, planRes]
  );

  const snap = candlesData?.latest_indicators || {};
  const rsiVal = snap.rsi_14 !== undefined && snap.rsi_14 !== null ? Number(snap.rsi_14) : null;
  const adxVal = snap.adx_14 !== undefined && snap.adx_14 !== null ? Number(snap.adx_14) : null;
  const vzVal =
    snap.volume_zscore_20 !== undefined && snap.volume_zscore_20 !== null
      ? Number(snap.volume_zscore_20)
      : null;

  const regimeMeta = candlesData ? interpretRegime(candlesData.regime) : null;
  const rsiMeta = interpretRSI(rsiVal);
  const adxMeta = interpretADX(adxVal);
  const vzMeta = interpretVolumeZ(vzVal);
  const wyckoffMeta = interpretWyckoff(String(snap.wyckoff_tag || "NORMAL"));

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error} — Pastikan backend FastAPI berjalan dan klik <strong>Muat Data Demo</strong>{" "}
          atau jalankan `tio demo-seed`.
        </div>
      )}

      {/* Portfolio Risk Guardrail Banner */}
      {portfolio && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <div>
                <div className="text-xs text-slate-400">
                  Ekuitas Portofolio <InfoTooltip termKey="unrealized_pnl" />
                </div>
                <div
                  className="text-lg font-semibold text-white tabular-nums"
                  title={formatCurrency(portfolio.total_equity_idr, "IDR")}
                >
                  {formatCurrency(portfolio.total_equity_idr, "IDR", {
                    compact: true,
                    trimZeros: true,
                  })}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">
                  PnL Harian <InfoTooltip termKey="daily_loss_limit" />
                </div>
                <div
                  className={`text-lg font-semibold tabular-nums ${
                    portfolio.daily_pnl_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {portfolio.daily_pnl_pct >= 0 ? "+" : ""}
                  {portfolio.daily_pnl_pct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">
                  Drawdown (Batas 10%) <InfoTooltip termKey="drawdown" />
                </div>
                <div
                  className={`text-lg font-semibold tabular-nums ${
                    portfolio.drawdown_pct >= 10 ? "text-rose-400" : "text-slate-100"
                  }`}
                >
                  {portfolio.drawdown_pct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Posisi Terbuka (Maks 5)</div>
                <div className="text-lg font-semibold text-slate-100 tabular-nums">
                  {portfolio.open_positions_count} / 5 ({portfolio.open_exposure_pct.toFixed(1)}%)
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/demo"
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                Buka Demo Trading
              </Link>
              <Link
                href="/journal"
                className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25 transition"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Jurnal Real
              </Link>
              <button
                type="button"
                onClick={handleRunCollector}
                disabled={collecting}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${collecting ? "animate-spin" : ""}`} />
                {collecting ? "Polling..." : "Poll Exchange"}
              </button>
            </div>
          </div>
          {portfolio.warnings.length > 0 && (
            <div className="mt-3 flex flex-col gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              {portfolio.warnings.map((w, i) => (
                <div key={i} className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Asset Selector + 425+ Market Discovery */}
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
          candlesData &&
          regimeMeta && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1 text-xs">
              <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
              <span className="text-slate-400">Cuaca Pasar:</span>
              <span className="font-semibold text-white">
                {candlesData.regime} ({regimeMeta.label})
              </span>
              <InfoTooltip termKey="regime" align="right" />
            </div>
          )
        }
      />

      {/* Chart + Quantitative Metrics with Plain Explanations */}
      {loading ||
      (loadingChart &&
        activeAsset &&
        (!candlesData ||
          candlesData.symbol !== activeAsset.symbol ||
          candlesData.exchange !== activeAsset.exchange)) ? (
        <div className="space-y-4">
          <div className="flex h-[460px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
            <RefreshCw className="h-6 w-6 animate-spin text-emerald-400" />
            <div className="text-sm font-medium text-slate-200">
              Memuat grafik live {activeAsset?.symbol ?? "market"} ({timeframe})...
            </div>
            <div className="text-xs text-slate-400">
              Mengambil data candlestick terbaru dari exchange publik
            </div>
          </div>
          <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/50" />
        </div>
      ) : candlesData && activeAsset ? (
        <>
          {loadingChart && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Memuat grafik live {activeAsset.symbol} ({timeframe})...
            </div>
          )}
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
          <RealtimeAdvisorPanel
            analysis={realtimeAnalysis}
            loadingLlm={loadingLlm}
            equityDefaultIdr={portfolio?.total_equity_idr ?? 100_000_000}
            onRefreshLlm={() => void loadAnalysis(true, true)}
            onActionDone={() => void loadBase(true)}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                Close Terakhir <InfoTooltip termKey="entry_price" />
              </div>
              <div
                className="mt-1 text-sm font-semibold text-white tabular-nums"
                title={formatPrice(Number(snap.close), activeAsset.symbol)}
              >
                {formatPrice(Number(snap.close), activeAsset.symbol, { compact: true })}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                Harga tutup candle {timeframe} terakhir
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                ADX (14) <InfoTooltip termKey="adx" />
              </div>
              <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                {formatNumber(adxVal, 1)}
              </div>
              <div className="mt-1 text-[10px] text-sky-300">{adxMeta.label}</div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                RSI (14) <InfoTooltip termKey="rsi" />
              </div>
              <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                {formatNumber(rsiVal, 1)}
              </div>
              <div className="mt-1 text-[10px] text-emerald-300">{rsiMeta.label}</div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                Volume Z-Score <InfoTooltip termKey="volume_zscore" />
              </div>
              <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                {formatNumber(vzVal, 2)}
              </div>
              <div className="mt-1 text-[10px] text-slate-300">{vzMeta.label}</div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                ATR (14) <InfoTooltip termKey="atr" />
              </div>
              <div
                className="mt-1 text-sm font-semibold text-white tabular-nums"
                title={formatPrice(Number(snap.atr_14), activeAsset.symbol)}
              >
                {formatPrice(Number(snap.atr_14), activeAsset.symbol, { compact: true })}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                Rata-rata ayunan per {timeframe}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-[11px] text-slate-400">
                Struktur Wyckoff <InfoTooltip termKey="wyckoff" align="right" />
              </div>
              <div className="mt-1 text-sm font-semibold text-white truncate">
                {String(snap.wyckoff_tag || "NORMAL")}
              </div>
              <div className="mt-1 text-[10px] text-slate-300">{wyckoffMeta.label}</div>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center space-y-3">
          <div className="text-sm text-slate-300">
            Belum ada candle untuk{" "}
            <strong className="text-white">
              {activeAsset ? `${activeAsset.symbol} (${activeAsset.exchange.toUpperCase()})` : "pair terpilih"}
            </strong>
            . Muat langsung dari exchange publik atau isi dengan data demo.
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {activeAsset && (
              <button
                type="button"
                onClick={() => void handleLoadLiveForSelected()}
                disabled={loadingChart || collecting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${loadingChart ? "animate-spin" : ""}`} />
                {loadingChart ? "Memuat Chart..." : "Muat Chart Live dari Exchange"}
              </button>
            )}
            <button
              type="button"
              onClick={handleQuickDemoSeed}
              disabled={collecting || loadingChart}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              Muat Data Demo Sekarang
            </button>
          </div>
        </div>
      )}

      {/* Latest Signals */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Sinyal Keputusan Terbaru (Closed Candle 15m)
          </h2>
          <Link href="/signals" className="text-xs text-sky-400 hover:text-sky-300">
            Lihat Semua Sinyal →
          </Link>
        </div>
        {signals.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-400">
            Belum ada sinyal aktif. Sinyal hanya dibuat dari candle yang sudah close & data sehat.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {signals.slice(0, 4).map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                      {s.direction}
                    </span>
                    <span className="font-semibold text-white">
                      {s.symbol} ({s.exchange.toUpperCase()})
                    </span>
                  </div>
                  <span className="text-xs text-slate-400">{s.regime}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-slate-400">
                      Entry <InfoTooltip termKey="entry_price" />
                    </div>
                    <div
                      className="font-medium text-white tabular-nums"
                      title={formatPrice(s.entry_price, s.symbol)}
                    >
                      {formatPrice(s.entry_price, s.symbol, { compact: true })}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">
                      Invalidasi (SL) <InfoTooltip termKey="invalidation_sl" />
                    </div>
                    <div
                      className="font-medium text-rose-300 tabular-nums"
                      title={formatPrice(s.invalidation_price, s.symbol)}
                    >
                      {formatPrice(s.invalidation_price, s.symbol, { compact: true })}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">
                      Target (TP) <InfoTooltip termKey="target_tp" align="right" />
                    </div>
                    <div
                      className="font-medium text-emerald-300 tabular-nums"
                      title={formatPrice(s.target_price, s.symbol)}
                    >
                      {formatPrice(s.target_price, s.symbol, { compact: true })}
                    </div>
                  </div>
                </div>
                <ul className="list-disc pl-4 text-xs text-slate-300 space-y-0.5">
                  {s.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <div className="border-t border-slate-800 pt-2.5 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Risiko {s.risk_advice.risk_per_trade_pct ?? 0.75}% • Qty{" "}
                    {s.risk_advice.suggested_quantity !== undefined
                      ? formatCoin(s.risk_advice.suggested_quantity, s.symbol)
                      : "-"}{" "}
                    • R:R {s.risk_advice.risk_reward_ratio ?? "-"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={`/demo?signalId=${s.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <PlayCircle className="h-3 w-3" />
                      Praktik di Demo
                    </Link>
                    <Link
                      href={`/journal?signalId=${s.id}&exchange=${encodeURIComponent(
                        s.exchange
                      )}&symbol=${encodeURIComponent(s.symbol)}&entry=${s.entry_price}&sl=${
                        s.invalidation_price
                      }&tp=${s.target_price}&qty=${s.risk_advice.suggested_quantity ?? ""}`}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                    >
                      <BookOpen className="h-3 w-3" />
                      Catat Real
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function OverviewPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          <div className="h-[460px] animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        </div>
      }
    >
      <OverviewInner />
    </Suspense>
  );
}
