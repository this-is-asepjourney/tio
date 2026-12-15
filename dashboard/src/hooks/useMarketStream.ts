"use client";

import { useEffect, useRef, useState } from "react";
import { getApiBase, type MarketStreamTick } from "@/lib/api";

export type StreamStatus = "live" | "connecting" | "fallback" | "paused";

interface Options {
  exchange?: string;
  symbol?: string;
  timeframe: string;
  intervalSec: number;
  enabled: boolean;
  onPeriodicRefresh?: () => void;
}

export function useMarketStream({
  exchange,
  symbol,
  timeframe,
  intervalSec,
  enabled,
  onPeriodicRefresh,
}: Options) {
  const [liveTick, setLiveTick] = useState<MarketStreamTick | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>(
    enabled ? "connecting" : "paused"
  );
  const refreshRef = useRef(onPeriodicRefresh);
  refreshRef.current = onPeriodicRefresh;

  useEffect(() => {
    setLiveTick(null);
    if (!enabled || !exchange || !symbol) {
      setStreamStatus("paused");
      return;
    }

    setStreamStatus("connecting");
    const url = `${getApiBase()}/api/stream/market?exchange=${encodeURIComponent(
      exchange
    )}&symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(
      timeframe
    )}&interval=${intervalSec}&live=true`;

    const es = new EventSource(url);

    const handleTick = (evt: MessageEvent) => {
      try {
        const parsed = JSON.parse(evt.data) as MarketStreamTick;
        setLiveTick(parsed);
        setStreamStatus(parsed.source === "live" ? "live" : "fallback");
      } catch {
        // Ignore malformed tick
      }
    };

    es.addEventListener("tick", handleTick);
    es.onerror = () => {
      setStreamStatus("fallback");
    };

    const timer = window.setInterval(() => {
      refreshRef.current?.();
    }, 30000);

    return () => {
      es.removeEventListener("tick", handleTick);
      es.close();
      window.clearInterval(timer);
    };
  }, [exchange, symbol, timeframe, intervalSec, enabled]);

  return { liveTick, streamStatus };
}
