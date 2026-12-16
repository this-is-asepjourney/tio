"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LineChart, Play, PlayCircle } from "lucide-react";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  apiFetch,
  type Asset,
  type BacktestResponse,
  type StrategyCard,
} from "@/lib/api";
import { formatCurrency, formatPrice } from "@/lib/format";

export default function StrategiesPage() {
  const [strategies, setStrategies] = useState<StrategyCard[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedStrategy, setSelectedStrategy] = useState("trend_donchian_ma");
  const [selectedAssetIdx, setSelectedAssetIdx] = useState(0);
  const [timeframe, setTimeframe] = useState("15m");
  const [initialEquity, setInitialEquity] = useState("100000000");
  const [slippageBps, setSlippageBps] = useState("15");
  const [result, setResult] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<StrategyCard[]>("/api/strategies"),
      apiFetch<Asset[]>("/api/assets"),
    ])
      .then(([s, a]) => {
        setStrategies(s);
        setAssets(a);
        if (s.length > 0) setSelectedStrategy(s[0].slug);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat strategi."))
      .finally(() => setLoading(false));
  }, []);

  const activeAsset = assets[selectedAssetIdx];

  const handleRunBacktest = async () => {
    if (!activeAsset) return;
    try {
      setRunning(true);
      setError(null);
      const isIdr = activeAsset.quote_asset.toUpperCase() === "IDR";
      const eqNum = Number(initialEquity) || (isIdr ? 100_000_000 : 6_000);
      const res = await apiFetch<BacktestResponse>("/api/backtest/run", {
        method: "POST",
        body: JSON.stringify({
          strategy_slug: selectedStrategy,
          exchange: activeAsset.exchange,
          symbol: activeAsset.symbol,
          timeframe,
          initial_equity: eqNum,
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

  // Build SVG path for Backtest Equity Curve
  const equityChart = useMemo(() => {
    if (!result || !result.equity_curve || result.equity_curve.length < 2) return null;
    const pts = result.equity_curve;
    const vals = pts.map((p) => p.equity);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = maxVal - minVal || Math.max(1, maxVal * 0.01);
    const width = 640;
    const height = 140;
    const coords = pts.map((p, idx) => {
      const x = (idx / (pts.length - 1)) * width;
      const y = height - 10 - ((p.equity - minVal) / span) * (height - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const isPositive = vals[vals.length - 1] >= vals[0];
    return {
      linePoints: coords.join(" "),
      areaPath: `M 0,${height} L ${coords.join(" L ")} L ${width},${height} Z`,
      minVal,
      maxVal,
      startVal: vals[0],
      endVal: vals[vals.length - 1],
      isPositive,
      width,
      height,
    };
  }, [result]);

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

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-56 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          <div className="h-56 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {strategies.map((st) => (
            <div
              key={st.id}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-white">{st.name}</div>
                  <div className="text-xs text-emerald-400">
                    {st.slug} • v{st.version}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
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
      )}

      {/* Backtest Runner */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-white">Jalankan Backtest & Walk-Forward</div>
          {activeAsset && (
            <div className="flex flex-wrap gap-2 text-xs">
              <Link
                href={`/?exchange=${encodeURIComponent(activeAsset.exchange)}&symbol=${encodeURIComponent(
                  activeAsset.symbol
                )}&timeframe=${encodeURIComponent(timeframe)}`}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200 hover:border-slate-500"
              >
                <LineChart className="h-3 w-3" />
                Lihat Grafik di Overview
              </Link>
              <Link
                href={`/demo?exchange=${encodeURIComponent(
                  activeAsset.exchange
                )}&symbol=${encodeURIComponent(activeAsset.symbol)}`}
                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
              >
                <PlayCircle className="h-3 w-3" />
                Uji Pair Ini di Demo
              </Link>
            </div>
          )}
        </div>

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
              onChange={(e) => {
                const idx = Number(e.target.value);
                setSelectedAssetIdx(idx);
                const next = assets[idx];
                if (next) {
                  setInitialEquity(
                    next.quote_asset.toUpperCase() === "IDR" ? "100000000" : "6000"
                  );
                }
              }}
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
            <label className="block text-[11px] text-slate-400 mb-1">Timeframe</label>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              <option value="15m">15m</option>
              <option value="30m">30m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
            </select>
          </div>
          <div className="w-40">
            <label className="block text-[11px] text-slate-400 mb-1">Modal Simulasi</label>
            <FormattedNumberInput
              mode={activeAsset?.quote_asset.toUpperCase() === "IDR" ? "IDR" : "USDT"}
              unit={activeAsset?.quote_asset.toUpperCase() || "IDR"}
              value={initialEquity}
              onChange={setInitialEquity}
              ariaLabel="Modal Simulasi Backtest"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Slippage / side (bps) <InfoTooltip termKey="slippage_bps" />
            </label>
            <input
              type="number"
              value={slippageBps}
              onChange={(e) => setSlippageBps(e.target.value)}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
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
              Pair {result.symbol} ({result.timeframe}) • Biaya per sisi{" "}
              <InfoTooltip termKey="fee_tax_id" />: Fee {result.fee_pct_per_side}% + Pajak{" "}
              {result.tax_pct_per_side}% + Slippage {result.slippage_bps_per_side} bps •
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
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.total_trades} ({result.metrics.win_rate_pct}%)
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Expectancy (R) <InfoTooltip termKey="expectancy_r" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.expectancy_r}R
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Profit Factor <InfoTooltip termKey="profit_factor" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.profit_factor}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Max Drawdown <InfoTooltip termKey="drawdown" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.max_drawdown_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Sharpe / Sortino <InfoTooltip termKey="sharpe_sortino" align="right" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.sharpe_ratio} / {result.metrics.sortino_ratio}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">Return Strategi</div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.total_return_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">
                  Beli-Tahan BTC <InfoTooltip termKey="walk_forward" />
                </div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.btc_buy_and_hold_return_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[11px] text-slate-400">Selisih vs BTC</div>
                <div className="mt-1 text-sm font-semibold text-white tabular-nums">
                  {result.metrics.excess_return_vs_btc_pct}%
                </div>
              </div>
            </div>

            {/* Equity Curve SVG Visualization */}
            {equityChart && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white">Kurva Pertumbuhan Ekuitas</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    Awal:{" "}
                    {formatCurrency(
                      equityChart.startVal,
                      result.symbol.endsWith("/IDR") ? "IDR" : "USDT",
                      { compact: true }
                    )}{" "}
                    → Akhir:{" "}
                    <strong
                      className={
                        equityChart.isPositive ? "text-emerald-400" : "text-rose-400"
                      }
                    >
                      {formatCurrency(
                        equityChart.endVal,
                        result.symbol.endsWith("/IDR") ? "IDR" : "USDT",
                        { compact: true }
                      )}
                    </strong>
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${equityChart.width} ${equityChart.height}`}
                  className="w-full h-32 overflow-visible"
                  preserveAspectRatio="none"
                >
                  <path
                    d={equityChart.areaPath}
                    fill={
                      equityChart.isPositive
                        ? "rgba(16, 185, 129, 0.14)"
                        : "rgba(244, 63, 94, 0.14)"
                    }
                  />
                  <polyline
                    fill="none"
                    stroke={equityChart.isPositive ? "#10b981" : "#f43f5e"}
                    strokeWidth="2"
                    points={equityChart.linePoints}
                  />
                </svg>
              </div>
            )}

            {/* Walk-Forward OOS Folds Table */}
            {result.walk_forward?.folds && result.walk_forward.folds.length > 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <div className="text-xs font-semibold text-white">
                  Walk-Forward Out-of-Sample Folds ({result.walk_forward.oos_beats_btc_folds ?? 0}/
                  {result.walk_forward.total_folds ?? result.walk_forward.folds.length} fold
                  unggul vs BTC)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-1.5 pr-3">Fold</th>
                        <th className="py-1.5 pr-3">Bars</th>
                        <th className="py-1.5 pr-3">Trades (WR)</th>
                        <th className="py-1.5 pr-3">Expectancy</th>
                        <th className="py-1.5 pr-3">Return vs BTC</th>
                        <th className="py-1.5">Max DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {result.walk_forward.folds.map((f) => (
                        <tr key={f.fold}>
                          <td className="py-1.5 pr-3 font-medium text-white">#{f.fold}</td>
                          <td className="py-1.5 pr-3 text-slate-300">{f.bars}</td>
                          <td className="py-1.5 pr-3 text-slate-300">
                            {f.total_trades} ({f.win_rate_pct}%)
                          </td>
                          <td className="py-1.5 pr-3 text-slate-200">{f.expectancy_r}R</td>
                          <td className="py-1.5 pr-3">
                            <span
                              className={
                                f.total_return_pct >= f.btc_buy_and_hold_return_pct
                                  ? "text-emerald-400"
                                  : "text-amber-300"
                              }
                            >
                              {f.total_return_pct}%
                            </span>{" "}
                            <span className="text-slate-500">vs {f.btc_buy_and_hold_return_pct}%</span>
                          </td>
                          <td className="py-1.5 text-rose-300">{f.max_drawdown_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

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
                          className={`py-2 pr-3 font-medium tabular-nums ${
                            t.return_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {t.return_pct.toFixed(2)}%
                        </td>
                        <td className="py-2 tabular-nums">{t.r_multiple.toFixed(2)}R</td>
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
