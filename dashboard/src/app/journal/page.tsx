"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import { apiFetch, type JournalTrade, type PortfolioSummary } from "@/lib/api";
import {
  formatCoin,
  formatCurrency,
  formatPrice,
  parsePair,
  type NumericInputMode,
} from "@/lib/format";

export default function JournalPage() {
  const [trades, setTrades] = useState<JournalTrade[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [modeFilter, setModeFilter] = useState<"all" | "real" | "demo">("all");
  const [exchange, setExchange] = useState("indodax");
  const [symbol, setSymbol] = useState("BTC/IDR");
  const [entryPrice, setEntryPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [signalId, setSignalId] = useState("");
  const [invalidationPrice, setInvalidationPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [closingId, setClosingId] = useState<number | null>(null);
  const [exitPrice, setExitPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const query =
      modeFilter === "real" ? "?is_demo=false" : modeFilter === "demo" ? "?is_demo=true" : "";
    const [tr, port] = await Promise.all([
      apiFetch<JournalTrade[]>(`/api/journal/trades${query}`),
      apiFetch<PortfolioSummary>("/api/portfolio/summary"),
    ]);
    setTrades(tr);
    setPortfolio(port);
  }, [modeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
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
          notes,
        }),
      });
      setEntryPrice("");
      setQuantity("");
      setSignalId("");
      setInvalidationPrice("");
      setTargetPrice("");
      setNotes("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan transaksi.");
    }
  };

  const handleCloseTrade = async (id: number) => {
    if (!exitPrice) return;
    try {
      setError(null);
      await apiFetch(`/api/journal/trades/${id}/close`, {
        method: "POST",
        body: JSON.stringify({ exit_price: Number(exitPrice) }),
      });
      setClosingId(null);
      setExitPrice("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menutup transaksi.");
    }
  };

  const { base: formBase, quote: formQuote } = parsePair(symbol);
  const priceInputMode: NumericInputMode = formQuote === "IDR" ? "IDR" : "USDT";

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
        <div className="flex gap-1.5">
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
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {portfolio && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Total Ekuitas (Real)</div>
            <div
              className="text-base font-semibold text-white tabular-nums"
              title={formatCurrency(portfolio.total_equity_idr, "IDR")}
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
              title={formatCurrency(portfolio.cash_idr, "IDR")}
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
            <div className="text-base font-semibold text-amber-300">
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
            onChange={(e) => setExchange(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="indodax">Indodax</option>
            <option value="tokocrypto">Tokocrypto</option>
          </select>
          <input
            placeholder="Pair (BTC/IDR)"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          />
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
          <input
            placeholder="Catatan alasan manual / emosi..."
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
              const { base: formBase, quote: formQuote } = parsePair(symbol);
  const priceInputMode: NumericInputMode = formQuote === "IDR" ? "IDR" : "USDT";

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
                  <td className="py-2.5 pr-3">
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
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="any"
                            placeholder="Harga exit"
                            value={exitPrice}
                            onChange={(e) => setExitPrice(e.target.value)}
                            className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleCloseTrade(tr.id)}
                            className="rounded bg-sky-600 px-2 py-1 text-[11px] text-white"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setClosingId(tr.id)}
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
      </div>
    </div>
  );
}
