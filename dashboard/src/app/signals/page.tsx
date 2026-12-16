"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, BookOpen, CheckCircle2, LineChart, PlayCircle, RefreshCw } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { apiFetch, type AnomalyItem, type Signal } from "@/lib/api";
import { formatCoin, formatPrice } from "@/lib/format";

export default function SignalsPage() {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [exchangeFilter, setExchangeFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [strategyFilter, setStrategyFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (exchangeFilter) params.set("exchange", exchangeFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (strategyFilter) params.set("strategy_slug", strategyFilter);
      const [sigs, anoms] = await Promise.all([
        apiFetch<Signal[]>(`/api/signals?${params.toString()}`),
        apiFetch<AnomalyItem[]>("/api/anomalies?limit=25"),
      ]);
      setSignals(sigs);
      setAnomalies(anoms);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar sinyal.");
    } finally {
      setLoading(false);
    }
  }, [exchangeFilter, statusFilter, strategyFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleEvaluate = async () => {
    try {
      setEvaluating(true);
      setError(null);
      const res = await apiFetch<{ evaluated_count: number }>("/api/signals/evaluate", {
        method: "POST",
      });
      setMessage(`Selesai mengevaluasi ${res.evaluated_count} sinyal terbuka.`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengevaluasi sinyal.");
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Sinyal & Anomali Pasar</h1>
          <p className="text-xs text-slate-400">
            Rekam jejak seluruh sinyal closed candle 15m, alasan, invalidasi, saran risiko, dan
            hasil evaluasi sesudahnya.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={exchangeFilter}
            onChange={(e) => setExchangeFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">Semua Exchange</option>
            <option value="indodax">Indodax</option>
            <option value="tokocrypto">Tokocrypto</option>
          </select>
          <select
            value={strategyFilter}
            onChange={(e) => setStrategyFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">Semua Strategi</option>
            <option value="trend_donchian_ma">trend_donchian_ma</option>
            <option value="sideways_rsi_bb">sideways_rsi_bb</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">Semua Status</option>
            <option value="OPEN">OPEN</option>
            <option value="EVALUATED">EVALUATED</option>
          </select>
          <button
            type="button"
            onClick={handleEvaluate}
            disabled={evaluating}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${evaluating ? "animate-spin" : ""}`} />
            Evaluasi Outcome Sinyal
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {message}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-3">
          {loading ? (
            <div className="space-y-3">
              <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
              <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
            </div>
          ) : signals.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-400">
              Belum ada sinyal sesuai filter.
            </div>
          ) : (
            signals.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                      #{s.id} {s.direction}
                    </span>
                    <span className="font-semibold text-white">
                      {s.symbol} ({s.exchange.toUpperCase()} {s.timeframe})
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                      {s.strategy_slug}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400">
                    {new Date(s.candle_time).toLocaleString("id-ID")} • {s.regime}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div>
                    <div className="text-slate-400">
                      Entry Referensi <InfoTooltip termKey="entry_price" />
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
                      Invalidasi (Stop) <InfoTooltip termKey="invalidation_sl" />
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
                      Target (TP) <InfoTooltip termKey="target_tp" />
                    </div>
                    <div
                      className="font-medium text-emerald-300 tabular-nums"
                      title={formatPrice(s.target_price, s.symbol)}
                    >
                      {formatPrice(s.target_price, s.symbol, { compact: true })}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">
                      Vol Z / Spread <InfoTooltip termKey="spread_bps" align="right" />
                    </div>
                    <div className="font-medium text-slate-200 tabular-nums">
                      {s.volume_zscore.toFixed(2)} /{" "}
                      {s.spread_bps !== null ? `${s.spread_bps.toFixed(1)} bps` : "-"}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-950/60 p-3 text-xs space-y-1">
                  <div className="font-medium text-slate-300">Alasan:</div>
                  <ul className="list-disc pl-4 text-slate-400 space-y-0.5">
                    {s.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                  <div>
                    Saran Risiko <InfoTooltip termKey="position_sizing" />:{" "}
                    <span className="text-white font-medium">
                      {s.risk_advice.risk_per_trade_pct ?? 0.75}% modal
                    </span>{" "}
                    • Qty{" "}
                    <span className="text-white font-medium tabular-nums">
                      {s.risk_advice.suggested_quantity !== undefined
                        ? formatCoin(s.risk_advice.suggested_quantity, s.symbol)
                        : "-"}
                    </span>{" "}
                    • R:R{" "}
                    <span className="text-white font-medium">
                      {s.risk_advice.risk_reward_ratio ?? "-"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/?exchange=${encodeURIComponent(s.exchange)}&symbol=${encodeURIComponent(
                        s.symbol
                      )}&timeframe=${encodeURIComponent(s.timeframe)}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-200 hover:border-slate-500"
                    >
                      <LineChart className="h-3 w-3" />
                      Lihat Grafik
                    </Link>
                    <Link
                      href={`/demo?signalId=${s.id}`}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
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
                      className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                    >
                      <BookOpen className="h-3 w-3" />
                      Catat ke Jurnal
                    </Link>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        s.status === "EVALUATED"
                          ? "bg-sky-500/20 text-sky-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                </div>

                {s.outcome && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs">
                    <div className="flex items-center gap-2 text-sky-200">
                      <CheckCircle2 className="h-4 w-4 text-sky-400" />
                      <span>
                        Outcome ({s.outcome.horizon_bars} bar): Return{" "}
                        {s.outcome.close_return_pct.toFixed(2)}% | MFE{" "}
                        {s.outcome.max_favorable_excursion_pct.toFixed(2)}% | MAE{" "}
                        {s.outcome.max_adverse_excursion_pct.toFixed(2)}%
                        <InfoTooltip termKey="mfe_mae" />
                      </span>
                    </div>
                    <span className="font-semibold text-white">
                      {s.outcome.hypothetical_r_multiple.toFixed(2)}R
                    </span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <aside className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Anomali Scanner <InfoTooltip termKey="volume_zscore" align="right" />
          </h2>
          {anomalies.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
              Belum ada anomali volume/harga tercatat.
            </div>
          ) : (
            anomalies.map((a) => {
              const cardContent = (
                <>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {a.anomaly_type || "ANOMALY"}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(a.created_at).toLocaleTimeString("id-ID")}
                    </span>
                  </div>
                  <p className="text-slate-300">{a.message}</p>
                </>
              );
              if (a.exchange && a.symbol) {
                return (
                  <Link
                    key={a.id}
                    href={`/?exchange=${encodeURIComponent(a.exchange)}&symbol=${encodeURIComponent(
                      a.symbol
                    )}`}
                    className="block rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1 hover:border-amber-500/40 transition"
                  >
                    {cardContent}
                  </Link>
                );
              }
              return (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1"
                >
                  {cardContent}
                </div>
              );
            })
          )}
        </aside>
      </div>
    </div>
  );
}
