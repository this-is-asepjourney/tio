"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Newspaper, RefreshCw, Server } from "lucide-react";
import {
  apiFetch,
  type DailyBrief,
  type HealthResponse,
  type NewsItem,
  type SystemLogItem,
} from "@/lib/api";

export default function BriefPage() {
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [logs, setLogs] = useState<SystemLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [b, n, h, l] = await Promise.all([
        apiFetch<DailyBrief>("/api/brief/latest"),
        apiFetch<NewsItem[]>("/api/news?limit=20"),
        apiFetch<HealthResponse>("/api/health"),
        apiFetch<SystemLogItem[]>("/api/logs?limit=20"),
      ]);
      setBrief(b);
      setNews(n);
      setHealth(h);
      setLogs(l);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat Daily Brief & kesehatan sistem.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleGenerateBrief = async () => {
    try {
      setBusy(true);
      setError(null);
      setNotice(null);
      const b = await apiFetch<DailyBrief>("/api/brief/generate", { method: "POST" });
      setBrief(b);
      setNotice("Daily Market Brief terbaru berhasil dibuat.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat Daily Brief.");
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshNews = async () => {
    try {
      setBusy(true);
      setError(null);
      setNotice(null);
      const res = await apiFetch<{ inserted_count: number }>("/api/news/refresh", {
        method: "POST",
      });
      setNotice(`Berhasil memeriksa RSS: ${res.inserted_count} berita baru ditambahkan.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyegarkan berita RSS.");
    } finally {
      setBusy(false);
    }
  };

  const handlePollCollector = async () => {
    try {
      setBusy(true);
      setError(null);
      setNotice(null);
      await apiFetch("/api/collector/run", { method: "POST" });
      setNotice("Siklus collector Indodax & Tokocrypto selesai dijalankan.");
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menjalankan collector.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">
            Daily Market Brief, Berita RSS & Kesehatan Data
          </h1>
          <p className="text-xs text-slate-400">
            Angka berasal dari database Agent Tio; berita RSS diperlakukan sebagai input tidak
            tepercaya dan disaring sebelum diklasifikasi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePollCollector}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Server className="h-3.5 w-3.5" />
            Poll Exchange Sekarang
          </button>
          <button
            type="button"
            onClick={handleRefreshNews}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <Newspaper className="h-3.5 w-3.5" />
            Refresh RSS
          </button>
          <button
            type="button"
            onClick={handleGenerateBrief}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Generate Brief
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        </div>
      ) : (
        <>
          {brief && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">{brief.headline}</h2>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                  {brief.used_llm ? "LLM Summary" : "Deterministic DB Summary"}
                </span>
              </div>
              <div className="text-xs text-slate-300 space-y-2">
                <p>
                  <strong className="text-slate-100">Regime Pasar:</strong>{" "}
                  {brief.market_regime_summary}
                </p>
                <p>
                  <strong className="text-slate-100">Narasi:</strong> {brief.narrative_summary}
                </p>
                <div>
                  <strong className="text-slate-100">Sorotan Sinyal:</strong>
                  <ul className="list-disc pl-4 text-slate-300 mt-1">
                    {brief.signal_highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong className="text-amber-300">Pengingat Risiko:</strong>
                  <ul className="list-disc pl-4 text-amber-200/90 mt-1">
                    {brief.risk_reminders.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="text-sm font-semibold text-white">Berita Crypto Terklasifikasi</div>
              {news.length === 0 ? (
                <div className="text-xs text-slate-400">Belum ada berita RSS tersimpan.</div>
              ) : (
                <div className="space-y-2.5">
                  {news.map((n) => (
                    <a
                      key={n.id}
                      href={n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-lg border border-slate-800 bg-slate-950/60 p-3 hover:border-slate-700 transition"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                        <span>
                          {n.source} • {n.sector || "Macro"}
                        </span>
                        <span
                          className={
                            n.sentiment === "BULLISH"
                              ? "text-emerald-400"
                              : n.sentiment === "BEARISH"
                              ? "text-rose-400"
                              : "text-slate-400"
                          }
                        >
                          {n.sentiment || "NEUTRAL"}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-100">{n.title}</div>
                    </a>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Server className="h-4 w-4 text-emerald-400" />
                  Kesehatan Collector & Log Sistem
                </div>
                {health && (
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    Sisa Budget LLM Hari Ini: ${health.llm_remaining_budget_usd.toFixed(3)}
                  </span>
                )}
              </div>
              {health && (
                <div className="space-y-1.5">
                  {health.freshness.map((f) => (
                    <Link
                      key={`${f.exchange}-${f.symbol}`}
                      href={`/?exchange=${encodeURIComponent(f.exchange)}&symbol=${encodeURIComponent(
                        f.symbol
                      )}`}
                      className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs hover:bg-slate-950 hover:border-slate-700 border border-transparent transition"
                    >
                      <span>
                        {f.exchange.toUpperCase()} {f.symbol} ({f.closed_bars_count} bar)
                      </span>
                      <span className={f.is_healthy ? "text-emerald-400" : "text-rose-400"}>
                        {f.is_healthy
                          ? `Sehat (${f.staleness_minutes ?? 0}m)`
                          : `Basi/Gap (${f.missing_bars} gap)`}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
              <div className="border-t border-slate-800 pt-2 space-y-1.5 max-h-60 overflow-y-auto">
                {logs.map((l) => (
                  <div key={l.id} className="text-[11px] text-slate-400">
                    <span className="text-slate-500">
                      [{new Date(l.created_at).toLocaleTimeString("id-ID")}]
                    </span>{" "}
                    <span className="text-sky-300">{l.module}</span>: {l.message}
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
