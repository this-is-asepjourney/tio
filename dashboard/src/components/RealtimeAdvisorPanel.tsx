"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  MessageSquare,
  PlayCircle,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  apiFetch,
  type AdvisorAskResponse,
  type DemoOpenResponse,
  type RealtimeAnalysisResponse,
} from "@/lib/api";
import { formatCoin, formatCurrency, formatPrice } from "@/lib/format";

interface Props {
  analysis: RealtimeAnalysisResponse | null;
  loadingLlm: boolean;
  equityDefaultIdr?: number;
  onRefreshLlm: () => void;
  onActionDone?: () => void;
}

const STARTER_QUESTIONS = [
  "Kenapa sekarang disarankan menunggu atau entry?",
  "Berapa harga balik modal setelah fee & pajak?",
  "Jelaskan posisi MA 200 & risiko posisi saat ini",
];

export function RealtimeAdvisorPanel({
  analysis,
  loadingLlm,
  equityDefaultIdr = 100_000_000,
  onRefreshLlm,
  onActionDone,
}: Props) {
  const [riskPct, setRiskPct] = useState<number>(0.75);
  const [customEquityIdr, setCustomEquityIdr] = useState<number>(equityDefaultIdr);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);

  // Inline Demo & Real Journal actions
  const [actionBusy, setActionBusy] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [showJournalForm, setShowJournalForm] = useState(false);
  const [actualFillPrice, setActualFillPrice] = useState("");
  const [journalNotes, setJournalNotes] = useState("");

  // Tanya Agent Tio Q&A
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [qaReply, setQaReply] = useState<AdvisorAskResponse | null>(null);

  useEffect(() => {
    setCustomEquityIdr(equityDefaultIdr);
  }, [equityDefaultIdr]);

  useEffect(() => {
    if (analysis) {
      setActualFillPrice(String(analysis.trade_plan.entry_price));
      setCheckedItems({});
      setQaReply(null);
      setActionNotice(null);
    }
  }, [analysis?.symbol, analysis?.timeframe, analysis?.exchange]);

  // Interactive Stage 2 Position Sizing calculator
  const liveSizing = useMemo(() => {
    if (!analysis) {
      return { qty: 0, notional: 0, maxLoss: 0, estFeeTax: 0 };
    }
    const plan = analysis.trade_plan;
    const isIdr = analysis.symbol.endsWith("/IDR");
    const equityQuote = isIdr ? customEquityIdr : customEquityIdr / 16200;
    const riskAmountQuote = equityQuote * (riskPct / 100.0);
    const stopDist = Math.abs(plan.entry_price - plan.invalidation_price);
    const qty = stopDist > 0 ? riskAmountQuote / stopDist : plan.suggested_quantity;
    const notional = qty * plan.entry_price;
    const feeRate = analysis.exchange === "indodax" ? 0.003 : 0.001;
    const estFeeTax = notional * (feeRate + 0.0021);
    const maxLoss = riskAmountQuote + estFeeTax * 2;
    return {
      qty: Number(qty.toFixed(6)),
      notional: Number(notional.toFixed(2)),
      maxLoss: Number(maxLoss.toFixed(2)),
      estFeeTax: Number(estFeeTax.toFixed(2)),
    };
  }, [analysis, customEquityIdr, riskPct]);

  if (!analysis) return null;

  const {
    verdict,
    action_label,
    readiness_score,
    layers,
    waiting_conditions,
    trade_plan,
    stages,
    llm_explanation,
  } = analysis;
  const quoteAsset = analysis.symbol.split("/")[1] || "IDR";
  const checklist = stages?.stage_3_execution.checklist || [
    `Skor kesiapan >= 75 (saat ini ${readiness_score}/100)`,
    `Ukuran posisi sesuai risiko ${riskPct}% (${formatCoin(liveSizing.qty, analysis.symbol)})`,
    `Stop Loss wajib di ${formatPrice(trade_plan.invalidation_price, analysis.symbol, { compact: true })}`,
    `Target di atas Break-Even (${formatPrice(
      trade_plan.break_even_price ?? trade_plan.entry_price,
      analysis.symbol,
      { compact: true }
    )})`,
  ];

  const verdictStyle =
    verdict === "BUY_SETUP"
      ? "border-emerald-500/45 bg-emerald-500/10 text-emerald-300"
      : verdict === "AVOID"
      ? "border-rose-500/45 bg-rose-500/10 text-rose-300"
      : "border-amber-500/45 bg-amber-500/10 text-amber-200";

  const handleCopyChecklist = async () => {
    const text = [
      `CHECKLIST EKSEKUSI MANUAL AGENT TIO — ${analysis.symbol} (${analysis.exchange.toUpperCase()} ${analysis.timeframe})`,
      `1. FILTER KONDISI: ${action_label} | Skor ${readiness_score}/100 | Regime ${analysis.regime}`,
      `2. RENCANA (${trade_plan.strategy_recommended}):`,
      `   • Entry Referensi: ${formatPrice(trade_plan.entry_price, analysis.symbol)} (Zona: ${formatPrice(
        trade_plan.entry_zone_low,
        analysis.symbol
      )} - ${formatPrice(trade_plan.entry_zone_high, analysis.symbol)})`,
      `   • Stop Loss (Invalidasi): ${formatPrice(
        trade_plan.invalidation_price,
        analysis.symbol
      )} (-${trade_plan.stop_distance_pct}%)`,
      `   • Break-Even (setelah fee+pajak ${trade_plan.round_trip_cost_pct ?? 1.02}%): ${formatPrice(
        trade_plan.break_even_price,
        analysis.symbol
      )}`,
      `   • Target TP 1: ${formatPrice(trade_plan.target_price_1, analysis.symbol)} (+${
        trade_plan.target_1_pct
      }%) | TP 2: ${formatPrice(trade_plan.target_price_2, analysis.symbol)}`,
      `   • Risk:Reward: 1 : ${trade_plan.risk_reward_ratio}`,
      `3. UKURAN POSISI (${riskPct}% risiko): ${formatCoin(
        liveSizing.qty,
        analysis.symbol
      )} (~${formatCurrency(liveSizing.notional, quoteAsset, {
        compact: true,
        trimZeros: true,
      })})`,
      `   • Maks Risiko (1R): ${formatCurrency(liveSizing.maxLoss, quoteAsset, {
        compact: true,
        trimZeros: true,
      })}`,
      `Catatan: Eksekusi dilakukan manual oleh pengguna di aplikasi ${analysis.exchange.toUpperCase()}.`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleQuickDemoOpen = async () => {
    try {
      setActionBusy(true);
      setActionNotice(null);
      const res = await apiFetch<DemoOpenResponse>("/api/demo/open", {
        method: "POST",
        body: JSON.stringify({
          exchange: analysis.exchange,
          symbol: analysis.symbol,
          side: "BUY",
          entry_price: trade_plan.entry_price,
          quantity: liveSizing.qty,
          risk_pct: riskPct,
          invalidation_price: trade_plan.invalidation_price,
          target_price: trade_plan.target_price_1,
          notes: `Latihan dari Overview (${verdict}, Skor ${readiness_score}/100)`,
        }),
      });
      setActionNotice(
        `Berhasil membuka posisi Demo #${res.trade.id} (${res.trade.symbol}, Qty ${formatCoin(
          res.trade.quantity,
          res.trade.symbol
        )})! Cek detail di menu Demo Trading.`
      );
      onActionDone?.();
    } catch (e) {
      setActionNotice(e instanceof Error ? e.message : "Gagal membuka posisi demo.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveRealJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setActionBusy(true);
      setActionNotice(null);
      await apiFetch("/api/journal/trades", {
        method: "POST",
        body: JSON.stringify({
          exchange: analysis.exchange,
          symbol: analysis.symbol,
          side: "BUY",
          entry_price: Number(actualFillPrice) || trade_plan.entry_price,
          quantity: liveSizing.qty,
          invalidation_price: trade_plan.invalidation_price,
          target_price: trade_plan.target_price_1,
          is_demo: false,
          notes:
            journalNotes ||
            `Eksekusi manual mengikuti plan ${trade_plan.strategy_recommended} (Skor ${readiness_score}/100)`,
        }),
      });
      setShowJournalForm(false);
      setJournalNotes("");
      setActionNotice(
        `Transaksi manual ${analysis.symbol} tersimpan ke Jurnal Real! Pantau PnL & drawdown di tab Jurnal.`
      );
      onActionDone?.();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : "Gagal menyimpan ke jurnal.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleAsk = async (qText: string) => {
    const trimmed = qText.trim();
    if (trimmed.length < 3) return;
    try {
      setAsking(true);
      setQuestion(trimmed);
      const res = await apiFetch<AdvisorAskResponse>("/api/analysis/ask", {
        method: "POST",
        body: JSON.stringify({
          exchange: analysis.exchange,
          symbol: analysis.symbol,
          timeframe: analysis.timeframe,
          question: trimmed,
          live: false,
        }),
      });
      setQaReply(res);
    } catch (err) {
      setQaReply({
        answer: err instanceof Error ? err.message : "Gagal memproses pertanyaan.",
        key_numbers_used: [],
        caution_note: "Pastikan backend berjalan normal.",
        used_llm: false,
        model_name: "error",
      });
    } finally {
      setAsking(false);
    }
  };

  const demoHref = `/demo?exchange=${encodeURIComponent(analysis.exchange)}&symbol=${encodeURIComponent(
    analysis.symbol
  )}&entry=${trade_plan.entry_price}&sl=${trade_plan.invalidation_price}&tp=${
    trade_plan.target_price_1
  }&qty=${liveSizing.qty}`;

  const stage1Status = stages?.stage_1_filter.status ?? (verdict === "BUY_SETUP" ? "READY" : "LOCKED_WAIT");

  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5">
      {/* Header Verdict + 3-Stage Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-3 py-0.5 text-xs font-bold ${verdictStyle}`}>
              {action_label}
            </span>
            {trade_plan.ma200_locked && (
              <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/40 bg-purple-500/15 px-2.5 py-0.5 text-[11px] font-medium text-purple-200">
                <Lock className="h-3 w-3" />
                Kunci Anti-FOMO MA 200 ({trade_plan.distance_to_ma200_pct}%)
              </span>
            )}
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
              {trade_plan.is_closed_candle_confirmed
                ? "Terkonfirmasi Candle Close"
                : "Rencana Referensi Live"}
            </span>
          </div>
          <h2 className="text-base font-semibold text-white">
            Co-Pilot 3 Tahap: Analisa Kuantitatif & Eksekusi Manual — {analysis.symbol} (
            {analysis.timeframe})
          </h2>
          <p className="text-xs text-slate-400">
            Alur terpandu: <strong className="text-slate-200">1. Filter Kondisi</strong> →{" "}
            <strong className="text-slate-200">2. Perencanaan Risiko</strong> →{" "}
            <strong className="text-slate-200">3. Latihan & Eksekusi Manual</strong>.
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

      {/* 3-Stage Status Bar */}
      <div className="grid gap-3 md:grid-cols-3 text-xs">
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-white">Tahap 1 • Filter Kondisi</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {stage1Status === "READY"
                ? "Lolos tren MA 200 & konfirmasi strategi"
                : stage1Status === "BLOCKED"
                ? "Diblokir demi proteksi modal"
                : "Menahan FOMO — tunggu konfirmasi valid"}
            </div>
          </div>
          <span
            className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${
              stage1Status === "READY"
                ? "bg-emerald-500/20 text-emerald-300"
                : stage1Status === "BLOCKED"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {stage1Status === "READY" ? "SIAP" : stage1Status === "BLOCKED" ? "BLOKIR" : "TUNGGU"}
          </span>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-white">Tahap 2 • Perencanaan Risiko</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              SL 2x ATR, TP1/TP2, Break-Even +{trade_plan.round_trip_cost_pct ?? 1.02}%
            </div>
          </div>
          <span className="shrink-0 rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
            TERHITUNG
          </span>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-white">Tahap 3 • Latihan & Eksekusi</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {verdict === "BUY_SETUP"
                ? "Siap uji Demo atau eksekusi manual"
                : "Disarankan uji di Demo Trading dulu"}
            </div>
          </div>
          <span className="shrink-0 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
            {verdict === "BUY_SETUP" ? "SIAP AKSI" : "MODE DEMO"}
          </span>
        </div>
      </div>

      {/* Main 2-column Co-Pilot Grid */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Interactive Stage 2 Risk Planner + Stage 3 Execution Actions */}
        <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Tahap 2 — Perencanaan Risiko Interaktif
            </div>
            <span className="text-[11px] text-emerald-400">{trade_plan.strategy_recommended}</span>
          </div>

          {/* Interactive Risk & Capital Controls */}
          <div className="grid gap-2.5 sm:grid-cols-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs">
            <div>
              <label className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                <span>
                  Modal Referensi (IDR) <InfoTooltip termKey="position_sizing" />
                </span>
                <span className="text-slate-300 font-medium tabular-nums">
                  {formatCurrency(customEquityIdr, "IDR", { compact: true, trimZeros: true })}
                </span>
              </label>
              <input
                type="number"
                value={customEquityIdr}
                onChange={(e) => setCustomEquityIdr(Math.max(100_000, Number(e.target.value) || 0))}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
              />
            </div>
            <div>
              <div className="text-[10px] text-slate-400 mb-1">Batas Risiko / Transaksi</div>
              <div className="grid grid-cols-3 gap-1">
                {[0.5, 0.75, 1.0].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRiskPct(r)}
                    className={`rounded border py-1 text-[11px] font-semibold ${
                      riskPct === r
                        ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                        : "border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    {r}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Trade Plan Price Levels */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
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
                Stop Loss (2x ATR) <InfoTooltip termKey="invalidation_sl" />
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
                Saran Ukuran ({riskPct}%) <InfoTooltip termKey="position_sizing" />
              </div>
              <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                {formatCoin(liveSizing.qty, analysis.symbol)}
              </div>
              <div
                className="text-[10px] text-slate-400 tabular-nums"
                title={formatCurrency(liveSizing.notional, quoteAsset)}
              >
                Nilai:{" "}
                {formatCurrency(liveSizing.notional, quoteAsset, {
                  compact: true,
                  trimZeros: true,
                })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                Break-Even (Net) <InfoTooltip termKey="fee_tax_id" />
              </div>
              <div
                className="mt-0.5 text-sm font-semibold text-amber-300 tabular-nums"
                title={formatPrice(trade_plan.break_even_price, analysis.symbol)}
              >
                {formatPrice(trade_plan.break_even_price, analysis.symbol, { compact: true })}
              </div>
              <div className="text-[10px] text-slate-400 tabular-nums">
                Biaya bolak-balik: +{trade_plan.round_trip_cost_pct ?? 1.02}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">
                R:R & Maks Rugi (1R) <InfoTooltip termKey="risk_reward" align="right" />
              </div>
              <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                1 : {trade_plan.risk_reward_ratio.toFixed(2)}
              </div>
              <div
                className="text-[10px] text-rose-300 tabular-nums"
                title={`Maks rugi: ${formatCurrency(
                  liveSizing.maxLoss,
                  quoteAsset
                )} | Fee+pajak/sisi: ${formatCurrency(liveSizing.estFeeTax, quoteAsset)}`}
              >
                Maks rugi:{" "}
                {formatCurrency(liveSizing.maxLoss, quoteAsset, { compact: true, trimZeros: true })}{" "}
                • Fee:{" "}
                {formatCurrency(liveSizing.estFeeTax, quoteAsset, { compact: true, trimZeros: true })}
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

          {/* Stage 3: Pre-Trade Discipline Checklist & Action Buttons */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Tahap 3 — Checklist Disiplin Sebelum Klik Order
            </div>
            <div className="space-y-1">
              {checklist.map((item, idx) => (
                <label
                  key={idx}
                  className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checkedItems[idx])}
                    onChange={(e) =>
                      setCheckedItems((prev) => ({ ...prev, [idx]: e.target.checked }))
                    }
                    className="mt-0.5 rounded border-slate-600 bg-slate-950 text-emerald-500"
                  />
                  <span>{item}</span>
                </label>
              ))}
            </div>
          </div>

          {actionNotice && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
              {actionNotice}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleQuickDemoOpen}
              disabled={actionBusy}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              1-Klik Open Demo
            </button>
            <Link
              href={demoHref}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              Buka di /demo
            </Link>
            <button
              type="button"
              onClick={handleCopyChecklist}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Tersalin!" : "Salin Plan"}
            </button>
            <button
              type="button"
              onClick={() => setShowJournalForm((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Catat Real ke Jurnal
            </button>
          </div>

          {showJournalForm && (
            <form
              onSubmit={handleSaveRealJournal}
              className="rounded-lg border border-sky-500/30 bg-slate-900 p-3 space-y-2 text-xs"
            >
              <div className="font-semibold text-sky-300">
                Catat Eksekusi Manual Anda di {analysis.exchange.toUpperCase()}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Harga Eksekusi Aktual
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={actualFillPrice}
                    onChange={(e) => setActualFillPrice(e.target.value)}
                    required
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Catatan Jurnal</label>
                  <input
                    placeholder="Order manual sesuai plan..."
                    value={journalNotes}
                    onChange={(e) => setJournalNotes(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Simpan Transaksi Nyata
              </button>
            </form>
          )}
        </div>

        {/* Right: Gemini AI Explanation + Tanya Agent Tio Q&A */}
        <div className="lg:col-span-6 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
                <Bot className="h-4 w-4" />
                Pendampingan Gemini AI & Panduan Manual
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
                <p className="text-slate-300 leading-relaxed">
                  {llm_explanation.ringkasan_eksekutif}
                </p>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-lg bg-slate-900/70 p-2.5">
                  <div className="font-semibold text-emerald-300 mb-0.5">
                    Skenario Tembus Atas (Entry)
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {llm_explanation.skenario_entry}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-900/70 p-2.5">
                  <div className="font-semibold text-rose-300 mb-0.5">
                    Skenario Batal (Jebol SL)
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {llm_explanation.skenario_batal_risiko}
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-slate-900/70 p-2.5">
                <div className="font-semibold text-slate-200 mb-0.5">Kenapa Keputusan Ini?</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {llm_explanation.kenapa_keputusan_ini}
                </p>
              </div>

              <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-2.5">
                <div className="font-semibold text-sky-300 mb-1">Langkah Eksekusi Manual:</div>
                <ol className="list-decimal pl-4 text-[11px] text-slate-200 space-y-1">
                  {llm_explanation.langkah_eksekusi_manual.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
          </div>

          {/* Interactive Tanya Agent Tio Q&A */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
              Tanya Agent Tio tentang Grafik Ini
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STARTER_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking}
                  onClick={() => void handleAsk(q)}
                  className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[10px] text-slate-300 hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAsk(question);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Tulis pertanyaan Anda tentang candle / indikator ini..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={asking || question.trim().length < 3}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Send className="h-3 w-3" />
                {asking ? "..." : "Tanya"}
              </button>
            </form>

            {qaReply && (
              <div className="rounded-lg border border-sky-500/30 bg-slate-950/90 p-2.5 text-[11px] space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Jawaban Agent Tio ({qaReply.used_llm ? qaReply.model_name : "Kode"})</span>
                </div>
                <p className="text-slate-200 leading-relaxed">{qaReply.answer}</p>
                <div className="text-[10px] text-amber-300/90">{qaReply.caution_note}</div>
              </div>
            )}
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
