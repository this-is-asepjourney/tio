"use client";

import { AlertTriangle, Bot, CheckCircle2, Lock, ShieldAlert, Sparkles } from "lucide-react";
import type {
  DemoDisplayCurrency,
  DemoTicketReviewResponse,
  RealtimeAnalysisResponse,
} from "@/lib/api";
import { formatCurrency, formatPrice } from "@/lib/format";

interface Props {
  analysis: RealtimeAnalysisResponse | null;
  ticketReview: DemoTicketReviewResponse | null;
  loadingAnalysis: boolean;
  loadingReview: boolean;
  usdtIdrRate: number;
  displayCurrency: DemoDisplayCurrency;
  onRefreshAi: () => void;
  onApplyToTicket: () => void;
}

export function DemoAiAssistantPanel({
  analysis,
  ticketReview,
  loadingAnalysis,
  loadingReview,
  usdtIdrRate,
  displayCurrency,
  onRefreshAi,
  onApplyToTicket,
}: Props) {
  const fmtPlanPrice = (val: number | null | undefined, symbol: string) => {
    if (val === null || val === undefined) return "-";
    const baseStr = formatPrice(val, symbol, { compact: true });
    if (displayCurrency !== "DUAL") return baseStr;
    const isIdr = symbol.toUpperCase().endsWith("/IDR");
    const alt = isIdr
      ? formatCurrency(val / usdtIdrRate, "USD", { compact: true, trimZeros: true })
      : formatCurrency(val * usdtIdrRate, "IDR", { compact: true, trimZeros: true });
    return `${baseStr} (${alt})`;
  };

  return (
    <div className="space-y-4">
      {/* Live Market AI Analysis */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Analisa & Asisten AI (Gemini Co-Pilot)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {analysis && (
              <button
                type="button"
                onClick={onApplyToTicket}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/90 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
              >
                Isi ke Order Ticket
              </button>
            )}
            <button
              type="button"
              onClick={onRefreshAi}
              disabled={loadingAnalysis}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Sparkles className={`h-3 w-3 ${loadingAnalysis ? "animate-spin" : ""}`} />
              {loadingAnalysis ? "Analisa..." : "Analisa AI"}
            </button>
          </div>
        </div>

        {!analysis ? (
          <div className="text-xs text-slate-400">
            Memuat analisa kuantitatif & Gemini AI untuk pair aktif...
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  analysis.verdict === "BUY_SETUP"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : analysis.verdict === "AVOID"
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                }`}
              >
                {analysis.action_label}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
                Skor {analysis.readiness_score}/100
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                {analysis.regime}
              </span>
              {analysis.trade_plan.ma200_locked && (
                <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[10px] text-purple-200">
                  <Lock className="h-3 w-3" />
                  Di bawah MA 200 ({analysis.trade_plan.distance_to_ma200_pct}%)
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded-lg bg-slate-950/75 p-2">
                <div className="text-slate-400">Entry Saran</div>
                <div className="font-semibold text-sky-300 tabular-nums">
                  {fmtPlanPrice(analysis.trade_plan.entry_price, analysis.symbol)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/75 p-2">
                <div className="text-slate-400">SL (2x ATR)</div>
                <div className="font-semibold text-rose-300 tabular-nums">
                  {fmtPlanPrice(analysis.trade_plan.invalidation_price, analysis.symbol)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/75 p-2">
                <div className="text-slate-400">TP 1 (R:R 1:{analysis.trade_plan.risk_reward_ratio})</div>
                <div className="font-semibold text-emerald-300 tabular-nums">
                  {fmtPlanPrice(analysis.trade_plan.target_price_1, analysis.symbol)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/75 p-2">
                <div className="text-slate-400">Break-Even</div>
                <div className="font-semibold text-amber-300 tabular-nums">
                  {fmtPlanPrice(analysis.trade_plan.break_even_price, analysis.symbol)}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-950/80 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span className="font-semibold text-slate-200">Ringkasan AI</span>
                <span>
                  {analysis.llm_explanation.used_llm
                    ? analysis.llm_explanation.model_name
                    : "Mode Deterministik"}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {analysis.llm_explanation.ringkasan_eksekutif}
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {analysis.llm_explanation.kenapa_keputusan_ini}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Order Ticket AI Audit Result */}
      {(loadingReview || ticketReview) && (
        <section className="rounded-xl border border-sky-500/35 bg-sky-500/5 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sky-200 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              Hasil Audit Order Ticket oleh AI
            </div>
            {ticketReview && (
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-slate-900 px-2 py-0.5 font-bold text-white">
                  Grade {ticketReview.grade}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                    ticketReview.verdict === "LAYAK_UJI"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : ticketReview.verdict === "RISIKO_TINGGI"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-amber-500/20 text-amber-200"
                  }`}
                >
                  {ticketReview.verdict}
                </span>
              </div>
            )}
          </div>

          {loadingReview ? (
            <div className="text-[11px] text-slate-300">
              Sedang mengevaluasi ukuran posisi, rasio R:R, Break-Even, dan kondisi pasar...
            </div>
          ) : (
            ticketReview && (
              <div className="space-y-2 text-[11px]">
                <p className="text-slate-200 leading-relaxed">{ticketReview.ringkasan}</p>

                {ticketReview.catatan_positif.length > 0 && (
                  <div className="space-y-1 text-emerald-300">
                    {ticketReview.catatan_positif.map((item, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {ticketReview.peringatan_risiko.length > 0 && (
                  <div className="space-y-1 text-rose-300">
                    {ticketReview.peringatan_risiko.map((item, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {ticketReview.saran_perbaikan.length > 0 && (
                  <div className="space-y-1 text-amber-200">
                    {ticketReview.saran_perbaikan.map((item, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
}
