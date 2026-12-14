"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  PlayCircle,
  Sparkles,
  XCircle,
} from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { type RealtimeAnalysisResponse } from "@/lib/api";
import { formatCoin, formatCurrency, formatPrice } from "@/lib/format";

interface Props {
  analysis: RealtimeAnalysisResponse | null;
  loadingLlm: boolean;
  onRefreshLlm: () => void;
}

export function RealtimeAdvisorPanel({ analysis, loadingLlm, onRefreshLlm }: Props) {
  const [copied, setCopied] = useState(false);

  if (!analysis) {
    return null;
  }

  const { verdict, action_label, readiness_score, layers, waiting_conditions, trade_plan, llm_explanation } =
    analysis;
  const quoteAsset = analysis.symbol.split("/")[1] || "IDR";

  const verdictStyle =
    verdict === "BUY_SETUP"
      ? "border-emerald-500/45 bg-emerald-500/10 text-emerald-300"
      : verdict === "AVOID"
      ? "border-rose-500/45 bg-rose-500/10 text-rose-300"
      : "border-amber-500/45 bg-amber-500/10 text-amber-200";

  const handleCopyChecklist = async () => {
    const text = [
      `CHECKLIST EKSEKUSI MANUAL AGENT TIO — ${analysis.symbol} (${analysis.exchange.toUpperCase()} ${analysis.timeframe})`,
      `Status: ${action_label} (Skor Kesiapan: ${readiness_score}/100, Regime: ${analysis.regime})`,
      `Strategi Referensi: ${trade_plan.strategy_recommended}`,
      `Entry Referensi: ${formatPrice(trade_plan.entry_price, analysis.symbol)} (Zona: ${formatPrice(
        trade_plan.entry_zone_low,
        analysis.symbol
      )} - ${formatPrice(trade_plan.entry_zone_high, analysis.symbol)})`,
      `Stop Loss / Invalidasi: ${formatPrice(trade_plan.invalidation_price, analysis.symbol)} (-${
        trade_plan.stop_distance_pct
      }%)`,
      `Target Profit 1: ${formatPrice(trade_plan.target_price_1, analysis.symbol)} (+${
        trade_plan.target_1_pct
      }%) | TP 2: ${formatPrice(trade_plan.target_price_2, analysis.symbol)}`,
      `Risk:Reward: 1 : ${trade_plan.risk_reward_ratio}`,
      `Saran Ukuran (${trade_plan.risk_per_trade_pct}% risiko): ${formatCoin(
        trade_plan.suggested_quantity,
        analysis.symbol
      )} (~${formatCurrency(trade_plan.suggested_notional_quote, quoteAsset, {
        compact: true,
        trimZeros: true,
      })})`,
      `Catatan: Eksekusi dilakukan manual oleh pengguna di aplikasi ${analysis.exchange.toUpperCase()}.`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on non-HTTPS contexts
    }
  };

  const demoHref = `/demo?exchange=${encodeURIComponent(analysis.exchange)}&symbol=${encodeURIComponent(
    analysis.symbol
  )}&entry=${trade_plan.entry_price}&sl=${trade_plan.invalidation_price}&tp=${
    trade_plan.target_price_1
  }&qty=${trade_plan.suggested_quantity}`;

  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5">
      {/* Header Verdict + Readiness Score */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-3 py-0.5 text-xs font-bold ${verdictStyle}`}>
              {action_label}
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
              {trade_plan.is_closed_candle_confirmed
                ? "Terkonfirmasi Candle Close"
                : "Rencana Referensi Live"}
            </span>
          </div>
          <h2 className="text-base font-semibold text-white">
            Analisis Kuantitatif & Rekomendasi Open Posisi Realtime — {analysis.symbol} (
            {analysis.timeframe})
          </h2>
          <p className="text-xs text-slate-400">
            Seluruh level harga & ukuran risiko dihitung oleh kode Python (bukan tebakan LLM);
            Gemini AI membantu merangkum & memandu eksekusi manual.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-[11px] text-slate-400">Skor Kesiapan Setup</div>
            <div className="text-xl font-bold text-white">
              {readiness_score} <span className="text-xs font-normal text-slate-400">/ 100</span>
            </div>
            <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full ${
                  readiness_score >= 75
                    ? "bg-emerald-500"
                    : readiness_score >= 50
                    ? "bg-amber-400"
                    : "bg-rose-500"
                }`}
                style={{ width: `${readiness_score}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onRefreshLlm}
            disabled={loadingLlm}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 ${loadingLlm ? "animate-spin" : ""}`} />
            {loadingLlm ? "Menganalisa..." : "Analisa AI (Gemini)"}
          </button>
        </div>
      </div>

      {/* Main 2-column Grid: Trade Plan + Gemini Guide */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Quantitative Trade Plan */}
        <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Rencana Open Posisi (Angka Terverifikasi)
            </div>
            <span className="text-[11px] text-emerald-400">{trade_plan.strategy_recommended}</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                Entry Referensi <InfoTooltip termKey="entry_price" />
              </div>
              <div
                className="mt-0.5 text-sm font-bold text-sky-300 tabular-nums"
                title={formatPrice(trade_plan.entry_price, analysis.symbol)}
              >
                {formatPrice(trade_plan.entry_price, analysis.symbol, { compact: true })}
              </div>
              <div
                className="text-[10px] text-slate-400 tabular-nums"
                title={`${formatPrice(trade_plan.entry_zone_low, analysis.symbol)} – ${formatPrice(
                  trade_plan.entry_zone_high,
                  analysis.symbol
                )}`}
              >
                Zona: {formatPrice(trade_plan.entry_zone_low, analysis.symbol, { compact: true })} –{" "}
                {formatPrice(trade_plan.entry_zone_high, analysis.symbol, { compact: true })}
              </div>
            </div>

            <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-2.5">
              <div className="text-rose-300">
                Stop Loss / Invalidasi <InfoTooltip termKey="invalidation_sl" />
              </div>
              <div
                className="mt-0.5 text-sm font-bold text-rose-300 tabular-nums"
                title={formatPrice(trade_plan.invalidation_price, analysis.symbol)}
              >
                {formatPrice(trade_plan.invalidation_price, analysis.symbol, { compact: true })}
              </div>
              <div className="text-[10px] text-rose-200/80">
                Jarak risiko: -{trade_plan.stop_distance_pct}%
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2.5">
              <div className="text-emerald-300">
                Target TP 1 / TP 2 <InfoTooltip termKey="target_tp" align="right" />
              </div>
              <div
                className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums"
                title={formatPrice(trade_plan.target_price_1, analysis.symbol)}
              >
                {formatPrice(trade_plan.target_price_1, analysis.symbol, { compact: true })}
              </div>
              <div
                className="text-[10px] text-emerald-200/80 tabular-nums"
                title={formatPrice(trade_plan.target_price_2, analysis.symbol)}
              >
                +{trade_plan.target_1_pct}% • TP2:{" "}
                {formatPrice(trade_plan.target_price_2, analysis.symbol, { compact: true })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                Saran Ukuran ({trade_plan.risk_per_trade_pct}%) <InfoTooltip termKey="position_sizing" />
              </div>
              <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                {formatCoin(trade_plan.suggested_quantity, analysis.symbol)}
              </div>
              <div
                className="text-[10px] text-slate-400 tabular-nums"
                title={formatCurrency(trade_plan.suggested_notional_quote, quoteAsset)}
              >
                Nilai:{" "}
                {formatCurrency(trade_plan.suggested_notional_quote, quoteAsset, {
                  compact: true,
                  trimZeros: true,
                })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                Risk : Reward <InfoTooltip termKey="risk_reward" />
              </div>
              <div className="mt-0.5 text-sm font-semibold text-white">
                1 : {trade_plan.risk_reward_ratio.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400">
                Alokasi modal: {trade_plan.suggested_allocation_pct}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                Risiko Maks & Biaya <InfoTooltip termKey="fee_tax_id" align="right" />
              </div>
              <div
                className="mt-0.5 text-sm font-semibold text-amber-300 tabular-nums"
                title={formatCurrency(trade_plan.max_loss_quote, quoteAsset)}
              >
                {formatCurrency(trade_plan.max_loss_quote, quoteAsset, { compact: true })}
              </div>
              <div
                className="text-[10px] text-slate-400 tabular-nums"
                title={formatCurrency(trade_plan.estimated_fee_tax_quote, quoteAsset)}
              >
                Est. fee+pajak/sisi:{" "}
                {formatCurrency(trade_plan.estimated_fee_tax_quote, quoteAsset, {
                  compact: true,
                })}
              </div>
            </div>
          </div>

          {waiting_conditions.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-amber-300" />
                Syarat yang Masih Ditunggu Sebelum Entry:
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {waiting_conditions.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {trade_plan.warnings.length > 0 && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200 space-y-1">
              {trade_plan.warnings.map((w, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={demoHref}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              Uji Plan Ini di Demo Trading
            </Link>
            <button
              type="button"
              onClick={handleCopyChecklist}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Checklist Tersalin!" : "Salin Checklist Order"}
            </button>
          </div>
        </div>

        {/* Right: Gemini AI Explanation & Manual Execution Guide */}
        <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
              <Bot className="h-4 w-4" />
              Pendampingan & Penjelasan Agent Tio
            </div>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
              {llm_explanation.used_llm
                ? `Gemini AI (${llm_explanation.model_name})`
                : "Mode Deterministik"}
            </span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg bg-slate-900/90 p-3">
              <div className="font-semibold text-white mb-0.5">Ringkasan Eksekutif</div>
              <p className="text-slate-300 leading-relaxed">{llm_explanation.ringkasan_eksekutif}</p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-900/70 p-2.5">
                <div className="font-semibold text-emerald-300 mb-0.5">Skenario Entry</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {llm_explanation.skenario_entry}
                </p>
              </div>
              <div className="rounded-lg bg-slate-900/70 p-2.5">
                <div className="font-semibold text-rose-300 mb-0.5">Skenario Batal & Risiko</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {llm_explanation.skenario_batal_risiko}
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-slate-900/70 p-2.5">
              <div className="font-semibold text-slate-200 mb-1">Kenapa Keputusan Ini?</div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {llm_explanation.kenapa_keputusan_ini}
              </p>
            </div>

            <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-2.5">
              <div className="font-semibold text-sky-300 mb-1">
                Panduan Eksekusi Manual Anda:
              </div>
              <ol className="list-decimal pl-4 text-[11px] text-slate-200 space-y-1">
                {llm_explanation.langkah_eksekusi_manual.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>

      {/* 5 Quantitative Layers Checklist */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {layers.map((layer) => (
          <div
            key={layer.layer}
            className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-white">{layer.title}</span>
              {layer.status === "PASS" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : layer.status === "FAIL" ? (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : (
                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
            </div>
            <div className="text-[10px] font-medium text-slate-400">
              Skor {layer.score}/{layer.max_score} • {layer.status}
            </div>
            <p className="text-[11px] text-slate-300 leading-snug">{layer.summary}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
