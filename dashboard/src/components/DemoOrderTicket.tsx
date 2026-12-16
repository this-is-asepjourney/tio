"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, PlayCircle, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { InfoTooltip } from "@/components/InfoTooltip";
import type { Asset, DemoDisplayCurrency, Signal } from "@/lib/api";
import {
  formatCoin,
  formatCurrency,
  formatPercent,
  parsePair,
  roundPriceForPreset,
  type NumericInputMode,
} from "@/lib/format";

export type OrderTypeMode = "MARKET" | "LIMIT";
export type SizingMode = "IDR" | "USD" | "COIN" | "RISK";

export interface TicketExternalPreset {
  key: string;
  entryPrice?: string;
  stopLoss?: string;
  takeProfit?: string;
  quantity?: string;
  notes?: string;
  orderType?: OrderTypeMode;
  signalId?: number | null;
}

export interface DemoOrderSubmitPayload {
  order_type: OrderTypeMode;
  entry_price: number;
  quantity: number;
  invalidation_price?: number;
  target_price?: number;
  risk_pct: number;
  trailing_stop_pct?: number;
  signal_id?: number | null;
  notes: string;
}

export interface DemoTicketSnapshot {
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  orderType: OrderTypeMode;
  trailingStopPct: number | null;
}

interface Props {
  activeAsset?: Asset;
  livePrice: number | null;
  usdtIdrRate: number;
  cashIdr: number;
  totalEquityIdr: number;
  atr: number | null;
  signals: Signal[];
  assets: Asset[];
  busy: boolean;
  reviewBusy: boolean;
  displayCurrency: DemoDisplayCurrency;
  defaultTrailingStopPct: number | null;
  externalPreset: TicketExternalPreset | null;
  hasAiPlan: boolean;
  onSelectSignalAsset: (exchange: string, symbol: string) => void;
  onTicketChange: (snapshot: DemoTicketSnapshot) => void;
  onApplyAiPlan: () => void;
  onReviewTicket: (snapshot: DemoTicketSnapshot) => void;
  onSubmitOrder: (payload: DemoOrderSubmitPayload) => void;
}

