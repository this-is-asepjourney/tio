"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Plus, Search, Sparkles, X } from "lucide-react";
import {
  apiFetch,
  type Asset,
  type AssetCreateResponse,
  type MarketCatalogItem,
  type MarketCatalogResponse,
} from "@/lib/api";

const POPULAR_TAGS = [
  "SHIB",
  "AVAX",
  "PEPE",
  "DOGE",
  "BONK",
  "WIF",
  "ARB",
  "OP",
  "SUI",
  "TON",
  "LINK",
  "AAVE",
  "FET",
  "INJ",
  "NEAR",
  "RENDER",
];

const SECTORS = ["Semua", "Layer-1", "Layer-2", "DeFi", "Meme", "AI/Infra", "Stablecoin", "Altcoin"];

interface Props {
  assets: Asset[];
  selectedAsset?: Asset;
  onSelectAsset: (asset: Asset) => void;
  onAssetsUpdated: (preferredAsset?: Asset) => Promise<void> | void;
  rightSlot?: React.ReactNode;
}

export function AssetSelectorBar({
  assets,
  selectedAsset,
  onSelectAsset,
  onAssetsUpdated,
  rightSlot,
}: Props) {
  const [exchangeFilter, setExchangeFilter] = useState<"all" | "indodax" | "tokocrypto">("all");
  const [sectorFilter, setSectorFilter] = useState("Semua");
  const [searchWatchlist, setSearchWatchlist] = useState("");

  // Live 425+ Market Catalog Drawer
  const [showCatalog, setShowCatalog] = useState(false);
  const [catalogExchange, setCatalogExchange] = useState<"all" | "indodax" | "tokocrypto">("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogData, setCatalogData] = useState<MarketCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [catalogNotice, setCatalogNotice] = useState<string | null>(null);

  const filteredAssets = useMemo(() => {
    const q = searchWatchlist.trim().toLowerCase();
    return assets.filter((a) => {
      if (exchangeFilter !== "all" && a.exchange !== exchangeFilter) return false;
      if (sectorFilter !== "Semua" && a.sector !== sectorFilter) return false;
      if (q) {
        const hay = `${a.symbol} ${a.base_asset} ${a.sector} ${a.exchange}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, exchangeFilter, sectorFilter, searchWatchlist]);

  const fetchCatalog = useCallback(
    async (qOverride?: string, exOverride?: "all" | "indodax" | "tokocrypto") => {
      try {
        setLoadingCatalog(true);
        const qVal = qOverride !== undefined ? qOverride : catalogQuery;
        const exVal = exOverride !== undefined ? exOverride : catalogExchange;
        const params = new URLSearchParams({
          exchange: exVal,
          q: qVal,
          limit: "60",
          live: "true",
        });
        const res = await apiFetch<MarketCatalogResponse>(
          `/api/markets/catalog?${params.toString()}`
        );
        setCatalogData(res);
      } catch (e) {
        setCatalogNotice(e instanceof Error ? e.message : "Gagal memuat katalog market.");
      } finally {
        setLoadingCatalog(false);
      }
    },
    [catalogExchange, catalogQuery]
  );

  useEffect(() => {
    if (showCatalog && !catalogData) {
      void fetchCatalog();
    }
  }, [showCatalog, catalogData, fetchCatalog]);

  const handleAddFromCatalog = async (item: MarketCatalogItem) => {
    const key = `${item.exchange}:${item.symbol}`;
    try {
      setBusyKey(key);
      setCatalogNotice(null);
      const res = await apiFetch<AssetCreateResponse>("/api/assets", {
        method: "POST",
        body: JSON.stringify({
          exchange: item.exchange,
          symbol: item.symbol,
          exchange_symbol: item.exchange_symbol,
          sector: item.sector,
          backfill: true,
        }),
      });
      setCatalogNotice(
        `${res.asset.symbol} (${res.asset.exchange.toUpperCase()}) ditambahkan! (${res.candles_backfilled} candle dimuat)`
      );
      await onAssetsUpdated(res.asset);
      await fetchCatalog();
    } catch (e) {
      setCatalogNotice(e instanceof Error ? e.message : "Gagal menambahkan koin.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncDefaults = async () => {
    try {
      setBusyKey("sync-defaults");
      setCatalogNotice(null);
      const res = await apiFetch<{ synced_count: number; total_active: number }>(
        "/api/assets/sync-defaults",
        { method: "POST" }
      );
      setCatalogNotice(
        `Sync selesai: ${res.synced_count} koin default ditambahkan/diaktifkan (${res.total_active} koin aktif di watchlist).`
      );
      await onAssetsUpdated();
      if (showCatalog) {
        await fetchCatalog();
      }
    } catch (e) {
      setCatalogNotice(e instanceof Error ? e.message : "Gagal sinkronisasi 27 koin default.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveAsset = async (asset: Asset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (assets.length <= 1) return;
    try {
      setBusyKey(`del:${asset.id}`);
      await apiFetch(`/api/assets/${asset.id}`, { method: "DELETE" });
      await onAssetsUpdated();
      if (showCatalog) void fetchCatalog();
    } catch {
      // Ignore transient delete errors
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2.5">
      {/* Top Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(
              [
                { id: "all", label: `Semua (${assets.length})` },
                { id: "indodax", label: "Indodax (IDR)" },
                { id: "tokocrypto", label: "Tokocrypto (USDT)" },
              ] as const
            ).map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setExchangeFilter(ex.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  exchangeFilter === ex.id
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {ex.label}
              </button>
            ))}
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200"
            title="Filter Sektor Crypto"
          >
            {SECTORS.map((sec) => (
              <option key={sec} value={sec}>
                {sec === "Semua" ? "Semua Sektor" : sec}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="absolute left-2.5 top-1.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchWatchlist}
              onChange={(e) => setSearchWatchlist(e.target.value)}
              placeholder="Cari koin..."
              className="w-32 sm:w-40 rounded-lg border border-slate-700 bg-slate-950 pl-7 pr-2 py-1 text-[11px] text-white placeholder:text-slate-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowCatalog((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
              showCatalog
                ? "border-sky-500 bg-sky-500/20 text-sky-300"
                : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Koin (980+ Market)
          </button>
        </div>

        {rightSlot}
      </div>

      {/* Watchlist Coin Pills */}
      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
        {filteredAssets.length === 0 ? (
          <div className="text-[11px] text-slate-400 py-1">
            Tidak ada koin di watchlist untuk filter ini. Coba klik{" "}
            <strong className="text-emerald-300">+ Tambah Koin</strong>.
          </div>
        ) : (
          filteredAssets.map((a) => {
            const isSelected =
              selectedAsset?.exchange === a.exchange && selectedAsset?.symbol === a.symbol;
            return (
              <div
                key={`${a.exchange}-${a.symbol}`}
                className={`group inline-flex items-center rounded-lg border transition ${
                  isSelected
                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                    : "border-slate-800 bg-slate-950/80 text-slate-300 hover:border-slate-700"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAsset(a)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium"
                >
                  <span className="uppercase text-[9px] text-slate-400">
                    {a.exchange === "indodax" ? "IDX" : "TOKO"}
                  </span>
                  <span>{a.symbol}</span>
                  <span className="hidden sm:inline rounded bg-slate-800/90 px-1 py-0.2 text-[9px] text-slate-400">
                    {a.sector}
                  </span>
                </button>
                {assets.length > 1 && !isSelected && (
                  <button
                    type="button"
                    onClick={(e) => void handleRemoveAsset(a, e)}
                    disabled={busyKey === `del:${a.id}`}
                    title={`Hapus ${a.symbol} dari watchlist`}
                    className="pr-1.5 pl-0.5 text-slate-500 opacity-0 group-hover:opacity-100 hover:text-rose-400 transition"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Expandable Live Public Exchange Catalog (425+ Indodax + Tokocrypto USDT pairs) */}
      {showCatalog && (
        <div className="rounded-xl border border-sky-500/35 bg-slate-950/95 p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                Katalog Market Publik Live (Indodax 425+ & Tokocrypto 560+ Pair — Tanpa API Key)
              </div>
              <div className="text-[11px] text-slate-400">
                Cari koin apa saja (SHIB, AVAX, PEPE, BONK, ARB, OP, SUI, TON, dll) lalu klik{" "}
                <strong>+ Tambah</strong> untuk langsung memuat chart & sinyal AI-nya.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSyncDefaults()}
                disabled={busyKey === "sync-defaults"}
                className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-60"
              >
                {busyKey === "sync-defaults" ? "Menyinkronkan..." : "Sync 27 Default"}
              </button>
              <button
                type="button"
                onClick={() => setShowCatalog(false)}
                className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchCatalog();
            }}
            className="flex flex-wrap gap-2"
          >
            <select
              value={catalogExchange}
              onChange={(e) => {
                const nextEx = e.target.value as "all" | "indodax" | "tokocrypto";
                setCatalogExchange(nextEx);
                void fetchCatalog(catalogQuery, nextEx);
              }}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">Semua Exchange</option>
              <option value="indodax">Indodax (IDR)</option>
              <option value="tokocrypto">Tokocrypto (USDT)</option>
            </select>
            <input
              type="text"
              value={catalogQuery}
              onChange={(e) => setCatalogQuery(e.target.value)}
              placeholder="Ketik nama koin (misal: SHIB, AVAX, PEPE, ARB, SUI)..."
              className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={loadingCatalog}
              className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {loadingCatalog ? "Mencari..." : "Cari di Market"}
            </button>
          </form>

          {/* Quick Popular Discovery Chips */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="text-slate-400">Populer:</span>
            {POPULAR_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setCatalogQuery(tag);
                  void fetchCatalog(tag, catalogExchange);
                }}
                className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-sky-500 hover:text-sky-300"
              >
                {tag}
              </button>
            ))}
          </div>

          {catalogNotice && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] text-emerald-200">
              {catalogNotice}
            </div>
          )}

          {catalogData && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>
                  Ditemukan {catalogData.total_available} pair (menampilkan{" "}
                  {catalogData.items.length})
                </span>
                <span className="uppercase">
                  Sumber: {catalogData.source === "live" ? "API Publik Live" : "Katalog Fallback"}
                </span>
              </div>
              <div className="grid max-h-56 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {catalogData.items.map((item) => {
                  const itemKey = `${item.exchange}:${item.symbol}`;
                  return (
                    <div
                      key={itemKey}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{item.symbol}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {item.exchange.toUpperCase()} • {item.sector}
                        </div>
                      </div>
                      {item.in_watchlist ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 text-[10px] font-medium text-emerald-300">
                          <Check className="h-3 w-3" />
                          Aktif
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === itemKey}
                          onClick={() => void handleAddFromCatalog(item)}
                          className="shrink-0 rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {busyKey === itemKey ? "Memuat..." : "+ Tambah"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
