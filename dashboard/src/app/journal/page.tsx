"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { apiFetch, formatNumber, type JournalTrade, type PortfolioSummary } from "@/lib/api";

export default function JournalPage() {
  const [trades, setTrades] = useState<JournalTrade[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [exchange, setExchange] = useState("indodax");
  const [symbol, setSymbol] = useState("BTC/IDR");
  const [entryPrice, setEntryPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [signalId, setSignalId] = useState("");
  const [invalidationPrice, setInvalidationPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [closingId, setClosingId] = useState<number | null>(null);
  const [exitPrice, setExitPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [tr, port] = await Promise.all([
      apiFetch<JournalTrade[]>("/api/journal/trades"),
      apiFetch<PortfolioSummary>("/api/portfolio/summary"),
    ]);
    setTrades(tr);
    setPortfolio(port);
  }, []);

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
          notes,
        }),
      });
      setEntryPrice("");
      setQuantity("");
      setSignalId("");
      setInvalidationPrice("");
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Jurnal Transaksi & Portofolio Manual</h1>
        <p className="text-xs text-slate-400">
          Catat order manual untuk memantau selisih harga sinyal vs eksekusi (slippage), realized
          PnL, dan kepatuhan batas risiko.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {portfolio && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Total Ekuitas</div>
            <div className="text-base font-semibold text-white">
              Rp {formatNumber(portfolio.total_equity_idr, 0)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Kas Tersedia</div>
            <div className="text-base font-semibold text-slate-200">
              Rp {formatNumber(portfolio.cash_idr, 0)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Peak Ekuitas</div>
            <div className="text-base font-semibold text-slate-200">
              Rp {formatNumber(portfolio.peak_equity_idr, 0)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-xs text-slate-400">Drawdown</div>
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
        <div className="text-sm font-semibold text-white">Catat Transaksi Manual</div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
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
          <input
            type="number"
            step="any"
            placeholder="Harga Entry"
            value={entryPrice}
            onChange={(e) => setEntryPrice(e.target.value)}
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          />
          <input
            type="number"
            step="any"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          />
          <input
            type="number"
            step="any"
            placeholder="Level Invalidasi"
            value={invalidationPrice}
            onChange={(e) => setInvalidationPrice(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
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
              <th className="py-2 pr-3">Slippage Sinyal</th>
              <th className="py-2 pr-3">Exit</th>
              <th className="py-2 pr-3">Net PnL</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {trades.map((tr) => (
              <tr key={tr.id}>
                <td className="py-2.5 pr-3 text-slate-400">#{tr.id}</td>
                <td className="py-2.5 pr-3 font-medium text-white">
                  {tr.symbol} ({tr.exchange})
                </td>
                <td className="py-2.5 pr-3">{formatNumber(tr.entry_price, 4)}</td>
                <td className="py-2.5 pr-3">{tr.quantity}</td>
                <td className="py-2.5 pr-3">
                  {tr.signal_vs_exec_slippage_bps !== null
                    ? `${tr.signal_vs_exec_slippage_bps.toFixed(1)} bps`
                    : "-"}
                </td>
                <td className="py-2.5 pr-3">
                  {tr.exit_price !== null ? formatNumber(tr.exit_price, 4) : "-"}
                </td>
                <td
                  className={`py-2.5 pr-3 font-medium ${
                    (tr.realized_pnl || 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {tr.realized_pnl !== null ? formatNumber(tr.realized_pnl, 2) : "-"}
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
