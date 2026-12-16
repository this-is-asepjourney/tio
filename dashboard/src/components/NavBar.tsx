"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Compass,
  FileText,
  GraduationCap,
  PlayCircle,
  ShieldAlert,
} from "lucide-react";
import { apiFetch, type DemoSummary, type HealthResponse } from "@/lib/api";

const NAV = [
  { href: "/", label: "Overview", icon: Activity },
  { href: "/demo", label: "Demo Trading", icon: PlayCircle, badge: "SIMULASI" },
  { href: "/signals", label: "Sinyal", icon: ShieldAlert },
  { href: "/strategies", label: "Strategi & Backtest", icon: Compass },
  { href: "/journal", label: "Jurnal", icon: BookOpen },
  { href: "/learn", label: "Kamus & Belajar", icon: GraduationCap },
  { href: "/brief", label: "Brief & Health", icon: FileText },
];

export function NavBar() {
  const pathname = usePathname();
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [demoOpenCount, setDemoOpenCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const pollStatus = async () => {
      try {
        const [h, d] = await Promise.all([
          apiFetch<HealthResponse>("/api/health"),
          apiFetch<DemoSummary>("/api/demo/summary"),
        ]);
        if (!active) return;
        setApiOnline(h.status === "ok");
        setDemoOpenCount(d.open_positions_count ?? 0);
      } catch {
        if (!active) return;
        setApiOnline(false);
      }
    };
    void pollStatus();
    const timer = window.setInterval(() => {
      void pollStatus();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pathname]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30 group-hover:bg-emerald-500/30 transition">
            T
          </div>
          <div>
            <div className="text-sm font-semibold text-white group-hover:text-emerald-300 transition">
              Agent Tio
            </div>
            <div className="text-[11px] text-slate-400">
              Decision-Support • Indodax & Tokocrypto (Manual Execution)
            </div>
          </div>
        </Link>

        <nav className="flex flex-wrap items-center gap-1.5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            const badgeText =
              item.href === "/demo" && demoOpenCount > 0
                ? `${demoOpenCount} OPEN`
                : item.badge;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm"
                    : "text-slate-300 hover:bg-slate-800/80 border border-transparent"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {badgeText && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      item.href === "/demo" && demoOpenCount > 0
                        ? "bg-sky-500/25 text-sky-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {badgeText}
                  </span>
                )}
              </Link>
            );
          })}

          <Link
            href="/brief"
            title={apiOnline ? "Backend API aktif" : "Cek status backend & collector"}
            className={`ml-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
              apiOnline === true
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : apiOnline === false
                ? "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                : "border-slate-700 bg-slate-900 text-slate-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                apiOnline === true
                  ? "bg-emerald-400 animate-pulse"
                  : apiOnline === false
                  ? "bg-rose-400"
                  : "bg-slate-500"
              }`}
            />
            {apiOnline === true ? "API Live" : apiOnline === false ? "API Offline" : "Checking..."}
          </Link>
        </nav>
      </div>
    </header>
  );
}
