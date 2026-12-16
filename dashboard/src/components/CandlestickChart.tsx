"use client";

import { useEffect, useRef, useState } from "react";
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { Maximize2, Pause, Play, Radio } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  TIMEFRAME_OPTIONS,
  type CandlePoint,
  type LiveTicker,
  type MarketStreamTick,
  type Signal,
} from "@/lib/api";
import { formatChartPrice, formatPrice, parsePair } from "@/lib/format";
import type { StreamStatus } from "@/hooks/useMarketStream";

export interface TradePlanLines {
  entry?: number;
  stopLoss?: number;
  target1?: number;
  target2?: number;
  support?: number;
  resistance?: number;
}

interface Props {
  candles: CandlePoint[];
  signals?: Signal[];
  symbol: string;
  timeframe?: string;
  onTimeframeChange?: (tf: string) => void;
  liveTick?: MarketStreamTick | null;
  liveTicker?: LiveTicker | null;
  isLiveEnabled?: boolean;
  onToggleLive?: () => void;
  refreshIntervalSec?: number;
  onRefreshIntervalChange?: (sec: number) => void;
  streamStatus?: StreamStatus;
  tradePlanLines?: TradePlanLines | null;
}

function formatWibTime(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CandlestickChart({
  candles,
  signals = [],
  symbol,
  timeframe = "15m",
  onTimeframeChange,
  liveTick,
  liveTicker,
  isLiveEnabled = true,
  onToggleLive,
  refreshIntervalSec = 5,
  onRefreshIntervalChange,
  streamStatus = "paused",
  tradePlanLines = null,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const ma200SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const contextKeyRef = useRef<string>("");
  const lastPriceRef = useRef<number | null>(null);

  const [showEma, setShowEma] = useState(true);
  const [showMa200, setShowMa200] = useState(true);
  const [showBb, setShowBb] = useState(false);
  const [showPlanLines, setShowPlanLines] = useState(true);
  const [priceFlash, setPriceFlash] = useState<"up" | "down" | null>(null);

  // 1) Mount chart & all series ONCE (prevents flicker & zoom reset)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0f172a" },
        textColor: "#cbd5e1",
      },
      grid: {
        vertLines: { color: "#1e293b" },
        horzLines: { color: "#1e293b" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      localization: {
        timeFormatter: (time: Time) => {
          if (typeof time === "number") {
            return `${formatWibTime(time)} WIB`;
          }
          return String(time);
        },
      },
      rightPriceScale: {
        borderColor: "#334155",
      },
      timeScale: {
        borderColor: "#334155",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
      width: el.clientWidth,
      height: 430,
    });
    chartRef.current = chart;

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#10b981",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
    });
    candleSeriesRef.current = candleSeries;

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volumeSeriesRef.current = volumeSeries;

    ema20SeriesRef.current = chart.addLineSeries({
      color: "#38bdf8",
      lineWidth: 1,
      title: "EMA 20",
      lastValueVisible: true,
      priceLineVisible: false,
    });
    ema50SeriesRef.current = chart.addLineSeries({
      color: "#f59e0b",
      lineWidth: 1,
      title: "EMA 50",
      lastValueVisible: true,
      priceLineVisible: false,
    });
    ma200SeriesRef.current = chart.addLineSeries({
      color: "#a855f7",
      lineWidth: 2,
      title: "MA 200",
      lastValueVisible: true,
      priceLineVisible: false,
    });
    bbUpperSeriesRef.current = chart.addLineSeries({
      color: "rgba(148,163,184,0.6)",
      lineWidth: 1,
      title: "BB Upper",
      visible: false,
      priceLineVisible: false,
    });
    bbLowerSeriesRef.current = chart.addLineSeries({
      color: "rgba(148,163,184,0.6)",
      lineWidth: 1,
      title: "BB Lower",
      visible: false,
      priceLineVisible: false,
    });

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      priceLinesRef.current = [];
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      ma200SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      chartRef.current = null;
      contextKeyRef.current = "";
      chart.remove();
    };
  }, []);

  // 2) Update candle & indicator data IN-PLACE while preserving visible zoom/pan range
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !volumeSeries || candles.length === 0) return;

    const nextKey = `${symbol}|${timeframe}`;
    const isSameContext = contextKeyRef.current === nextKey;
    const savedRange = isSameContext ? chart.timeScale().getVisibleLogicalRange() : null;

    const { quote } = parsePair(symbol);
    const latestClose = candles[candles.length - 1]?.close ?? 0;
    const minMove =
      latestClose > 0 && latestClose < 0.001
        ? 0.00000001
        : latestClose > 0 && latestClose < 1
        ? 0.000001
        : quote === "IDR" && latestClose >= 1000
        ? 1
        : latestClose >= 10
        ? 0.01
        : 0.0001;
    const chartPriceFormatter = (p: number) => formatChartPrice(p, symbol);
    const customPriceFormat = {
      type: "custom" as const,
      minMove,
      formatter: chartPriceFormatter,
    };

    chart.applyOptions({
      localization: {
        priceFormatter: chartPriceFormatter,
      },
    });
    candleSeries.applyOptions({ priceFormat: customPriceFormat });
    ema20SeriesRef.current?.applyOptions({ priceFormat: customPriceFormat });
    ema50SeriesRef.current?.applyOptions({ priceFormat: customPriceFormat });
    ma200SeriesRef.current?.applyOptions({ priceFormat: customPriceFormat });
    bbUpperSeriesRef.current?.applyOptions({ priceFormat: customPriceFormat });
    bbLowerSeriesRef.current?.applyOptions({ priceFormat: customPriceFormat });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    volumeSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? "rgba(16,185,129,0.28)" : "rgba(239,68,68,0.28)",
      }))
    );

    ema20SeriesRef.current?.setData(
      candles
        .filter((c) => c.ema_20 !== null)
        .map((c) => ({ time: c.time as UTCTimestamp, value: c.ema_20 as number }))
    );
    ema50SeriesRef.current?.setData(
      candles
        .filter((c) => c.ema_50 !== null)
        .map((c) => ({ time: c.time as UTCTimestamp, value: c.ema_50 as number }))
    );
    ma200SeriesRef.current?.setData(
      candles
        .filter((c) => c.ma_200 !== null)
        .map((c) => ({ time: c.time as UTCTimestamp, value: c.ma_200 as number }))
    );
    bbUpperSeriesRef.current?.setData(
      candles
        .filter((c) => c.bb_upper !== null)
        .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_upper as number }))
    );
    bbLowerSeriesRef.current?.setData(
      candles
        .filter((c) => c.bb_lower !== null)
        .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_lower as number }))
    );

    const candleTimes = new Set(candles.map((c) => c.time));
    const markers: SeriesMarker<Time>[] = signals
      .filter((s) => s.symbol === symbol)
      .map((s) => {
        const ts = Math.floor(new Date(s.candle_time).getTime() / 1000);
        return {
          time: ts as UTCTimestamp,
          position: s.direction === "LONG" ? "belowBar" : "aboveBar",
          color: s.direction === "LONG" ? "#22c55e" : "#f43f5e",
          shape: s.direction === "LONG" ? "arrowUp" : "arrowDown",
          text: `${s.strategy_slug.slice(0, 6)}`,
        } as SeriesMarker<Time>;
      })
      .filter((m) => candleTimes.has(Number(m.time)))
      .sort((a, b) => Number(a.time) - Number(b.time));

    candleSeries.setMarkers(markers);

    if (isSameContext && savedRange !== null) {
      chart.timeScale().setVisibleLogicalRange(savedRange);
    } else {
      chart.timeScale().fitContent();
      contextKeyRef.current = nextKey;
    }
  }, [candles, signals, symbol, timeframe]);

  // 3) Toggle indicator overlay visibility WITHOUT touching data or zoom
  useEffect(() => {
    ema20SeriesRef.current?.applyOptions({ visible: showEma });
    ema50SeriesRef.current?.applyOptions({ visible: showEma });
    ma200SeriesRef.current?.applyOptions({ visible: showMa200 });
    bbUpperSeriesRef.current?.applyOptions({ visible: showBb });
    bbLowerSeriesRef.current?.applyOptions({ visible: showBb });
  }, [showEma, showMa200, showBb]);

  // 4) Update horizontal Trade Plan price lines cleanly without resetting chart
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    if (!candleSeries) return;

    for (const line of priceLinesRef.current) {
      try {
        candleSeries.removePriceLine(line);
      } catch {
        // Ignore already removed lines
      }
    }
    priceLinesRef.current = [];

    if (!showPlanLines || !tradePlanLines) return;

    const specs: Array<{
      price?: number;
      color: string;
      style: LineStyle;
      axisLabel: boolean;
      title: string;
    }> = [
      {
        price: tradePlanLines.target1,
        color: "#10b981",
        style: LineStyle.Dashed,
        axisLabel: true,
        title: "TP 1",
      },
      {
        price: tradePlanLines.entry,
        color: "#38bdf8",
        style: LineStyle.Dotted,
        axisLabel: true,
        title: "Entry",
      },
      {
        price: tradePlanLines.stopLoss,
        color: "#f43f5e",
        style: LineStyle.Dashed,
        axisLabel: true,
        title: "SL / Invalidasi",
      },
      {
        price: tradePlanLines.resistance,
        color: "rgba(148,163,184,0.45)",
        style: LineStyle.Dotted,
        axisLabel: false,
        title: "Res",
      },
      {
        price: tradePlanLines.support,
        color: "rgba(148,163,184,0.45)",
        style: LineStyle.Dotted,
        axisLabel: false,
        title: "Sup",
      },
    ];

    for (const s of specs) {
      if (s.price && s.price > 0) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: s.price,
            color: s.color,
            lineWidth: 1,
            lineStyle: s.style,
            axisLabelVisible: s.axisLabel,
            title: s.title,
          })
        );
      }
    }
  }, [tradePlanLines, showPlanLines]);

  // 5) Smooth in-place live SSE tick updates (updates rightmost candle only)
  useEffect(() => {
    if (!liveTick || liveTick.symbol !== symbol || liveTick.timeframe !== timeframe) return;
    const cSeries = candleSeriesRef.current;
    const vSeries = volumeSeriesRef.current;
    const bar = liveTick.candle;
    if (cSeries && bar.time > 0 && bar.close > 0) {
      try {
        cSeries.update({
          time: bar.time as UTCTimestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        });
      } catch {
        // Ignore out-of-order edge ticks during timeframe switch
      }
    }
    if (vSeries && bar.time > 0 && bar.volume >= 0) {
      try {
        vSeries.update({
          time: bar.time as UTCTimestamp,
          value: bar.volume,
          color: bar.close >= bar.open ? "rgba(16,185,129,0.28)" : "rgba(239,68,68,0.28)",
        });
      } catch {
        // Ignore
      }
    }

    const nextPx = liveTick.ticker.last_price;
    if (lastPriceRef.current !== null && nextPx !== lastPriceRef.current) {
      setPriceFlash(nextPx > lastPriceRef.current ? "up" : "down");
      const t = window.setTimeout(() => setPriceFlash(null), 900);
      lastPriceRef.current = nextPx;
      return () => window.clearTimeout(t);
    }
    lastPriceRef.current = nextPx;
  }, [liveTick, symbol, timeframe]);

  const handleResetZoom = () => {
    chartRef.current?.timeScale().fitContent();
  };

  const activePrice =
    liveTick?.ticker.last_price ??
    liveTicker?.last_price ??
    (candles.length > 0 ? candles[candles.length - 1].close : null);
  const activeBid = liveTick?.ticker.bid ?? liveTicker?.bid ?? null;
  const activeAsk = liveTick?.ticker.ask ?? liveTicker?.ask ?? null;
  const activeHigh = liveTick?.ticker.high_24h ?? liveTicker?.high_24h ?? null;
  const activeLow = liveTick?.ticker.low_24h ?? liveTicker?.low_24h ?? null;
  const activeSpread = liveTick?.ticker.spread_bps ?? liveTicker?.spread_bps ?? null;
  const activeUpdated = liveTick?.ticker.updated_at ?? liveTicker?.updated_at ?? null;

  const compactActivePrice = formatPrice(activePrice, symbol, { compact: true });
  const exactActivePrice = formatPrice(activePrice, symbol);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
      {/* Live Market Ticker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-2.5">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {symbol} • Harga Terkini
            </div>
            <div className="flex items-baseline gap-2">
              <span
                title={exactActivePrice}
                className={`text-lg font-bold tabular-nums transition-colors ${
                  priceFlash === "up"
                    ? "text-emerald-300"
                    : priceFlash === "down"
                    ? "text-rose-300"
                    : "text-white"
                }`}
              >
                {compactActivePrice}
              </span>
              {compactActivePrice !== exactActivePrice && (
                <span className="text-[11px] font-normal text-slate-400 tabular-nums">
                  ({exactActivePrice})
                </span>
              )}
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-4 text-[11px]">
            {activeBid !== null && activeAsk !== null && (
              <div>
                <div className="text-slate-400">Bid / Ask</div>
                <div
                  className="text-slate-200 tabular-nums"
                  title={`${formatPrice(activeBid, symbol)} / ${formatPrice(activeAsk, symbol)}`}
                >
                  {formatPrice(activeBid, symbol, { compact: true })} /{" "}
                  {formatPrice(activeAsk, symbol, { compact: true })}
                </div>
              </div>
            )}
            {activeSpread !== null && (
              <div>
                <div className="text-slate-400">Spread</div>
                <div className="text-slate-200 tabular-nums">{activeSpread.toFixed(1)} bps</div>
              </div>
            )}
            {activeHigh !== null && activeLow !== null && (
              <div>
                <div className="text-slate-400">Rentang 24j</div>
                <div
                  className="text-slate-200 tabular-nums"
                  title={`${formatPrice(activeLow, symbol)} – ${formatPrice(activeHigh, symbol)}`}
                >
                  {formatPrice(activeLow, symbol, { compact: true })} –{" "}
                  {formatPrice(activeHigh, symbol, { compact: true })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live Status & Refresh Interval */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              streamStatus === "live"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : streamStatus === "connecting"
                ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                : streamStatus === "fallback"
                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                : "border-slate-700 bg-slate-800 text-slate-400"
            }`}
          >
            <Radio
              className={`h-3 w-3 ${
                streamStatus === "live" || streamStatus === "connecting" ? "animate-pulse" : ""
              }`}
            />
            {streamStatus === "live"
              ? "LIVE STREAM"
              : streamStatus === "connecting"
              ? "CONNECTING"
              : streamStatus === "fallback"
              ? "DB / OFFLINE"
              : "PAUSED"}
          </div>

          {activeUpdated && (
            <span className="text-[11px] text-slate-400">
              {new Date(activeUpdated).toLocaleTimeString("id-ID", {
                timeZone: "Asia/Jakarta",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}{" "}
              WIB
            </span>
          )}

          {onRefreshIntervalChange && (
            <select
              value={refreshIntervalSec}
              onChange={(e) => onRefreshIntervalChange(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
              title="Interval update stream"
            >
              <option value={3}>3d</option>
              <option value={5}>5d</option>
              <option value={10}>10d</option>
              <option value={30}>30d</option>
            </select>
          )}

          {onToggleLive && (
            <button
              type="button"
              onClick={onToggleLive}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
            >
              {isLiveEnabled ? (
                <>
                  <Pause className="h-3 w-3" /> Pause
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" /> Live
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Timeframe Selector + Overlay Toggles + Reset Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-400 mr-1">
            Waktu <InfoTooltip termKey="timeframe" />:
          </span>
          {TIMEFRAME_OPTIONS.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange?.(tf)}
              disabled={!onTimeframeChange}
              className={`rounded px-2 py-1 text-xs font-medium transition ${
                timeframe === tf
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
                  : "border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            className={`rounded px-2.5 py-1 border ${
              showEma
                ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
                : "border-slate-700 text-slate-400"
            }`}
          >
            EMA 20/50
          </button>
          <button
            type="button"
            onClick={() => setShowMa200((v) => !v)}
            className={`rounded px-2.5 py-1 border ${
              showMa200
                ? "border-purple-500/60 bg-purple-500/15 text-purple-300"
                : "border-slate-700 text-slate-400"
            }`}
          >
            MA 200
          </button>
          <button
            type="button"
            onClick={() => setShowBb((v) => !v)}
            className={`rounded px-2.5 py-1 border ${
              showBb
                ? "border-slate-400/60 bg-slate-500/20 text-slate-200"
                : "border-slate-700 text-slate-400"
            }`}
          >
            Bollinger Bands
          </button>
          <button
            type="button"
            onClick={() => setShowPlanLines((v) => !v)}
            className={`rounded px-2.5 py-1 border ${
              showPlanLines
                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                : "border-slate-700 text-slate-400"
            }`}
          >
            Level Plan
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            title="Kembalikan zoom ke seluruh candle"
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            <Maximize2 className="h-3 w-3" />
            Reset Zoom
          </button>
        </div>
      </div>

      <div ref={containerRef} className="w-full" />
    </div>
  );
}
