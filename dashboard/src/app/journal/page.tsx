"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PlayCircle, Plus } from "lucide-react";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  apiFetch,
  type Asset,
  type JournalTrade,
  type PortfolioSummary,
} from "@/lib/api";
import {
  formatCoin,
  formatCurrency,
  formatPrice,
  parsePair,
  type NumericInputMode,
} from "@/lib/format";

function JournalInner() {
  const searchParams = useSearchParams();
  const paramSignalId = searchParams.get("signalId");
  const paramExchange = searchParams.get("exchange");
  const paramSymbol = searchParams.get("symbol");
  const paramEntry = searchParams.get("entry");
  const paramSl = searchParams.get("sl");
  const paramTp = searchParams.get("tp");
  const paramQty = searchParams.get("qty");

  const [trades, setTrades] = useState<JournalTrade[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [modeFilter, setModeFilter] = useState<"all" | "real" | "demo">("all");
  const [exchange, setExchange] = useState("indodax");
  const [symbol, setSymbol] = useState("BTC/IDR");
  const [entryPrice, setEntryPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [signalId, setSignalId] = useState("");
  const [invalidationPrice, setInvalidationPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [emotionsTag, setEmotionsTag] = useState("disiplin");
  const [notes, setNotes] = useState("");
  const [closingId, setClosingId] = useState<number | null>(null);
  const [exitPrice, setExitPrice] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const appliedParamRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const query =
        modeFilter === "real" ? "?is_demo=false" : modeFilter === "demo" ? "?is_demo=true" : "";
      const [tr, port, assetList] = await Promise.all([
        apiFetch<JournalTrade[]>(`/api/journal/trades${query}`),
        apiFetch<PortfolioSummary>("/api/portfolio/summary"),
        apiFetch<Asset[]>("/api/assets"),
      ]);
      setTrades(tr);
      setPortfolio(port);
      setAssets(assetList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data jurnal.");
    } finally {
      setLoading(false);
    }
  }, [modeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (appliedParamRef.current) return;
    if (!paramExchange && !paramSymbol && !paramEntry && !paramSignalId) return;
    appliedParamRef.current = true;
    if (paramExchange) setExchange(paramExchange);
    if (paramSymbol) setSymbol(paramSymbol);
    if (paramEntry) setEntryPrice(paramEntry);
    if (paramSl) setInvalidationPrice(paramSl);
    if (paramTp) setTargetPrice(paramTp);
    if (paramQty) setQuantity(paramQty);
    if (paramSignalId) {
      setSignalId(paramSignalId);
      setNotes(`Eksekusi manual mengikuti Sinyal #${paramSignalId}`);
    }
  }, [paramExchange, paramSymbol, paramEntry, paramSl, paramTp, paramQty, paramSignalId]);

  const exchangePairs = useMemo(() => {
    const filtered = assets.filter((a) => a.exchange.toLowerCase() === exchange.toLowerCase());
    return filtered.length > 0 ? filtered.map((a) => a.symbol) : ["BTC/IDR", "ETH/IDR", "SOL/IDR"];
  }, [assets, exchange]);

  const handleExchangeChange = (nextEx: string) => {
    setExchange(nextEx);
    const matches = assets.filter((a) => a.exchange.toLowerCase() === nextEx.toLowerCase());
    if (matches.length > 0 && !matches.some((m) => m.symbol === symbol)) {
      setSymbol(matches[0].symbol);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await apiFetch("/api/journal/trades", {
        method: "POST",
        body: JSON.stringify({
          exchange,
          symbol,
          side: "BUY",
          entry_price: Number(entryPrice),
          quantity: Number(quantity),
          signal_id: signalId ? Number(signalId) : null,
          invalidation_price: invalidationPrice ? Number(invalidationPrice) : null,
          target_price: targetPrice ? Number(targetPrice) : null,
          is_demo: false,
          emotions_tag: emotionsTag,
          notes,
        }),
      });
      setEntryPrice("");
      setQuantity("");
      setSignalId("");
      setInvalidationPrice("");
      setTargetPrice("");
      setNotes("");
      setNotice(`Transaksi manual ${symbol} (${exchange.toUpperCase()}) tersimpan ke Jurnal Real!`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan transaksi.");
    }
  };

  const handleCloseTrade = async (id: number) => {
    if (!exitPrice) return;
    try {
      setError(null);
      setNotice(null);
      await apiFetch(`/api/journal/trades/${id}/close`, {
        method: "POST",
        body: JSON.stringify({ exit_price: Number(exitPrice) }),
      });
      setClosingId(null);
      setExitPrice("");
      setNotice(`Posisi #${id} berhasil ditutup dan PnL bersih sudah dihitung.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menutup transaksi.");
    }
  };

  const { base: formBase, quote: formQuote } = parsePair(symbol);
  const priceInputMode: NumericInputMode = formQuote === "IDR" ? "IDR" : "USDT";
  const rate = portfolio?.usdt_idr_rate || 16200;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Jurnal Transaksi & Portofolio Manual</h1>
          <p className="text-xs text-slate-400">
            Catat order manual nyata untuk memantau selisih harga sinyal vs eksekusi (slippage),
            realized PnL setelah biaya/pajak, dan kepatuhan batas risiko.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { k: "all", label: "Semua" },
            { k: "real", label: "Jurnal Real" },
            { k: "demo", label: "Latihan Demo" },
          ].map((tab) => (
            <button
              key={tab.k}
              type="button"
              onClick={() => setModeFilter(tab.k as "all" | "real" | "demo")}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                modeFilter === tab.k
                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                  : "border-slate-800 bg-slate-900 text-slate-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
          <Link
            href="/demo"
            className="ml-1 inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
          >
            <PlayCircle className="h-3.5 w-3.5" />
            Simulator Demo
          </Link>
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

      {portfolio && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Total Ekuitas (Real)</div>
            <div
              className="text-base font-semibold text-white tabular-nums"
              title={`${formatCurrency(portfolio.total_equity_idr, "IDR")} • ${formatCurrency(
                portfolio.total_equity_idr / rate,
                "USD"
              )}`}
            >
              {formatCurrency(portfolio.total_equity_idr, "IDR", {
                compact: true,
                trimZeros: true,
              })}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Kas Tersedia</div>
            <div
              className="text-base font-semibold text-slate-200 tabular-nums"
              title={`${formatCurrency(portfolio.cash_idr, "IDR")} • ${formatCurrency(
                portfolio.cash_idr / rate,
                "USD"
              )}`}
            >
              {formatCurrency(portfolio.cash_idr, "IDR", {
                compact: true,
                trimZeros: true,
              })}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Peak Ekuitas</div>
            <div
              className="text-base font-semibold text-slate-200 tabular-nums"
              title={formatCurrency(portfolio.peak_equity_idr, "IDR")}
            >
              {formatCurrency(portfolio.peak_equity_idr, "IDR", {
                compact: true,
                trimZeros: true,
              })}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">
              Drawdown <InfoTooltip termKey="drawdown" align="right" />
            </div>
            <div className="text-base font-semibold text-amber-300 tabular-nums">
              {portfolio.drawdown_pct.toFixed(2)}%
            </div>
          </div>
        </div>
      )}

      {/* Form Catat Transaksi */}
      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
      >
        <div className="text-sm font-semibold text-white">
          Catat Transaksi Manual Nyata (otomatis hitung estimasi fee & pajak bila dikosongkan)
        </div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
          <select
            value={exchange}
            onChange={(e) => handleExchangeChange(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="indodax">Indodax</option>
            <option value="tokocrypto">Tokocrypto</option>
          </select>
          <select
            value={exchangePairs.includes(symbol) ? symbol : ""}
            onChange={(e) => {
              if (e.target.value) setSymbol(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            {exchangePairs.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <FormattedNumberInput
            mode={priceInputMode}
            unit={formQuote}
            placeholder="Harga Entry"
            value={entryPrice}
            onChange={setEntryPrice}
            required
            ariaLabel="Harga Entry"
          />
          <FormattedNumberInput
            mode="COIN"
            unit={formBase || "KOIN"}
            placeholder="Jumlah Koin"
            value={quantity}
            onChange={setQuantity}
            required
            ariaLabel="Jumlah Koin"
          />
          <FormattedNumberInput
            mode={priceInputMode}
            unit={formQuote}
            placeholder="Stop Loss"
            value={invalidationPrice}
            onChange={setInvalidationPrice}
            ariaLabel="Stop Loss (Invalidasi)"
          />
          <FormattedNumberInput
            mode={priceInputMode}
            unit={formQuote}
            placeholder="Target Profit"
            value={targetPrice}
            onChange={setTargetPrice}
            ariaLabel="Target Profit (TP)"
          />
          <input
            type="number"
            placeholder="Signal ID (opsional)"
            value={signalId}
            onChange={(e) => setSignalId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <select
            value={emotionsTag}
            onChange={(e) => setEmotionsTag(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            title="Tag kondisi psikologi saat eksekusi"
          >
            <option value="disiplin">Emosi: Disiplin</option>
            <option value="tenang">Emosi: Tenang</option>
            <option value="ragu">Emosi: Ragu</option>
            <option value="fomo">Emosi: FOMO</option>
            <option value="revenge">Emosi: Revenge</option>
          </select>
          <input
            placeholder="Catatan alasan manual / eksekusi..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="flex-1 min-w-[220px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Simpan ke Jurnal
          </button>
        </div>
      </form>

      {/* Journal Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        {loading ? (
          <div className="h-40 animate-pulse rounded-lg bg-slate-950/60" />
        ) : trades.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            Belum ada catatan transaksi untuk filter ini.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Pair</th>
                <th className="py-2 pr-3">Entry</th>
                <th className="py-2 pr-3">Qty</th>
                <th className="py-2 pr-3">
                  Slippage Sinyal <InfoTooltip termKey="slippage_bps" />
                </th>
                <th className="py-2 pr-3">Exit / Kini</th>
                <th className="py-2 pr-3">
                  PnL (Net / Unrealized) <InfoTooltip termKey="unrealized_pnl" />
                </th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {trades.map((tr) => {
                const pnl = tr.status === "CLOSED" ? tr.realized_pnl : tr.unrealized_pnl;
                const rowQuote = parsePair(tr.symbol).quote;
                const rowInputMode: NumericInputMode = rowQuote === "IDR" ? "IDR" : "USDT";

                return (
                  <tr key={tr.id}>
                    <td className="py-2.5 pr-3 text-slate-400">
                      #{tr.id}{" "}
                      {tr.is_demo && (
                        <span className="ml-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] text-emerald-300">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-white">
                      {tr.symbol} ({tr.exchange})
                      <div className="text-[10px] font-normal text-slate-400">
                        {tr.emotions_tag}
                      </div>
                    </td>
                    <td
                      className="py-2.5 pr-3 tabular-nums"
                      title={formatPrice(tr.entry_price, tr.symbol)}
                    >
                      {formatPrice(tr.entry_price, tr.symbol, { compact: true })}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {formatCoin(tr.quantity, tr.symbol)}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {tr.signal_vs_exec_slippage_bps !== null
                        ? `${tr.signal_vs_exec_slippage_bps.toFixed(1)} bps`
                        : "-"}
                    </td>
                    <td
                      className="py-2.5 pr-3 tabular-nums"
                      title={
                        tr.exit_price !== null
                          ? formatPrice(tr.exit_price, tr.symbol)
                          : tr.current_price !== null
                          ? formatPrice(tr.current_price, tr.symbol)
                          : undefined
                      }
                    >
                      {tr.exit_price !== null
                        ? formatPrice(tr.exit_price, tr.symbol, { compact: true })
                        : tr.current_price !== null
                        ? `~${formatPrice(tr.current_price, tr.symbol, { compact: true })}`
                        : "-"}
                    </td>
                    <td
                      title={
                        pnl !== null && pnl !== undefined
                          ? formatPrice(pnl, tr.symbol, { signed: true })
                          : undefined
                      }
                      className={`py-2.5 pr-3 font-medium tabular-nums ${
                        (pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {pnl !== null && pnl !== undefined
                        ? formatPrice(pnl, tr.symbol, { compact: true, signed: true })
                        : "-"}
                    </td>
                    <td className="py-2.5 pr-3">{tr.status}</td>
                    <td className="py-2.5">
                      {tr.status === "OPEN" &&
                        (closingId === tr.id ? (
                          <div className="flex items-center gap-1.5">
                            <FormattedNumberInput
                              className="w-32"
                              mode={rowInputMode}
                              unit={rowQuote}
                              placeholder="Harga exit"
                              value={exitPrice}
                              onChange={setExitPrice}
                              ariaLabel="Harga Exit"
                            />
                            <button
                              type="button"
                              onClick={() => handleCloseTrade(tr.id)}
                              className="rounded bg-sky-600 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-sky-500"
                            >
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClosingId(null);
                                setExitPrice("");
                              }}
                              className="rounded bg-slate-800 px-2 py-1.5 text-[11px] text-slate-300"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setClosingId(tr.id);
                              setExitPrice(tr.current_price ? String(tr.current_price) : "");
                            }}
                            className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                          >
                            Tutup Posisi
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default function JournalPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      }
    >
      <JournalInner />
    </Suspense>
  );
}