export function DemoOrderTicket({
  activeAsset,
  livePrice,
  usdtIdrRate,
  cashIdr,
  totalEquityIdr,
  atr,
  signals,
  assets,
  busy,
  reviewBusy,
  displayCurrency,
  defaultTrailingStopPct,
  externalPreset,
  hasAiPlan,
  onSelectSignalAsset,
  onTicketChange,
  onApplyAiPlan,
  onReviewTicket,
  onSubmitOrder,
}: Props) {
  const activeQuote = activeAsset?.quote_asset.toUpperCase() || "IDR";
  const activeBase =
    activeAsset?.base_asset.toUpperCase() || parsePair(activeAsset?.symbol).base || "KOIN";
  const isIdrPair = activeQuote === "IDR";
  const priceInputMode: NumericInputMode = isIdrPair ? "IDR" : "USDT";

  const [orderType, setOrderType] = useState<OrderTypeMode>("MARKET");
  const [sizingMode, setSizingMode] = useState<SizingMode>(isIdrPair ? "IDR" : "USD");
  const [entryPrice, setEntryPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notionalIdrStr, setNotionalIdrStr] = useState("");
  const [notionalUsdStr, setNotionalUsdStr] = useState("");
  const [riskPct, setRiskPct] = useState<number>(0.75);
  const [allocPct, setAllocPct] = useState<number>(10);
  const [trailingStopPct, setTrailingStopPct] = useState<number | null>(defaultTrailingStopPct);
  const [linkedSignalId, setLinkedSignalId] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [initializedContext, setInitializedContext] = useState("");

  useEffect(() => {
    setTrailingStopPct(defaultTrailingStopPct);
  }, [defaultTrailingStopPct]);

  // Sync notionals whenever quantity or entry price changes externally
  const syncConversionsFromQty = useCallback(
    (qtyVal: number, pxVal: number) => {
      if (qtyVal <= 0 || pxVal <= 0) return;
      const notionalQuote = qtyVal * pxVal;
      const idr = isIdrPair ? notionalQuote : notionalQuote * usdtIdrRate;
      const usd = isIdrPair ? notionalQuote / usdtIdrRate : notionalQuote;
      setNotionalIdrStr(String(Math.round(idr)));
      setNotionalUsdStr(usd >= 1 ? usd.toFixed(2) : usd.toFixed(4));
      if (cashIdr > 0) {
        setAllocPct(Math.min(100, Math.max(0, Math.round((idr / cashIdr) * 100))));
      }
    },
    [isIdrPair, usdtIdrRate, cashIdr]
  );

  // Initialize ticket when asset changes
  useEffect(() => {
    if (!activeAsset || !livePrice || livePrice <= 0) return;
    const ctxKey = `${activeAsset.exchange}:${activeAsset.symbol}`;
    if (initializedContext !== ctxKey) {
      const px = roundPriceForPreset(livePrice, activeQuote);
      const sl = roundPriceForPreset(px * 0.975, activeQuote);
      const tp = roundPriceForPreset(px * 1.038, activeQuote);
      setEntryPrice(String(px));
      setStopLoss(String(sl));
      setTakeProfit(String(tp));
      setLinkedSignalId(null);
      setSizingMode(isIdrPair ? "IDR" : "USD");

      const eqQuote = isIdrPair ? totalEquityIdr : totalEquityIdr / usdtIdrRate;
      const stopDist = Math.abs(px - sl);
      const qtyByRisk = stopDist > 0 ? (eqQuote * (riskPct / 100)) / stopDist : 0;
      const maxAffordableIdr = cashIdr * 0.98;
      const desiredIdr = Math.min(
        maxAffordableIdr,
        isIdrPair ? qtyByRisk * px : qtyByRisk * px * usdtIdrRate
      );
      const finalQty = px > 0 ? (isIdrPair ? desiredIdr / px : desiredIdr / usdtIdrRate / px) : 0;
      const roundedQty = Math.max(0.000001, Number(finalQty.toFixed(6)));
      setQuantity(String(roundedQty));
      syncConversionsFromQty(roundedQty, px);
      setInitializedContext(ctxKey);
    } else if (orderType === "MARKET") {
      // Keep Market entry synced to latest price gently
      setEntryPrice(String(roundPriceForPreset(livePrice, activeQuote)));
    }
  }, [
    activeAsset,
    activeQuote,
    cashIdr,
    initializedContext,
    isIdrPair,
    livePrice,
    orderType,
    riskPct,
    syncConversionsFromQty,
    totalEquityIdr,
    usdtIdrRate,
  ]);

  // Apply external preset (URL params, Signal card, or AI plan fill)
  useEffect(() => {
    if (!externalPreset) return;
    if (externalPreset.orderType) setOrderType(externalPreset.orderType);
    if (externalPreset.entryPrice) setEntryPrice(externalPreset.entryPrice);
    if (externalPreset.stopLoss) setStopLoss(externalPreset.stopLoss);
    if (externalPreset.takeProfit) setTakeProfit(externalPreset.takeProfit);
    if (externalPreset.quantity) {
      setQuantity(externalPreset.quantity);
      const q = Number(externalPreset.quantity);
      const p = Number(externalPreset.entryPrice || entryPrice || livePrice || 0);
      if (q > 0 && p > 0) syncConversionsFromQty(q, p);
    }
    if (externalPreset.notes !== undefined) setNotes(externalPreset.notes);
    if (externalPreset.signalId !== undefined) setLinkedSignalId(externalPreset.signalId);
    if (activeAsset) {
      setInitializedContext(`${activeAsset.exchange}:${activeAsset.symbol}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPreset?.key]);

  const entryNum = Number(entryPrice) || 0;
  const slNum = Number(stopLoss) || 0;
  const tpNum = Number(takeProfit) || 0;
  const qtyNum = Number(quantity) || 0;

  // Notify parent chart lines whenever ticket prices change
  useEffect(() => {
    onTicketChange({
      entryPrice: entryNum,
      stopLoss: slNum,
      takeProfit: tpNum,
      quantity: qtyNum,
      orderType,
      trailingStopPct,
    });
  }, [entryNum, slNum, tpNum, qtyNum, orderType, trailingStopPct, onTicketChange]);

  const handleQtyManualChange = (raw: string) => {
    setQuantity(raw);
    const q = Number(raw);
    if (q > 0 && entryNum > 0) syncConversionsFromQty(q, entryNum);
  };

  const handleIdrChange = (raw: string) => {
    setNotionalIdrStr(raw);
    const idr = Number(raw);
    if (idr > 0 && entryNum > 0) {
      const usd = idr / usdtIdrRate;
      const notionalQuote = isIdrPair ? idr : usd;
      const q = Number((notionalQuote / entryNum).toFixed(6));
      setQuantity(String(q));
      setNotionalUsdStr(usd >= 1 ? usd.toFixed(2) : usd.toFixed(4));
      if (cashIdr > 0) {
        setAllocPct(Math.min(100, Math.max(0, Math.round((idr / cashIdr) * 100))));
      }
    }
  };

  const handleUsdChange = (raw: string) => {
    setNotionalUsdStr(raw);
    const usd = Number(raw);
    if (usd > 0 && entryNum > 0) {
      const idr = usd * usdtIdrRate;
      const notionalQuote = isIdrPair ? idr : usd;
      const q = Number((notionalQuote / entryNum).toFixed(6));
      setQuantity(String(q));
      setNotionalIdrStr(String(Math.round(idr)));
      if (cashIdr > 0) {
        setAllocPct(Math.min(100, Math.max(0, Math.round((idr / cashIdr) * 100))));
      }
    }
  };

  const handleCashAllocationPct = (pct: number) => {
    setAllocPct(pct);
    if (cashIdr <= 0 || entryNum <= 0) return;
    // Leave 0.6% headroom for entry fee + tax when hitting 100%
    const effectivePct = pct >= 100 ? 99.4 : pct;
    const idr = cashIdr * (effectivePct / 100);
    handleIdrChange(String(Math.round(idr)));
  };

  const handleRiskPreset = (pct: number) => {
    setRiskPct(pct);
    const eqQuote = isIdrPair ? totalEquityIdr : totalEquityIdr / usdtIdrRate;
    const stopDist = Math.abs(entryNum - slNum);
    if (entryNum > 0 && stopDist > 0) {
      const q = Number((((eqQuote * pct) / 100) / stopDist).toFixed(6));
      setQuantity(String(q));
      syncConversionsFromQty(q, entryNum);
    }
  };

  const applySlPresetPct = (pctDown: number) => {
    if (entryNum <= 0) return;
    const sl = roundPriceForPreset(entryNum * (1 - pctDown / 100), activeQuote);
    setStopLoss(String(sl));
  };

  const applySlAtr = () => {
    if (entryNum <= 0 || !atr || atr <= 0) return;
    const sl = roundPriceForPreset(Math.max(0.0001, entryNum - 2 * atr), activeQuote);
    setStopLoss(String(sl));
  };

  const applyTpPresetPct = (pctUp: number) => {
    if (entryNum <= 0) return;
    const tp = roundPriceForPreset(entryNum * (1 + pctUp / 100), activeQuote);
    setTakeProfit(String(tp));
  };

  const applyTpAtr = () => {
    if (entryNum <= 0 || !atr || atr <= 0) return;
    const tp = roundPriceForPreset(entryNum + 3 * atr, activeQuote);
    setTakeProfit(String(tp));
  };

  const preview = useMemo(() => {
    const notionalQuote = entryNum * qtyNum;
    const feeRate = activeAsset?.exchange === "indodax" ? 0.003 : 0.001;
    const oneSideCostRate = feeRate + 0.0021;
    const estCostQuote = notionalQuote * oneSideCostRate;
    const notionalIdr = isIdrPair ? notionalQuote : notionalQuote * usdtIdrRate;
    const notionalUsd = isIdrPair ? notionalQuote / usdtIdrRate : notionalQuote;
    const totalEntryCostIdr = notionalIdr * (1 + oneSideCostRate);
    const breakEvenPrice =
      entryNum > 0 ? (entryNum * (1 + oneSideCostRate)) / Math.max(1 - oneSideCostRate, 0.01) : 0;

    const maxLossQuote = slNum > 0 && entryNum > slNum ? (entryNum - slNum) * qtyNum + estCostQuote * 2 : 0;
    const maxProfitQuote = tpNum > entryNum ? (tpNum - entryNum) * qtyNum - estCostQuote * 2 : 0;
    const maxLossIdr = isIdrPair ? maxLossQuote : maxLossQuote * usdtIdrRate;
    const maxProfitIdr = isIdrPair ? maxProfitQuote : maxProfitQuote * usdtIdrRate;
    const rr = entryNum > slNum && tpNum > entryNum ? (tpNum - entryNum) / (entryNum - slNum) : 0;
    const riskOfEquityPct = totalEquityIdr > 0 ? (maxLossIdr / totalEquityIdr) * 100 : 0;
    const cashSufficient = totalEntryCostIdr <= cashIdr * 1.005;

    return {
      notionalQuote,
      notionalIdr,
      notionalUsd,
      estCostQuote,
      totalEntryCostIdr,
      breakEvenPrice,
      maxLossQuote,
      maxProfitQuote,
      maxLossIdr,
      maxProfitIdr,
      rr,
      riskOfEquityPct,
      cashSufficient,
    };
  }, [activeAsset?.exchange, cashIdr, entryNum, isIdrPair, qtyNum, slNum, totalEquityIdr, tpNum, usdtIdrRate]);

  const slDiffPct = entryNum > 0 && slNum > 0 ? ((slNum - entryNum) / entryNum) * 100 : null;
  const tpDiffPct = entryNum > 0 && tpNum > 0 ? ((tpNum - entryNum) / entryNum) * 100 : null;

  const formatDualValue = (idrVal: number, signed = false) => {
    const usdVal = idrVal / usdtIdrRate;
    const idrStr = formatCurrency(idrVal, "IDR", { compact: true, signed, trimZeros: true });
    const usdStr = formatCurrency(usdVal, "USD", { compact: true, signed, trimZeros: true });
    if (displayCurrency === "USD") return usdStr;
    if (displayCurrency === "DUAL") return `${idrStr} (${usdStr})`;
    return idrStr;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAsset || entryNum <= 0 || qtyNum <= 0) return;
    onSubmitOrder({
      order_type: orderType,
      entry_price: entryNum,
      quantity: qtyNum,
      invalidation_price: slNum > 0 ? slNum : undefined,
      target_price: tpNum > 0 ? tpNum : undefined,
      risk_pct: riskPct,
      trailing_stop_pct: trailingStopPct ?? undefined,
      signal_id: linkedSignalId,
      notes,
    });
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-800 bg-slate-900/85 p-4 space-y-3.5"
      >
        {/* Header + Exchange/Pair + AI Fill Button */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <PlayCircle className="h-4 w-4 text-emerald-400" />
            Order Ticket Pro (BUY)
          </div>
          {hasAiPlan && (
            <button
              type="button"
              onClick={onApplyAiPlan}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/25"
            >
              <Sparkles className="h-3 w-3" />
              Isi dari Analisa AI
            </button>
          )}
        </div>

        {/* Available Demo Cash Bar */}
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            Saldo Kas Tersedia
          </span>
          <span className="font-semibold text-white tabular-nums">
            {formatDualValue(cashIdr)}
          </span>
        </div>

        {/* Order Type Toggle: Market vs Limit */}
        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950 p-1 text-xs">
          {(["MARKET", "LIMIT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setOrderType(t);
                if (t === "MARKET" && livePrice && livePrice > 0) {
                  const px = roundPriceForPreset(livePrice, activeQuote);
                  setEntryPrice(String(px));
                  if (qtyNum > 0) syncConversionsFromQty(qtyNum, px);
                }
              }}
              className={`rounded-md py-1.5 font-semibold transition ${
                orderType === t
                  ? "bg-emerald-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t === "MARKET" ? "Market Order (Instant)" : "Limit Order (Target Harga)"}
            </button>
          ))}
        </div>

        {/* Entry Price */}
        <div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
            <span>
              Harga Entry ({orderType}) <InfoTooltip termKey="entry_price" />
            </span>
            {orderType === "LIMIT" && livePrice && livePrice > 0 && (
              <div className="flex gap-1 text-[10px]">
                {[
                  { label: "Last", mult: 1 },
                  { label: "-1%", mult: 0.99 },
                  { label: "-2%", mult: 0.98 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      const px = roundPriceForPreset(livePrice * opt.mult, activeQuote);
                      setEntryPrice(String(px));
                      if (qtyNum > 0) syncConversionsFromQty(qtyNum, px);
                    }}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-slate-300 hover:border-sky-500"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <FormattedNumberInput
            mode={priceInputMode}
            unit={activeQuote}
            value={entryPrice}
            onChange={(val) => {
              setEntryPrice(val);
              const px = Number(val);
              if (px > 0 && qtyNum > 0) syncConversionsFromQty(qtyNum, px);
            }}
            disabled={orderType === "MARKET"}
            required
            ariaLabel="Harga Entry"
          />
        </div>

        {/* Sizing Mode Tabs: IDR | USD | COIN | RISK */}
        <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>Mode Hitung Ukuran Posisi</span>
            <span className="text-slate-300 tabular-nums">
              1 USDT ≈ {formatCurrency(usdtIdrRate, "IDR")}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1 text-[11px]">
            {(
              [
                { id: "IDR", label: "Nominal Rp" },
                { id: "USD", label: "Nominal $" },
                { id: "COIN", label: `Jml ${activeBase}` },
                { id: "RISK", label: "Risiko %" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSizingMode(m.id)}
                className={`rounded border py-1 font-medium ${
                  sizingMode === m.id
                    ? "border-sky-500 bg-sky-500/20 text-sky-300"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {sizingMode === "IDR" && (
            <FormattedNumberInput
              mode="IDR"
              unit="IDR"
              value={notionalIdrStr}
              onChange={handleIdrChange}
              placeholder="Misal: 5.000.000"
              ariaLabel="Nominal IDR"
            />
          )}

          {sizingMode === "USD" && (
            <FormattedNumberInput
              mode="USDT"
              unit="USD"
              value={notionalUsdStr}
              onChange={handleUsdChange}
              placeholder="Misal: 300"
              ariaLabel="Nominal USD"
            />
          )}

          {sizingMode === "COIN" && (
            <FormattedNumberInput
              mode="COIN"
              unit={activeBase}
              value={quantity}
              onChange={handleQtyManualChange}
              required
              ariaLabel="Jumlah Koin"
            />
          )}

          {sizingMode === "RISK" && (
            <div className="grid grid-cols-4 gap-1.5">
              {[0.5, 0.75, 1.0, 2.0].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleRiskPreset(pct)}
                  className={`rounded-lg border py-1.5 text-xs font-medium ${
                    riskPct === pct
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-700 bg-slate-900 text-slate-300"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          )}

          {/* Cash Allocation Slider & Presets */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>Pakai % Saldo Kas</span>
              <span className="font-semibold text-emerald-300 tabular-nums">{allocPct}% kas</span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={Math.min(100, Math.max(5, allocPct || 5))}
              onChange={(e) => handleCashAllocationPct(Number(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
            <div className="grid grid-cols-5 gap-1">
              {[10, 25, 50, 75, 100].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleCashAllocationPct(p)}
                  className={`rounded border py-0.5 text-[10px] font-medium ${
                    allocPct === p
                      ? "border-emerald-500/70 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {p}%
                </button>
              ))}
            </div>
          </div>

          {/* Live 3-Way Conversion Strip */}
          <div className="grid grid-cols-3 gap-1.5 rounded bg-slate-900/90 p-2 text-center text-[10px] tabular-nums">
            <div>
              <div className="text-slate-500">Koin</div>
              <div className="font-semibold text-white truncate" title={formatCoin(qtyNum, activeBase)}>
                {formatCoin(qtyNum, activeBase, { compact: true })}
              </div>
            </div>
            <div className="border-x border-slate-800 px-1">
              <div className="text-slate-500">Nilai IDR</div>
              <div className="font-semibold text-emerald-300 truncate" title={formatCurrency(preview.notionalIdr, "IDR")}>
                {formatCurrency(preview.notionalIdr, "IDR", { compact: true, trimZeros: true })}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Nilai USD</div>
              <div className="font-semibold text-sky-300 truncate" title={formatCurrency(preview.notionalUsd, "USD")}>
                {formatCurrency(preview.notionalUsd, "USD", { compact: true, trimZeros: true })}
              </div>
            </div>
          </div>
        </div>

        {/* Stop Loss & Take Profit + Quick Presets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1 text-[11px] text-rose-300">
              <span>
                Stop Loss <InfoTooltip termKey="invalidation_sl" />
              </span>
              {slDiffPct !== null && (
                <span className="text-[10px] text-rose-200/80 tabular-nums">
                  {formatPercent(slDiffPct, { signed: true })}
                </span>
              )}
            </div>
            <FormattedNumberInput
              mode={priceInputMode}
              unit={activeQuote}
              value={stopLoss}
              onChange={setStopLoss}
              required
              ariaLabel="Stop Loss / Invalidasi"
            />
            <div className="flex flex-wrap gap-1 text-[10px]">
              {[1.5, 2.5, 4].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applySlPresetPct(p)}
                  className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-200 hover:bg-rose-500/20"
                >
                  -{p}%
                </button>
              ))}
              {atr && atr > 0 && (
                <button
                  type="button"
                  onClick={applySlAtr}
                  className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-200 hover:bg-rose-500/20"
                >
                  2x ATR
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1 text-[11px] text-emerald-300">
              <span>
                Target Profit <InfoTooltip termKey="target_tp" align="right" />
              </span>
              {tpDiffPct !== null && (
                <span className="text-[10px] text-emerald-200/80 tabular-nums">
                  {formatPercent(tpDiffPct, { signed: true })}
                </span>
              )}
            </div>
            <FormattedNumberInput
              mode={priceInputMode}
              unit={activeQuote}
              value={takeProfit}
              onChange={setTakeProfit}
              required
              ariaLabel="Target Profit (TP)"
            />
            <div className="flex flex-wrap gap-1 text-[10px]">
              {[3, 5, 8].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyTpPresetPct(p)}
                  className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/20"
                >
                  +{p}%
                </button>
              ))}
              {atr && atr > 0 && (
                <button
                  type="button"
                  onClick={applyTpAtr}
                  className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/20"
                >
                  3x ATR
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Trailing Stop Setting */}
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px]">
          <span className="text-slate-300">Auto-Trailing Stop Loss</span>
          <div className="flex gap-1">
            {[
              { label: "Off", val: null },
              { label: "1.5%", val: 1.5 },
              { label: "2.5%", val: 2.5 },
              { label: "4%", val: 4.0 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setTrailingStopPct(opt.val)}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                  trailingStopPct === opt.val
                    ? "border-purple-500 bg-purple-500/20 text-purple-200"
                    : "border-slate-700 bg-slate-900 text-slate-400"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Catatan Latihan</label>
          <input
            placeholder="Misal: uji limit order pantulan support..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          />
        </div>

        {/* Live Pre-Trade Summary */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 text-[11px] space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-400">Nilai Posisi + Biaya:</span>
            <span className="font-medium text-white tabular-nums">
              {formatDualValue(preview.totalEntryCostIdr)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Harga Break-Even (Net Fee+Pajak) <InfoTooltip termKey="fee_tax_id" />:
            </span>
            <span className="font-medium text-amber-300 tabular-nums">
              {formatCurrency(preview.breakEvenPrice, activeQuote)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Risk : Reward & Risiko Modal <InfoTooltip termKey="risk_reward" />:
            </span>
            <span
              className={`font-semibold tabular-nums ${
                preview.rr >= 1.5 ? "text-emerald-400" : "text-amber-300"
              }`}
            >
              1 : {preview.rr.toFixed(2)} ({preview.riskOfEquityPct.toFixed(2)}% modal)
            </span>
          </div>
          <div className="border-t border-slate-800 pt-1.5 text-slate-300 leading-relaxed">
            Kena SL: rugi ~{" "}
            <strong className="text-rose-300 tabular-nums">
              {formatDualValue(-preview.maxLossIdr, true)}
            </strong>{" "}
            • Kena TP: untung bersih ~{" "}
            <strong className="text-emerald-300 tabular-nums">
              {formatDualValue(preview.maxProfitIdr, true)}
            </strong>
          </div>
        </div>

        {!preview.cashSufficient && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              Saldo kas demo tidak mencukupi ({formatDualValue(cashIdr)}). Turunkan nominal atau tambah saldo virtual di atas.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={reviewBusy || busy || entryNum <= 0 || qtyNum <= 0}
            onClick={() =>
              onReviewTicket({
                entryPrice: entryNum,
                stopLoss: slNum,
                takeProfit: tpNum,
                quantity: qtyNum,
                orderType,
                trailingStopPct,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 py-2.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {reviewBusy ? "Mengaudit AI..." : "Audit Rencana (AI)"}
          </button>

          <button
            type="submit"
            disabled={busy || !activeAsset || !preview.cashSufficient || entryNum <= 0 || qtyNum <= 0}
            className="rounded-lg bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Open Posisi Demo ({orderType})
          </button>
        </div>
      </form>

      {/* Ready-to-Practice Signals */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
        <div className="text-xs font-semibold text-white">
          Sinyal Siap Praktik (1-Klik Isi Ticket)
        </div>
        {signals.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            Belum ada sinyal. Coba klik Simulasi +1 Candle atau Muat Data Demo.
          </div>
        ) : (
          signals.slice(0, 3).map((s) => (
            <div
              key={s.id}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  {s.symbol} ({s.exchange})
                </span>
                <span className="text-[10px] text-emerald-300">{s.strategy_slug}</span>
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                Entry {formatCurrency(s.entry_price, parsePair(s.symbol).quote, { compact: true })} •
                SL {formatCurrency(s.invalidation_price, parsePair(s.symbol).quote, { compact: true })} •
                TP {formatCurrency(s.target_price, parsePair(s.symbol).quote, { compact: true })}
              </div>
              <button
                type="button"
                onClick={() => {
                  const targetAsset = assets.find(
                    (a) => a.exchange === s.exchange && a.symbol === s.symbol
                  );
                  if (targetAsset) {
                    onSelectSignalAsset(targetAsset.exchange, targetAsset.symbol);
                  }
                  const q = parsePair(s.symbol).quote;
                  const isSigIdr = q === "IDR";
                  const px = roundPriceForPreset(s.entry_price, q);
                  const sl = roundPriceForPreset(s.invalidation_price, q);
                  const tp = roundPriceForPreset(s.target_price, q);
                  const eqQuote = isSigIdr ? totalEquityIdr : totalEquityIdr / usdtIdrRate;
                  const dist = Math.abs(px - sl);
                  const calcQty = dist > 0 ? Number(((eqQuote * (riskPct / 100)) / dist).toFixed(6)) : 0.01;
                  setOrderType("LIMIT");
                  setEntryPrice(String(px));
                  setStopLoss(String(sl));
                  setTakeProfit(String(tp));
                  setQuantity(String(calcQty));
                  setLinkedSignalId(s.id);
                  setNotes(`Praktik sinyal #${s.id} (${s.strategy_slug})`);
                }}
                className="w-full rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
              >
                Isi ke Order Ticket
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
