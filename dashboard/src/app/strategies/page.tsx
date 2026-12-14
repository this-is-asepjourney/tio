"use client";

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  apiFetch,
  type Asset,
  type BacktestResponse,
  type StrategyCard,
} from "@/lib/api";
import { formatPrice } from "@/lib/format";

export default function StrategiesPage() {
  const [strategies, setStrategies] = useState<StrategyCard[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedStrategy, setSelectedStrategy] = useState("trend_donchian_ma");
  const [selectedAssetIdx, setSelectedAssetIdx] = useState(0);
  const [slippageBps, setSlippageBps] = useState("15");
  const [result, setResult] = useState<BacktestResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<StrategyCard[]>("/api/strategies"),
      apiFetch<Asset[]>("/api/assets"),
    ])
      .then(([s, a]) => {
        setStrategies(s);
        setAssets(a);
        if (s.length > 0) setSelectedStrategy(s[0].slug);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat strategi."));
  }, []);

  const handleRunBacktest = async () => {
    const asset = assets[selectedAssetIdx];
    if (!asset) return;
    try {
      setRunning(true);
      setError(null);
      const res = await apiFetch<BacktestResponse>("/api/backtest/run", {
        method: "POST",
        body: JSON.stringify({
          strategy_slug: selectedStrategy,
          exchange: asset.exchange,
          symbol: asset.symbol,
          timeframe: "15m",
          slippage_bps: Number(slippageBps) || 15,
          run_walk_forward: true,
        }),
      });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest gagal.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Kartu Strategi & Backtest</h1>
        <p className="text-xs text-slate-400">
          Setiap strategi punya hipotesis, regime yang cocok, syarat entry/exit/invalidasi, serta
          uji out-of-sample <InfoTooltip termKey="walk_forward" /> melawan benchmark beli-dan-tahan
          BTC (termasuk fee, pajak, slippage).
        </p>
      </div>

      {/* Strategy Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {strategies.map((st) => (
          <div
            key={st.id}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-white">{st.name}</div>
                <div className="text-xs text-emerald-400">{st.slug} • v{st.version}</div>
              </div>
              <div className="flex gap-1">
                {st.allowed_regimes.map((r) => (
                  <span
                    key={r}
                    className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-300"
                  >
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-xs text-slate-300">{st.hypothesis}</p>
            <div className="grid gap-2 text-xs">
              <div>
                <div className="font-medium text-slate-200">Syarat Entry:</div>
                <ul className="list-disc pl-4 text-slate-400">
                  {st.entry_rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-medium text-slate-200">
                  Invalidasi <InfoTooltip termKey="invalidation_sl" />:
                </div>
                <ul className="list-disc pl-4 text-rose-300/90">
                  {st.invalidation_rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
            {st.validation_summary && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs text-slate-300">
                Walk-Forward OOS <InfoTooltip termKey="walk_forward" />: Avg Expectancy{" "}
                <span className="font-semibold text-white">
                  {st.validation_summary.avg_oos_expectancy_r}R
                </span>{" "}
                • Return {st.validation_summary.avg_oos_return_pct}% vs BTC{" "}
                {st.validation_summary.avg_oos_btc_return_pct}% (
                {st.validation_summary.recommendation})
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Backtest Runner */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <div className="text-sm font-semibold text-white">Jalankan Backtest & Walk-Forward</div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Strategi</label>
            <select
              value={selectedStrategy}
              onChange={(e) => setSelectedStrategy(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {strategies.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.slug}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Pair</label>
            <select
              value={selectedAssetIdx}
              onChange={(e) => setSelectedAssetIdx(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {assets.map((a, idx) => (
                <option key={a.id} value={idx}>
                  {a.exchange.toUpperCase()} — {a.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Slippage / side (bps) <InfoTooltip termKey="slippage_bps" />
            </label>
            <input
              type="number"
              value={slippageBps}
              onChange={(e) => setSlippageBps(e.target.value)}
              className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            />
          </div>
          <button
            type="button"
            onClick={handleRunBacktest}
            disabled={running || assets.length === 0}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Menghitung..." : "Jalankan Uji"}
          </button>
        </div>

        {error && <div className="text-xs text-rose-400">{error}</div>}

        {result && (
          <div className="space-y-4 pt-2 border-t border-slate-800">
            <div className="text-xs text-slate-400">
              Biaya per sisi <InfoTooltip termKey="fee_tax_id" />: Fee {result.fee_pct_per_side}%
              + Pajak {result.tax_pct_per_side}% + Slippage {result.slippage_bps_per_side} bps •
              Rekomendasi:{" "}
              <span
                className={`font-semibold ${
                  result.metrics.recommendation === "ACTIVE"
                    ? "text-emerald-400"
                    : "text-amber-400"
                }`}
              >
                {result.metrics.recommendation}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">Total Trade / Win Rate</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.total_trades} ({result.metrics.win_rate_pct}%)
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Expectancy (R) <InfoTooltip termKey="expectancy_r" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.expectancy_r}R
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Profit Factor <InfoTooltip termKey="profit_factor" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.profit_factor}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Max Drawdown <InfoTooltip termKey="drawdown" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.max_drawdown_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Sharpe / Sortino <InfoTooltip termKey="sharpe_sortino" align="right" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.sharpe_ratio} / {result.metrics.sortino_ratio}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">Return Strategi</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.total_return_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Beli-Tahan BTC <InfoTooltip termKey="walk_forward" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.btc_buy_and_hold_return_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">Selisih vs BTC</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {result.metrics.excess_return_vs_btc_pct}%
                </div>
              </div>
            </div>

            {result.trades.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Entry</th>
                      <th className="py-2 pr-3">Exit</th>
                      <th className="py-2 pr-3">Alasan Keluar</th>
                      <th className="py-2 pr-3">Return %</th>
                      <th className="py-2">R-Multiple</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {result.trades.slice(-10).map((t, i) => (
                      <tr key={i}>
                        <td
                          className="py-2 pr-3 tabular-nums"
                          title={formatPrice(t.entry_price, result.symbol)}
                        >
                          {formatPrice(t.entry_price, result.symbol, { compact: true })}
                        </td>
                        <td
                          className="py-2 pr-3 tabular-nums"
                          title={formatPrice(t.exit_price, result.symbol)}
                        >
                          {formatPrice(t.exit_price, result.symbol, { compact: true })}
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{t.exit_reason}</td>
                        <td
                          className={`py-2 pr-3 font-medium ${
                            t.return_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {t.return_pct.toFixed(2)}%
                        </td>
                        <td className="py-2">{t.r_multiple.toFixed(2)}R</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
