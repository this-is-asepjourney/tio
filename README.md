# Agent Tio — Crypto Decision-Support Agent

Implementasi sistem agent pendukung keputusan trading crypto pribadi untuk **Indodax** dan **Tokocrypto** (timeframe `15m`, data publik tanpa API key, eksekusi manual).

## Prinsip Utama
1. **Indikator dihitung kode, LLM hanya merangkum.** Tidak ada angka yang dikarang LLM.
2. **Sinyal hanya dari candle yang sudah close.**
3. **Tanpa API key exchange** (hanya endpoint publik Indodax `/tradingview/history_v2`, `/api/depth/...` dan Tokocrypto via CCXT publik).
4. **Setiap sinyal tercatat** lengkap dengan alasan, level invalidasi, saran risiko, dan evaluasi hasil sesudahnya (`signal_outcomes`).
5. **Data basi atau putus = tidak ada sinyal.**

---

## Struktur Proyek
- `config/settings.yaml` — Watchlist Indodax & Tokocrypto, filter likuiditas, panduan risiko, biaya fee/pajak, dan RSS feeds.
- `backend/` — Python 3.11+ (`uv`), FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL + TimescaleDB (atau SQLite lokal), Collector, Analysis, Strategy Cards, Risk Advisor, Backtester + Walk-Forward, Research LLM (Gemini AI via OpenAI-compatible endpoint), Telegram Notifier, Journal, dan Scheduler (`Asia/Jakarta`).
- `dashboard/` — Next.js App Router + Tailwind CSS + TradingView Lightweight Charts v4.
- `docker-compose.yml` — Setup 24 jam untuk homelab mini PC (`tio-timescaledb`, `tio-backend`, `tio-worker`, `tio-dashboard`).

---

## Alokasi Port & Isolasi Homelab Mini PC (Bebas Bentrok)
Konfigurasi `docker-compose.yml` disesuaikan agar aman berjalan berdampingan dengan seluruh container homelab Anda (`Coolify :8000/:6001-6002`, `Nextcloud :8080`, `cAdvisor :8081`, `Dozzle :8095`, `Prometheus :9090`, `MinIO :9000/:9002`, `Telegraf :9273`, `PostgreSQL :5432`, `MySQL :3306`, `Node-RED :1880`, `Mosquitto :1883`, `Uptime Kuma :3001`, serta app `:3100`, `:3101`, `:3103`, `:3104`):

| Layanan Agent Tio | Port Host | Network & Resource Limit | Keterangan |
| --- | --- | --- | --- |
| `tio-backend` (FastAPI) | `8010` (`:8000` internal) | `tio_net` • `512m` RAM / `1.0` CPU | API & Swagger `http://100.78.113.53:8010/docs` |
| `tio-dashboard` (Next.js) | `3010` (`:3000` internal) | `tio_net` • `384m` RAM / `0.75` CPU | UI Dashboard (`NEXT_PUBLIC_API_BASE_URL=auto` ikut LAN/Tailscale/localhost) |
| `tio-worker` (Scheduler) | Tidak ekspos ke host | `tio_net` • `512m` RAM / `0.75` CPU | Polling 15m + healthcheck DB ping (`depends_on: backend healthy`) |
| `tio-timescaledb` (PG16) | Internal `5432` saja | `tio_net` • `512m` RAM / `1.0` CPU | Tidak bentrok `postgres:5432` host, `max_connections=40`, volume `tio_tio_pgdata` |

- **Network terisolasi (`tio_net`)**: DNS internal (`timescaledb`, `backend`, `worker`, `dashboard`) terpisah dari `coolify`, `postgres`, atau `redis` milik stack lain.
- **Log rotation (`json-file` max `10m` x 3 file)**: Menjaga SSD Mini PC & performa **Dozzle** (`:8095`).
- **Fleksibel via `.env`**: Jika ingin port web sejajar blok `310x`, cukup ubah `TIO_WEB_PORT=3102` atau `3105` di `.env` (CORS LAN/Tailscale sudah mendukung port dinamis).

---

## Quickstart Lokal (Tanpa Docker / Cepat dengan SQLite)

### 1. Backend (port `8010`)
```powershell
cd d:\repository\Tio\backend
uv sync --all-extras
uv run tio demo-seed
uv run tio serve
```
API berjalan di `http://127.0.0.1:8010` (dokumentasi interaktif di `http://127.0.0.1:8010/docs`).

Untuk backfill data publik asli dari Indodax & Tokocrypto:
```powershell
uv run tio backfill --bars 300
uv run tio collect
```

### 2. Dashboard Next.js
```powershell
cd d:\repository\Tio\dashboard
npm install
$env:NEXT_PUBLIC_API_BASE_URL="http://127.0.0.1:8010"
npm run dev
```
Buka `http://127.0.0.1:3000`.

---

## Konfigurasi Gemini AI & `.env`
Agent Tio memakai **Google Gemini AI** lewat endpoint OpenAI-compatible:
- `TIO_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/`
- `TIO_LLM_SMALL_MODEL=gemini-3.5-flash-lite` (klasifikasi berita RSS)
- `TIO_LLM_LARGE_MODEL=gemini-3.5-flash` (Daily Market Brief jam 07:00 WIB)
- `TIO_LLM_DAILY_BUDGET_USD=1.0` (batas biaya harian; fallback deterministik jika kosong/habis)
- **Telegram Bot:** Isi `TIO_TELEGRAM_BOT_TOKEN` dan `TIO_TELEGRAM_CHAT_ID` (jika kosong, pesan dicatat ke `system_logs` sebagai dry-run).

---

## Deployment Homelab Mini PC (Docker Compose + Tailscale / LAN)
1. Pastikan file `.env` di root repo sudah terisi `TIO_POSTGRES_USER`, `TIO_POSTGRES_PASSWORD`, `TIO_POSTGRES_DB`, `TIO_LLM_API_KEY`, `TIO_BIND_IP=0.0.0.0`, `NEXT_PUBLIC_API_BASE_URL=auto`, `TIO_API_PORT=8010`, `TIO_WEB_PORT=3010`, serta `TZ=Asia/Jakarta`.
2. Jalankan stack:
```powershell
docker compose up -d --build
```
3. Akses lewat **Tailscale VPN** (`100.78.113.53`) atau **LAN** (`192.168.25.105`):
   - Dashboard: `http://100.78.113.53:3010` (atau `http://192.168.25.105:3010`)
   - API Health (untuk Uptime Kuma): `http://100.78.113.53:8010/api/health`
   - Mode `NEXT_PUBLIC_API_BASE_URL=auto` membuat dashboard otomatis memanggil backend pada hostname yang sama (`100.78.113.53:8010`, `192.168.25.105:8010`, atau `127.0.0.1:8010`).

---

## Pengujian
```powershell
cd d:\repository\Tio\backend
uv run ruff check tio tests
uv run pytest -v
```

```powershell
cd d:\repository\Tio\dashboard
npm run build
```
