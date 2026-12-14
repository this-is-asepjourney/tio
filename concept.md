# Crypto Agent — Concept Document

Versi 0.2 · Desember 2026

## 1. Visi

Sistem agent pribadi **pendukung keputusan**: mengambil candlestick realtime dari API publik, menganalisisnya, lalu mengirim ringkasan dan sinyal. **Keputusan dan order dilakukan sendiri secara manual.**

**Bukan tujuan:** eksekusi otomatis, menjamin profit, menebak harga, atau melayani orang lain.

## 2. Prinsip Desain

1. **Indikator dihitung kode, LLM hanya merangkum.** Angka tidak boleh dikarang LLM.
2. **Sinyal hanya dari candle yang sudah close.**
3. **Tanpa API key** untuk exchange. Hanya data publik.
4. **Setiap sinyal tercatat** beserta alasan dan hasil sesudahnya.
5. **Data basi atau putus = tidak ada sinyal.**

## 3. Sumber Data

| Sumber | Histori | Realtime |
| --- | --- | --- |
| Indodax | REST `/tradingview/history_v2` atau CCXT | WebSocket market data resmi |
| Tokocrypto | CCXT `fetch_ohlcv` | WebSocket native |

- Binance global diblokir; sistem tidak bergantung pada cara mengakali blokir.
- API publik tetap punya rate limit dan ketentuan penggunaan.
- Harga dan volume exchange lokal bisa berbeda dari pasar global, terutama di pair sepi.
- Mulai dengan polling REST 60 detik, pindah ke WebSocket bila perlu.

## 4. Basis Pengetahuan (pola pikir agent)

Ilmu diubah menjadi aturan yang bisa diuji, bukan sekadar teks di prompt.

| Lapisan | Metode | Dipakai untuk |
| --- | --- | --- |
| Regime | MA 200, ADX, realized volatility | Menentukan trending, sideways, atau risk-off |
| Trend | Moving average crossover, Donchian breakout | Entry saat trending |
| Mean reversion | RSI, Bollinger Bands | Entry saat sideways |
| Volume & struktur | Volume z-score, VWAP, support/resistance, Wyckoff | Konfirmasi dan anomali |
| Likuiditas | Spread, orderbook depth, estimasi slippage | Filter kelayakan pair |
| On-chain | Exchange netflow, pergerakan whale, unlock token | Konteks risiko |
| Narasi | Klasifikasi sektor, sentimen berita | Prioritas watchlist |
| Risiko | Fixed fractional sizing, ATR stop, max drawdown | Ukuran posisi dan proteksi |
| Validasi | Walk-forward, out-of-sample, expectancy | Mencegah overfitting |

Setiap strategi punya "kartu strategi": hipotesis, regime yang cocok, syarat entry, exit, invalidasi, dan hasil uji.

## 5. Arsitektur

```mermaid
flowchart LR
  X[API publik Indodax / Tokocrypto] --> C[Collector]
  C --> DB[(PostgreSQL + TimescaleDB)]
  DB --> S[Scanner]
  DB --> ST[Strategy Engine]
  N[Berita] --> R[Research Agent / LLM]
  S --> RK[Risk Advisor]
  ST --> RK
  R --> RK
  RK --> T[Telegram dan Dashboard]
  T --> U[Keputusan manual]
  U --> J[Jurnal transaksi]
  J --> DB
```

| Modul | Tugas | LLM? |
| --- | --- | --- |
| Collector | Backfill, candle realtime, deteksi celah data | Tidak |
| Scanner | Anomali volume dan harga | Tidak |
| Strategy | Sinyal dari kartu strategi | Tidak |
| Research | Ringkas berita dan narasi | Ya |
| Risk Advisor | Level invalidasi, saran ukuran posisi, peringatan | Tidak |
| Evaluator | Bandingkan sinyal dan keputusan dengan hasil | Sebagian |

## 6. Fitur dan Prioritas

