"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BookOpen, Compass, FileText, ShieldAlert } from "lucide-react";

const NAV = [
  { href: "/", label: "Overview", icon: Activity },
  { href: "/signals", label: "Sinyal & Anomali", icon: ShieldAlert },
  { href: "/strategies", label: "Strategi & Backtest", icon: Compass },
  { href: "/journal", label: "Jurnal Manual", icon: BookOpen },
  { href: "/brief", label: "Brief, Berita & Health", icon: FileText },
];

export function NavBar() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 font-bold">
            T
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Agent Tio</div>
            <div className="text-[11px] text-slate-400">
              Decision-Support • Indodax & Tokocrypto (Manual Execution)
            </div>
          </div>
        </div>
        <nav className="flex flex-wrap items-center gap-1.5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-slate-300 hover:bg-slate-800/80"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
