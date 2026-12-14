"use client";

import { useEffect, useRef, useState } from "react";
import {
  ColorType,
  CrosshairMode,
  createChart,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { CandlePoint, Signal } from "@/lib/api";

interface Props {
  candles: CandlePoint[];
  signals?: Signal[];
  symbol: string;
}

export function CandlestickChart({ candles, signals = [], symbol }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showMa200, setShowMa200] = useState(true);
  const [showBb, setShowBb] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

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
      rightPriceScale: {
        borderColor: "#334155",
      },
      timeScale: {
        borderColor: "#334155",
        timeVisible: true,
        secondsVisible: false,
      },
      width: el.clientWidth,
      height: 430,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#10b981",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
    });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volumeSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? "rgba(16,185,129,0.28)" : "rgba(239,68,68,0.28)",
      }))
    );

    if (showEma) {
      const ema20Series = chart.addLineSeries({
        color: "#38bdf8",
        lineWidth: 1,
        title: "EMA 20",
      });
      ema20Series.setData(
        candles
          .filter((c) => c.ema_20 !== null)
          .map((c) => ({ time: c.time as UTCTimestamp, value: c.ema_20 as number }))
      );

      const ema50Series = chart.addLineSeries({
        color: "#f59e0b",
        lineWidth: 1,
        title: "EMA 50",
      });
      ema50Series.setData(
        candles
          .filter((c) => c.ema_50 !== null)
          .map((c) => ({ time: c.time as UTCTimestamp, value: c.ema_50 as number }))
      );
    }

    if (showMa200) {
      const ma200Series = chart.addLineSeries({
        color: "#a855f7",
        lineWidth: 2,
        title: "MA 200",
      });
      ma200Series.setData(
        candles
          .filter((c) => c.ma_200 !== null)
          .map((c) => ({ time: c.time as UTCTimestamp, value: c.ma_200 as number }))
      );
    }

    if (showBb) {
      const bbUpper = chart.addLineSeries({
        color: "rgba(148,163,184,0.6)",
        lineWidth: 1,
        title: "BB Upper",
      });
      bbUpper.setData(
        candles
          .filter((c) => c.bb_upper !== null)
          .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_upper as number }))
      );
      const bbLower = chart.addLineSeries({
        color: "rgba(148,163,184,0.6)",
        lineWidth: 1,
        title: "BB Lower",
      });
      bbLower.setData(
        candles
          .filter((c) => c.bb_lower !== null)
          .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_lower as number }))
      );
    }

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

    if (markers.length > 0) {
      candleSeries.setMarkers(markers);
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, signals, symbol, showEma, showMa200, showBb]);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium text-slate-300">
          Grafik Candlestick 15m (TradingView Lightweight Charts)
        </div>
        <div className="flex items-center gap-2 text-xs">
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
        </div>
      </div>
      <div ref={containerRef} className="w-full" />
    </div>
  );
}