| Fitur | Fase |
| --- | --- |
| Collector, indikator, alert anomali | 1 |
| Market brief harian | 1 |
| Backtest dan evaluasi sinyal | 2 |
| Jurnal transaksi dan portofolio manual | 3 |
| Sentimen, on-chain, screening token | 4 (opsional) |

**Ditunda:** eksekusi order, rebalancing otomatis, arbitrage, DEX.

**Isi satu sinyal:** pair dan timeframe, waktu candle, kondisi tren, volume, alasan, level invalidasi, risiko.

## 7. Panduan Risiko (saran, bukan penegakan otomatis)

| Parameter | Nilai awal |
| --- | --- |
| Risiko per transaksi | maks. 0,5–1% modal |
| Alokasi per aset | maks. 10% (BTC/ETH sesuai kebijakan sendiri) |
| Posisi terbuka | maks. 5 |
| Rugi harian 2% | peringatan: berhenti sampai besok |
| Drawdown 10% | peringatan: review dulu |

Keamanan: token Telegram dan API LLM tidak masuk Git, dashboard lewat VPN, berita dianggap input tidak tepercaya.

## 8. Data Model Inti

`assets`, `candles`, `news_items`, `strategies`, `signals`, `signal_outcomes`, `journal_trades`, `portfolio_snapshots`, `system_logs`

## 9. Tools yang Diperlukan

| Kebutuhan | Rekomendasi | Catatan |
| --- | --- | --- |
| Bahasa inti | Python 3.11+ | Ekosistem data dan trading paling lengkap |
| Data exchange | CCXT + WebSocket native | Tanpa API key |
| Analisis | pandas/Polars, NumPy, TA-Lib | |
| Anomali / ML | z-score dulu, lalu scikit-learn | Jangan mulai dari deep learning |
| Backtest | vectorbt atau backtesting.py; Freqtrade untuk belajar | Fee, pajak, slippage wajib dihitung |
| API backend | FastAPI | |
| Dashboard | Next.js | Chart: TradingView Lightweight Charts |
| Database | PostgreSQL + TimescaleDB, pgvector | Time-series dan pencarian berita |
| Queue / cache | Redis | Opsional, belum perlu di Fase 1 |
| Scheduler | APScheduler atau Celery | |
| LLM | API LLM (model kecil untuk klasifikasi, besar untuk brief) | Pasang batas biaya harian, output JSON tervalidasi (Pydantic) |
| Orkestrasi agent | Python biasa; LangGraph bila alur makin rumit | |
| Data pasar | API exchange, CoinGecko | Cek limit free tier |
| Data DeFi / on-chain | DefiLlama, Dune, Etherscan; Arkham/Nansen opsional | |
| Screening token | GoPlus, DEX Screener, Token Sniffer | Alat bantu, bukan jaminan aman |
| Berita / sosial | RSS media crypto, Telegram, Reddit API | X API berbayar, tunda |
| Makro | FRED API | |
| Notifikasi | Telegram Bot | Brief, alert, sinyal |
| Deploy | Docker Compose, VPS atau mini PC | VPS lebih stabil untuk jalan 24 jam |
| Monitoring | Prometheus, Grafana, Uptime Kuma | |
| Akses aman | Tailscale atau WireGuard | |
| Kualitas | Git, pytest, GitHub Actions | Indikator dan sinyal wajib diuji |

## 11. Metrik Evaluasi

Expectancy per transaksi, profit factor, max drawdown, Sharpe/Sortino, selisih harga sinyal vs harga eksekusi manual, dan perbandingan dengan **beli-dan-tahan BTC**. Jika kalah dari benchmark ini secara konsisten, strategi dihentikan.

## 12. Risiko Utama

| Risiko | Mitigasi |
| --- | --- |
| Overfitting | Walk-forward, aturan sederhana |
| LLM mengarang | Wajib sumber, angka dari database |
| Data putus | Backfill otomatis dan alert |
| Sinyal diikuti tanpa berpikir | Tampilkan invalidasi dan rekam jejak sinyal |
| Regulasi atau API berubah | Cek berkala |

- Indodax, Tokocrypto
- Timeframe: 15 menit
- Server: mini PC
