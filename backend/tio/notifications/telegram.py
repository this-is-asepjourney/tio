from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from tio.analysis.scanner import AnomalyAlert
from tio.collector.health import FreshnessReport
from tio.config import Settings, get_settings
from tio.db.models import Signal
from tio.db.session import log_system_event
from tio.research.llm import DailyMarketBrief


def format_signal_message(sig: Signal) -> str:
    advice = sig.risk_advice_json or {}
    reasons = "\n".join(f"- {r}" for r in (sig.reasons_json or []))
    warnings = advice.get("warnings") or []
    warnings_text = (
        "\n".join(f"⚠️ {w}" for w in warnings) if warnings else "Tidak ada peringatan risiko."
    )
    return (
        f"📊 *SINYAL AGENT TIO ({sig.direction})*\n"
        f"• Pair: `{sig.symbol}` ({sig.exchange.upper()}) | Timeframe: `{sig.timeframe}`\n"
        f"• Waktu Candle: `{sig.candle_time.strftime('%Y-%m-%d %H:%M UTC')}`\n"
        f"• Strategi: `{sig.strategy_slug}` | Regime/Tren: `{sig.regime}`\n"
        f"• Volume Z-Score: `{sig.volume_zscore:.2f}`\n"
        f"• Entry Referensi: `{sig.entry_price}`\n"
        f"• Level Invalidasi (Stop): `{sig.invalidation_price}`\n"
        f"• Target Referensi: `{sig.target_price}`\n"
        f"• Alasan:\n{reasons}\n"
        f"• Saran Risiko: Risiko `{advice.get('risk_per_trade_pct', 0.75)}%`, "
        f"Ukuran `{advice.get('suggested_quantity', 0)}`, "
        f"Alokasi `{advice.get('suggested_allocation_pct', 0)}%`, "
        f"R:R `{advice.get('risk_reward_ratio', 0)}`\n"
        f"• Peringatan:\n{warnings_text}\n"
        f"_Catatan: Keputusan & order dilakukan manual oleh pengguna._"
    )


def format_anomaly_message(alert: AnomalyAlert) -> str:
    return (
        f"🚨 *ANOMALI PASAR [{alert.severity}]*\n"
        f"• {alert.symbol} ({alert.exchange.upper()} {alert.timeframe})\n"
        f"• Tipe: `{alert.anomaly_type}` | Waktu: `{alert.candle_time.strftime('%Y-%m-%d %H:%M UTC')}`\n"
        f"• {alert.message}"
    )


def format_brief_message(brief: DailyMarketBrief) -> str:
    highlights = "\n".join(f"- {h}" for h in brief.signal_highlights[:5])
    reminders = "\n".join(f"- {r}" for r in brief.risk_reminders[:4])
    sources = ", ".join(brief.cited_sources) or "Database internal"
    return (
        f"🗞️ *{brief.headline}*\n\n"
        f"*Regime Pasar:*\n{brief.market_regime_summary}\n\n"
        f"*Sorotan Sinyal:*\n{highlights}\n\n"
        f"*Narasi:*\n{brief.narrative_summary}\n\n"
        f"*Pengingat Risiko:*\n{reminders}\n\n"
        f"_Sumber: {sources}_"
    )


def format_health_alert(report: FreshnessReport) -> str:
    return (
        f"🛑 *PERINGATAN DATA ({report.exchange.upper()} {report.symbol})*\n"
        f"• Sinyal ditahan otomatis.\n"
        f"• Alasan: {'; '.join(report.reasons)}"
    )


class TelegramNotifier:
    """Sends alerts via Telegram Bot API, or logs dry-run output when credentials are absent."""

    def __init__(self, settings: Settings | None = None, timeout_seconds: float = 10.0) -> None:
        self.settings = settings or get_settings()
        self._timeout = timeout_seconds

    @property
    def is_configured(self) -> bool:
        return bool(
            self.settings.telegram_bot_token.strip() and self.settings.telegram_chat_id.strip()
        )

    def send_text(
        self, text: str, *, db: Session | None = None, event_type: str = "telegram"
    ) -> bool:
        if not self.is_configured:
            if db is not None:
                log_system_event(
                    db,
                    module="telegram",
                    event_type=f"{event_type}_dry_run",
                    message=text[:500],
                    details={"full_text": text},
                )
            return False

        url = f"https://api.telegram.org/bot{self.settings.telegram_bot_token.strip()}/sendMessage"
        payload = {
            "chat_id": self.settings.telegram_chat_id.strip(),
            "text": text,
            "parse_mode": "Markdown",
            "disable_web_page_preview": True,
        }
        try:
            with httpx.Client(timeout=self._timeout) as client:
                resp = client.post(url, json=payload)
                resp.raise_for_status()
            return True
        except Exception as exc:
            if db is not None:
                log_system_event(
                    db,
                    level="ERROR",
                    module="telegram",
                    event_type="telegram_send_error",
                    message=f"Gagal kirim Telegram: {exc}",
                )
            return False
