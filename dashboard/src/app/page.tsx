"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, TrendingUp } from "lucide-react";
import { CandlestickChart } from "@/components/CandlestickChart";
import {
  apiFetch,
  formatNumber,
  type Asset,
  type CandlesResponse,
  type PortfolioSummary,
  type Signal,
} from "@/lib/api";

export default function OverviewPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [candlesData, setCandlesData] = useState<CandlesResponse | null>(null);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);

  const loadBase = useCallback(async () => {
    try {
      setLoading(true);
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
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  const activeAsset = assets[selectedIdx];

  useEffect(() => {
    if (!activeAsset) return;
    let cancelled = false;
    apiFetch<CandlesResponse>(
      `/api/candles?exchange=${encodeURIComponent(activeAsset.exchange)}&symbol=${encodeURIComponent(
        activeAsset.symbol
      )}&timeframe=15m&limit=200`
    )
      .then((res) => {
        if (!cancelled) setCandlesData(res);
      })
      .catch((e) => {
        if (!cancelled) setCandlesData(null);
        console.warn(e);
      });
    return () => {
      cancelled = true;
    };
  }, [activeAsset]);

  const handleRunCollector = async () => {
    try {
      setCollecting(true);
      await apiFetch("/api/collector/run", { method: "POST" });
      await loadBase();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Collector gagal dijalankan.");
    } finally {
      setCollecting(false);
    }
  };

  const snap = candlesData?.latest_indicators || {};

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error} — Pastikan backend FastAPI berjalan di port 8000 dan jalankan `tio demo-seed` atau
          `tio backfill`.
        </div>
      )}

      {/* Portfolio Risk Guardrail Banner */}
      {portfolio && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <div>
                <div className="text-xs text-slate-400">Ekuitas Portofolio</div>
                <div className="text-lg font-semibold text-white">
                  Rp {formatNumber(portfolio.total_equity_idr, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">PnL Harian</div>
                <div
                  className={`text-lg font-semibold ${
                    portfolio.daily_pnl_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {portfolio.daily_pnl_pct >= 0 ? "+" : ""}
                  {portfolio.daily_pnl_pct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Drawdown (Batas 10%)</div>
                <div
                  className={`text-lg font-semibold ${
                    portfolio.drawdown_pct >= 10 ? "text-rose-400" : "text-slate-100"
                  }`}
                >
                  {portfolio.drawdown_pct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Posisi Terbuka (Maks 5)</div>
                <div className="text-lg font-semibold text-slate-100">
                  {portfolio.open_positions_count} / 5 ({portfolio.open_exposure_pct.toFixed(1)}%)
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRunCollector}
              disabled={collecting}
              className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${collecting ? "animate-spin" : ""}`} />
              {collecting ? "Polling Data..." : "Poll Exchange Sekarang"}
            </button>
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

      {/* Asset Selector */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {assets.map((a, idx) => (
            <button
              key={`${a.exchange}-${a.symbol}`}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                idx === selectedIdx
                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                  : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
              }`}
            >
              <span className="uppercase text-[10px] text-slate-400 mr-1.5">{a.exchange}</span>
              {a.symbol}
            </button>
          ))}
        </div>
        {candlesData && (
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
            <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
            <span className="text-slate-400">Regime:</span>
            <span className="font-semibold text-white">{candlesData.regime}</span>
          </div>
        )}
      </section>

      {/* Chart + Quantitative Metrics */}
      {loading ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
          Memuat data pasar Agent Tio...
        </div>
      ) : candlesData && activeAsset ? (
        <>
          <CandlestickChart
            candles={candlesData.candles}
            signals={signals}
            symbol={activeAsset.symbol}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Close Terakhir", val: formatNumber(Number(snap.close), 2) },
              { label: "ADX (14)", val: formatNumber(Number(snap.adx_14), 1) },
              { label: "RSI (14)", val: formatNumber(Number(snap.rsi_14), 1) },
              { label: "Volume Z-Score", val: formatNumber(Number(snap.volume_zscore_20), 2) },
              { label: "ATR (14)", val: formatNumber(Number(snap.atr_14), 2) },
              { label: "Wyckoff", val: String(snap.wyckoff_tag || "NORMAL") },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"
              >
                <div className="text-[11px] text-slate-400">{m.label}</div>
                <div className="mt-1 text-sm font-semibold text-white">{m.val}</div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
          Belum ada candle closed untuk pair terpilih.
        </div>
      )}

      {/* Latest Signals */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Sinyal Keputusan Terbaru (Closed Candle 15m)
        </h2>
        {signals.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-400">
            Belum ada sinyal aktif. Sinyal hanya dibuat dari candle yang sudah close & data sehat.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {signals.slice(0, 4).map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2"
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
                    <div className="text-slate-400">Entry</div>
                    <div className="font-medium text-white">{formatNumber(s.entry_price, 4)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Invalidasi</div>
                    <div className="font-medium text-rose-300">
                      {formatNumber(s.invalidation_price, 4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Target</div>
                    <div className="font-medium text-emerald-300">
                      {formatNumber(s.target_price, 4)}
                    </div>
                  </div>
                </div>
                <ul className="list-disc pl-4 text-xs text-slate-300 space-y-0.5">
                  {s.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <div className="border-t border-slate-800 pt-2 text-[11px] text-slate-400 flex justify-between">
                  <span>
                    Risiko {s.risk_advice.risk_per_trade_pct ?? 0.75}% • Qty{" "}
                    {s.risk_advice.suggested_quantity ?? "-"}
                  </span>
                  <span>Status: {s.status}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
