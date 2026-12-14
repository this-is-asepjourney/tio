"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HelpCircle, X } from "lucide-react";
import { GLOSSARY_MAP } from "@/lib/glossary";

interface Props {
  termKey: string;
  align?: "left" | "right";
}

export function InfoTooltip({ termKey, align = "left" }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const term = GLOSSARY_MAP[termKey];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  if (!term) return null;

  return (
    <div ref={ref} className="relative inline-flex items-center align-middle">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Penjelasan ${term.title}`}
        title={term.short}
        className="ml-1 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-emerald-300 focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          className={`absolute top-6 z-50 w-72 sm:w-80 rounded-xl border border-slate-700 bg-slate-950 p-3.5 text-left shadow-2xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                {term.category}
              </div>
              <div className="text-xs font-semibold text-white">{term.title}</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-300">{term.explanation}</p>
          <div className="mt-2 rounded-lg bg-slate-900/90 p-2 text-[11px] text-slate-300">
            <span className="font-semibold text-sky-300">Contoh: </span>
            {term.example}
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
            <span className="truncate pr-2">{term.tioUsage}</span>
            <Link
              href={`/learn#${term.key}`}
              onClick={() => setOpen(false)}
              className="shrink-0 font-semibold text-emerald-400 hover:underline"
            >
              Detail →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
