"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, GraduationCap, PlayCircle, Search } from "lucide-react";
import { GLOSSARY_TERMS, type GlossaryCategory } from "@/lib/glossary";

const CATEGORIES: Array<"Semua" | GlossaryCategory> = [
  "Semua",
  "Regime & Tren",
  "Indikator Teknikal",
  "Manajemen Risiko",
  "Order & Eksekusi",
  "Backtest & Evaluasi",
];

const STEPS = [
  {
    step: "1. Cek Cuaca Pasar (Regime)",
    desc: "Jangan melawan arus. Pastikan apakah market sedang TRENDING_UP, SIDEWAYS, atau RISK_OFF.",
  },
  {
    step: "2. Tunggu Sinyal Candle Close",
    desc: "Sinyal hanya sah jika candle 15 menit sudah selesai dan likuiditas orderbook (spread/depth) aman.",
  },
  {
    step: "3. Tentukan Stop Loss Dulu",
    desc: "Sebelum memikirkan untung, tetapkan batas invalidasi agar kerugian maksimal tetap terkendali.",
  },
  {
    step: "4. Hitung Position Sizing (0,5–1%)",
    desc: "Gunakan kalkulator di Demo Trading agar satu kekalahan hanya mengurangi maks 0,5–1% modal.",
  },
  {
    step: "5. Catat & Evaluasi di Jurnal",
    desc: "Pantau slippage eksekusi, R-Multiple, dan bandingkan strategi dengan benchmark beli-dan-tahan BTC.",
  },
];

export default function LearnPage() {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<"Semua" | GlossaryCategory>("Semua");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY_TERMS.filter((t) => {
      const catMatch = activeCategory === "Semua" || t.category === activeCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.short.toLowerCase().includes(q) ||
        t.explanation.toLowerCase().includes(q)
      );
    });
  }, [query, activeCategory]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            <GraduationCap className="h-4 w-4" />
            Pusat Edukasi Pemula
          </div>
          <h1 className="mt-1 text-xl font-semibold text-white">
            Kamus Istilah Keuangan & Panduan Trading Agent Tio
          </h1>
          <p className="text-xs text-slate-400">
            Penjelasan sederhana tanpa jargon membingungkan — lengkap dengan contoh angka nyata dan
            cara Agent Tio menggunakannya.
          </p>
        </div>
        <Link
          href="/demo"
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          <PlayCircle className="h-4 w-4" />
          Langsung Praktik di Demo Trading
        </Link>
      </div>

      {/* 5-step beginner workflow */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <BookOpen className="h-4 w-4 text-sky-400" />
          5 Langkah Pengambilan Keputusan Aman (Untuk Pemula)
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((s) => (
            <div
              key={s.step}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-1"
            >
              <div className="text-xs font-semibold text-emerald-300">{s.step}</div>
              <p className="text-[11px] leading-relaxed text-slate-300">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Search & Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                activeCategory === cat
                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                  : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari istilah (misal: RSI, Stop Loss, Spread)..."
            className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Glossary Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {filtered.map((term) => (
          <article
            key={term.key}
            id={term.key}
            className="scroll-mt-24 rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">{term.title}</h2>
              <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-sky-300">
                {term.category}
              </span>
            </div>
            <div className="text-xs font-medium text-emerald-300">{term.short}</div>
            <p className="text-xs leading-relaxed text-slate-300">{term.explanation}</p>
            <div className="rounded-lg bg-slate-950/80 p-2.5 text-xs text-slate-300">
              <span className="font-semibold text-sky-300">Contoh nyata: </span>
              {term.example}
            </div>
            <div className="border-t border-slate-800 pt-2 text-[11px] text-slate-400">
              <strong className="text-slate-200">Di Agent Tio:</strong> {term.tioUsage}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
