from __future__ import annotations

import threading
import time
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.analysis.indicators import compute_indicators, extract_latest_snapshot
from tio.analysis.liquidity import assess_liquidity
from tio.analysis.regime import classify_regime
from tio.collector.base import SUPPORTED_TIMEFRAMES
from tio.collector.live import LiveMarketService
from tio.config import AppConfig, load_app_config
from tio.db.models import Asset, NewsItem
from tio.journal.service import JournalService
from tio.research.llm import LLMClient, RealtimeLLMExplanation, _fmt_coin, _fmt_price
from tio.risk.advisor import RiskAdvisor
from tio.strategies.engine import get_builtin_strategies

_llm_lock = threading.Lock()
_llm_cache: dict[tuple[str, str, str, str, float], tuple[float, RealtimeLLMExplanation]] = {}
LLM_EXPLANATION_TTL_SECONDS = 90.0


def _round_px(val: float) -> float:
    if abs(val) < 1.0:
        return round(val, 8)
    if abs(val) < 100.0:
        return round(val, 6)
    return round(val, 4)


class RealtimeAdvisorService:
    """Computes realtime multi-layer quantitative trade plans + optional Gemini AI explanations."""

    def __init__(self, config: AppConfig | None = None) -> None:
        self.config = config or load_app_config()
        self.live_market = LiveMarketService()
        self.journal = JournalService(config=self.config)
        self.risk_advisor = RiskAdvisor(config=self.config.risk)
        self.strategies = get_builtin_strategies()
        self.llm = LLMClient()

    def analyze(
        self,
        db: Session,
        *,
        exchange: str,
        symbol: str,
        timeframe: str = "15m",
        live: bool = False,
        include_llm: bool = False,
        force_llm: bool = False,
    ) -> dict[str, Any]:
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe: {timeframe}")

        if live:
            self.live_market.refresh_live_candles(
                db,
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
                limit=260,
            )

        raw_df = self.live_market.load_candles_for_timeframe(
            db,
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            limit=260,
            include_forming=True,
        )
        if raw_df.empty:
            raise LookupError(f"Belum ada data candle untuk {exchange} {symbol} ({timeframe}).")

        closed_df = raw_df[raw_df["is_closed"].astype(bool)].copy()
        if closed_df.empty:
            closed_df = raw_df.copy()

        ind_df = compute_indicators(closed_df, timeframe=timeframe, strict_closed=True)
        if ind_df.empty:
            raise LookupError(f"Data candle closed belum cukup untuk {exchange} {symbol}.")

        latest_row = ind_df.iloc[-1]
        snap = extract_latest_snapshot(ind_df)
        regime_info = classify_regime(latest_row)

        live_ticker = self.live_market.get_live_ticker(
            db, exchange=exchange, symbol=symbol, live=live
        )
        orderbook = self.live_market.get_live_orderbook(
            db, exchange=exchange, symbol=symbol, live=live
        )

        closed_price = float(latest_row["close"])
        current_price = (
            live_ticker.last_price
            if live_ticker is not None and live_ticker.last_price > 0
            else closed_price
        )
        atr = float(snap.get("atr_14") or (closed_price * 0.01))
        if atr <= 0:
            atr = max(closed_price * 0.008, 1e-6)

        rsi = float(snap.get("rsi_14") or 50.0)
        adx = float(snap.get("adx_14") or 0.0)
        vol_z = float(snap.get("volume_zscore_20") or 0.0)
        vwap = float(snap.get("vwap_20") or closed_price)
        support_20 = float(snap.get("support_20") or (closed_price - 2.0 * atr))
        resistance_20 = float(snap.get("resistance_20") or (closed_price + 2.0 * atr))
        wyckoff_tag = str(snap.get("wyckoff_tag") or "NORMAL")

        # 1) Layer 1: Regime & Tren Besar
        if regime_info.regime == "TRENDING_UP":
            l1_status, l1_score = "PASS", 25
        elif regime_info.regime == "SIDEWAYS":
            l1_status, l1_score = "WATCH", 15
        else:
            l1_status, l1_score = "FAIL", 0
        layer_regime = {
            "layer": "regime",
            "title": "1. Regime & Tren Besar",
            "status": l1_status,
            "score": l1_score,
            "max_score": 25,
            "summary": regime_info.reason,
            "metrics": {
                "regime": regime_info.regime,
                "adx_14": round(adx, 2),
                "above_ma_200": regime_info.above_ma_200,
                "realized_vol_20": regime_info.realized_vol_20,
            },
        }

        # 2) Layer 2: Strategi & Momentum (rule-based Strategy Cards on closed candle)
        last_idx = len(ind_df) - 1
        matched_candidate = None
        for strat in self.strategies:
            cand = strat.evaluate_bar(
                ind_df,
                last_idx,
                regime=regime_info.regime,
                risk_config=self.config.risk,
            )
            if cand is not None:
                matched_candidate = cand
                break

        if matched_candidate is not None:
            l2_status, l2_score = "PASS", 25
            l2_summary = (
                f"Strategi {matched_candidate.strategy_slug} terpicu pada candle close: "
                + "; ".join(matched_candidate.reasons[:2])
            )
        elif regime_info.regime == "TRENDING_UP" and rsi < 72:
            l2_status, l2_score = "WATCH", 14
            l2_summary = (
                f"Tren naik sehat (RSI {rsi:.1f}), menunggu pemicu breakout Donchian / crossover EMA."
            )
        elif regime_info.regime == "SIDEWAYS" and rsi <= 42:
            l2_status, l2_score = "WATCH", 14
            l2_summary = (
                f"Pasar sideways (RSI {rsi:.1f}), mendekati area pantulan bawah (syarat RSI <= 32)."
            )
        else:
            l2_status, l2_score = "FAIL" if regime_info.regime in {"RISK_OFF", "TRENDING_DOWN"} else "WATCH", 5
            l2_summary = f"Belum ada pemicu strategi aktif (RSI={rsi:.1f}, Regime={regime_info.regime})."

        layer_strategy = {
            "layer": "strategy",
            "title": "2. Setup Strategi & Momentum",
            "status": l2_status,
            "score": l2_score,
            "max_score": 25,
            "summary": l2_summary,
            "metrics": {
                "matched_strategy": matched_candidate.strategy_slug if matched_candidate else None,
                "rsi_14": round(rsi, 2),
                "bb_lower": snap.get("bb_lower"),
                "donchian_high_20": snap.get("donchian_high_20"),
            },
        }

        # 3) Layer 3: Volume & Struktur Pasar
        if vol_z >= 0.5 and closed_price >= vwap and wyckoff_tag != "EFFORT_NO_RESULT":
            l3_status, l3_score = "PASS", 20
            l3_summary = (
                f"Volume terkonfirmasi (z-score {vol_z:.2f}), harga di atas VWAP, Wyckoff={wyckoff_tag}."
            )
        elif vol_z >= -0.3:
            l3_status, l3_score = "WATCH", 11
            l3_summary = (
                f"Volume normal (z-score {vol_z:.2f}), struktur Wyckoff={wyckoff_tag}."
            )
        else:
            l3_status, l3_score = "FAIL", 4
            l3_summary = f"Volume sepi (z-score {vol_z:.2f}), rawan sinyal palsu."

        layer_volume = {
            "layer": "volume",
            "title": "3. Volume & Struktur Pasar",
            "status": l3_status,
            "score": l3_score,
            "max_score": 20,
            "summary": l3_summary,
            "metrics": {
                "volume_zscore_20": round(vol_z, 2),
                "vwap_20": round(vwap, 4),
                "support_20": round(support_20, 4),
                "resistance_20": round(resistance_20, 4),
                "wyckoff_tag": wyckoff_tag,
            },
        }

        # 4) Layer 4: Likuiditas & Slippage
        asset_row = db.scalar(
            select(Asset).where(Asset.exchange == exchange, Asset.symbol == symbol)
        )
        base_asset = asset_row.base_asset if asset_row else symbol.split("/")[0]
        quote_asset = (
            asset_row.quote_asset
            if asset_row
            else (symbol.split("/")[1] if "/" in symbol else "IDR")
        )

        liquidity_failed = False
        if orderbook is not None:
            liq = assess_liquidity(
                orderbook, quote_asset=quote_asset, config=self.config.liquidity
            )
            if liq.is_tradable:
                l4_status, l4_score = "PASS", 15
                l4_summary = (
                    f"Likuiditas sehat: spread {liq.spread_bps} bps, est. slippage {liq.estimated_slippage_bps} bps."
                )
            else:
                l4_status, l4_score = "FAIL", 0
                l4_summary = "; ".join(liq.reasons)
                liquidity_failed = True
            liq_metrics = {
                "spread_bps": liq.spread_bps,
                "bid_depth_1pct": liq.bid_depth_1pct,
                "ask_depth_1pct": liq.ask_depth_1pct,
                "estimated_slippage_bps": liq.estimated_slippage_bps,
            }
        else:
            spread_est = live_ticker.spread_bps if live_ticker else None
            if spread_est is not None and spread_est <= self.config.liquidity.max_spread_bps:
                l4_status, l4_score = "PASS", 12
                l4_summary = f"Spread ticker terpantau wajar ({spread_est:.1f} bps)."
            else:
                l4_status, l4_score = "WATCH", 8
                l4_summary = "Orderbook live belum dimuat (mode offline/simulasi)."
            liq_metrics = {"spread_bps": spread_est}

        layer_liquidity = {
            "layer": "liquidity",
            "title": "4. Likuiditas & Slippage",
            "status": l4_status,
            "score": l4_score,
            "max_score": 15,
            "summary": l4_summary,
            "metrics": liq_metrics,
        }

        # 5) Compute Reference Trade Plan & Layer 5: Risk Sizing
        if matched_candidate is not None:
            entry_px = matched_candidate.entry_price
            inv_px = matched_candidate.invalidation_price
            tp1_px = matched_candidate.target_price
            tp2_px = _round_px(entry_px + (tp1_px - entry_px) * 1.5)
            strat_label = matched_candidate.strategy_slug
        else:
            # Reference plan anchored to current market + support/ATR so user still sees safe levels
            entry_px = _round_px(current_price)
            inv_px = _round_px(
                max(
                    1e-8,
                    min(
                        entry_px - self.config.risk.atr_stop_multiplier * atr,
                        support_20 - 0.5 * atr,
                    ),
                )
            )
            if inv_px >= entry_px:
                inv_px = _round_px(entry_px * 0.975)
            tp1_px = _round_px(entry_px + self.config.risk.atr_target_multiplier * atr)
            tp2_px = _round_px(entry_px + (self.config.risk.atr_target_multiplier + 1.5) * atr)
            strat_label = (
                "sideways_rsi_bb" if regime_info.regime == "SIDEWAYS" else "trend_donchian_ma"
            )

        portfolio_state = self.journal.current_risk_state(db, is_demo=False)
        advice = self.risk_advisor.advise(
            base_asset=base_asset,
            quote_asset=quote_asset,
            entry_price=entry_px,
            invalidation_price=inv_px,
            target_price=tp1_px,
            regime=regime_info.regime,
            portfolio=portfolio_state,
        )

        if advice.is_blocked_by_warning:
            l5_status, l5_score = "FAIL", 0
            l5_summary = "; ".join(advice.warnings)
        elif advice.risk_reward_ratio >= 1.5:
            l5_status, l5_score = "PASS", 15
            l5_summary = (
                f"Risk:Reward 1:{advice.risk_reward_ratio:.2f} sehat dengan risiko "
                f"{advice.risk_per_trade_pct}% modal."
            )
        else:
            l5_status, l5_score = "WATCH", 8
            l5_summary = f"Risk:Reward 1:{advice.risk_reward_ratio:.2f} (idealnya >= 1:1.5)."

        layer_risk = {
            "layer": "risk",
            "title": "5. Manajemen Risiko & Sizing",
            "status": l5_status,
            "score": l5_score,
            "max_score": 15,
            "summary": l5_summary,
            "metrics": {
                "risk_per_trade_pct": advice.risk_per_trade_pct,
                "risk_reward_ratio": advice.risk_reward_ratio,
                "suggested_quantity": advice.suggested_quantity,
                "warnings": advice.warnings,
            },
        }

        layers = [layer_regime, layer_strategy, layer_volume, layer_liquidity, layer_risk]
        readiness_score = min(100, sum(int(layer["score"]) for layer in layers))

        waiting_conditions: list[str] = []
        ma200_raw = snap.get("ma_200")
        ma200_price = float(ma200_raw) if ma200_raw is not None else None
        distance_to_ma200_pct = (
            round(((current_price - ma200_price) / ma200_price) * 100.0, 2)
            if ma200_price and ma200_price > 0
            else None
        )
        ma200_locked = bool(
            ma200_price is not None
            and current_price < ma200_price
            and regime_info.regime != "SIDEWAYS"
        )

        if regime_info.regime == "RISK_OFF":
            waiting_conditions.append("Menunggu volatilitas pasar mereda dari mode RISK_OFF.")
        elif regime_info.regime == "TRENDING_DOWN" or ma200_locked:
            waiting_conditions.append(
                f"Harga ({_fmt_price(current_price, symbol)}) masih di bawah MA 200 "
                f"({_fmt_price(ma200_price, symbol)}) — kunci anti-FOMO aktif, tunggu tembus & close di atas MA 200."
                if ma200_price
                else "Harga masih di bawah tren utama; tunggu pembalikan naik."
            )
        if matched_candidate is None:
            if regime_info.regime == "SIDEWAYS":
                waiting_conditions.append(
                    f"Menunggu RSI turun ke <= 32 (saat ini {rsi:.1f}) & harga menyentuh area Lower BB."
                )
            else:
                dh = snap.get("donchian_high_20")
                waiting_conditions.append(
                    f"Menunggu candle close menembus breakout Donchian 20 ({_fmt_price(dh, symbol)}) "
                    f"atau crossover EMA 20/50."
                )
        if vol_z < 0.5:
            waiting_conditions.append(
                f"Menunggu konfirmasi Volume Z-Score >= 0.5 (saat ini {vol_z:.2f})."
            )
        if advice.risk_reward_ratio < 1.5:
            waiting_conditions.append(
                f"Menunggu jarak R:R >= 1:1.5 (saat ini 1:{advice.risk_reward_ratio:.2f})."
            )

        if regime_info.regime == "RISK_OFF" or advice.is_blocked_by_warning or liquidity_failed:
            verdict = "AVOID"
            action_label = "HINDARI / SIAGA RISIKO"
        elif ma200_locked or regime_info.regime == "TRENDING_DOWN":
            verdict = "WATCH_WAIT"
            action_label = "PANTAU & TUNGGU (DI BAWAH MA 200)"
        elif (
            matched_candidate is not None and advice.risk_reward_ratio >= 1.2
        ) or (
            readiness_score >= 75
            and regime_info.regime in {"TRENDING_UP", "SIDEWAYS"}
            and advice.risk_reward_ratio >= 1.5
        ):
            verdict = "BUY_SETUP"
            action_label = "SIAP OPEN POSISI (BUY)"
        else:
            verdict = "WATCH_WAIT"
            action_label = "PANTAU & TUNGGU KONFIRMASI"

        fee_rate, tax_rate = self.journal._default_fee_tax_rates(exchange)
        est_fee_tax = round(advice.suggested_notional_quote * (fee_rate + tax_rate), 4)
        max_loss_quote = round(advice.risk_amount_quote + est_fee_tax * 2, 4)
        target_1_pct = round(((tp1_px - entry_px) / entry_px) * 100.0, 2) if entry_px > 0 else 0.0
        one_side_cost = fee_rate + tax_rate
        break_even_price = _round_px(
            entry_px * (1.0 + one_side_cost) / max(1.0 - one_side_cost, 0.01)
        )
        round_trip_cost_pct = (
            round(((break_even_price - entry_px) / entry_px) * 100.0, 2)
            if entry_px > 0
            else 0.0
        )
        trigger_price_bullish = _round_px(
            max(resistance_20, ma200_price or 0.0) if current_price < (ma200_price or 0.0) else entry_px
        )

        trade_plan = {
            "action_label": action_label,
            "strategy_recommended": strat_label,
            "is_closed_candle_confirmed": matched_candidate is not None,
            "current_price": _round_px(current_price),
            "closed_candle_price": _round_px(closed_price),
            "entry_price": _round_px(entry_px),
            "entry_zone_low": _round_px(max(1e-8, entry_px - 0.35 * atr)),
            "entry_zone_high": _round_px(entry_px + 0.25 * atr),
            "invalidation_price": _round_px(inv_px),
            "target_price_1": _round_px(tp1_px),
            "target_price_2": _round_px(tp2_px),
            "support_level": _round_px(support_20),
            "resistance_level": _round_px(resistance_20),
            "ma200_price": _round_px(ma200_price) if ma200_price else None,
            "distance_to_ma200_pct": distance_to_ma200_pct,
            "ma200_locked": ma200_locked,
            "break_even_price": break_even_price,
            "round_trip_cost_pct": round_trip_cost_pct,
            "trigger_price_bullish": trigger_price_bullish,
            "risk_reward_ratio": advice.risk_reward_ratio,
            "stop_distance_pct": advice.stop_distance_pct,
            "target_1_pct": target_1_pct,
            "risk_per_trade_pct": advice.risk_per_trade_pct,
            "suggested_quantity": advice.suggested_quantity,
            "suggested_notional_quote": advice.suggested_notional_quote,
            "suggested_allocation_pct": advice.suggested_allocation_pct,
            "estimated_fee_tax_quote": est_fee_tax,
            "max_loss_quote": max_loss_quote,
            "warnings": advice.warnings,
        }

        stages = {
            "stage_1_filter": {
                "status": "BLOCKED"
                if verdict == "AVOID"
                else ("READY" if verdict == "BUY_SETUP" else "LOCKED_WAIT"),
                "ma200_locked": ma200_locked,
                "distance_to_ma200_pct": distance_to_ma200_pct,
                "readiness_score": readiness_score,
                "min_score_required": 75,
                "summary": (
                    "Lolos seluruh filter kondisi & tren."
                    if verdict == "BUY_SETUP"
                    else (waiting_conditions[0] if waiting_conditions else regime_info.reason)
                ),
            },
            "stage_2_plan": {
                "break_even_price": break_even_price,
                "round_trip_cost_pct": round_trip_cost_pct,
                "trigger_price_bullish": trigger_price_bullish,
                "trigger_price_invalidation": round(inv_px, 6),
                "risk_per_trade_pct": advice.risk_per_trade_pct,
                "atr_stop_multiplier": self.config.risk.atr_stop_multiplier,
            },
            "stage_3_execution": {
                "can_execute_now": verdict == "BUY_SETUP",
                "recommended_mode": "DEMO_OR_MANUAL" if verdict == "BUY_SETUP" else "DEMO_FIRST",
                "checklist": [
                    f"Skor kesiapan >= 75 dan tidak terkunci MA 200 (saat ini {readiness_score}/100)",
                    f"Ukuran posisi sesuai risiko {advice.risk_per_trade_pct}% ({_fmt_coin(advice.suggested_quantity, symbol)})",
                    f"Stop Loss wajib disiapkan di {_fmt_price(inv_px, symbol)} (-{advice.stop_distance_pct}%)",
                    f"Target di atas harga break-even ({_fmt_price(break_even_price, symbol)}, biaya +{round_trip_cost_pct}%)",
                ],
            },
        }

        recent_news = db.scalars(
            select(NewsItem).order_by(NewsItem.published_at.desc()).limit(4)
        ).all()
        facts_for_llm = {
            "exchange": exchange,
            "symbol": symbol,
            "timeframe": timeframe,
            "verdict": verdict,
            "readiness_score": readiness_score,
            "regime": regime_info.regime,
            "indicators": snap,
            "trade_plan": trade_plan,
            "waiting_conditions": waiting_conditions,
            "layers_summary": [
                {"title": layer["title"], "status": layer["status"], "summary": layer["summary"]}
                for layer in layers
            ],
            "news_context": [
                {"title": n.title, "sentiment": n.sentiment, "sector": n.sector}
                for n in recent_news
            ],
        }

        price_bucket = (
            round(current_price, 6)
            if current_price < 1.0
            else round(current_price, -4 if current_price > 100_000 else 1)
        )
        cache_key = (exchange, symbol, timeframe, verdict, float(price_bucket))
        now_mono = time.monotonic()

        llm_explanation: RealtimeLLMExplanation | None = None
        if not force_llm:
            with _llm_lock:
                cached_entry = _llm_cache.get(cache_key)
                if cached_entry is not None and (now_mono - cached_entry[0]) < LLM_EXPLANATION_TTL_SECONDS:
                    llm_explanation = cached_entry[1]

        if llm_explanation is None:
            if include_llm or force_llm:
                llm_explanation = self.llm.explain_realtime_analysis(
                    db, analysis_payload=facts_for_llm
                )
                if llm_explanation.used_llm:
                    with _llm_lock:
                        _llm_cache[cache_key] = (now_mono, llm_explanation)
            else:
                llm_explanation = self.llm._deterministic_realtime_explanation(facts_for_llm)

        return {
            "exchange": exchange,
            "symbol": symbol,
            "timeframe": timeframe,
            "generated_at": datetime.now(UTC),
            "verdict": verdict,
            "action_label": action_label,
            "readiness_score": readiness_score,
            "regime": regime_info.regime,
            "regime_reason": regime_info.reason,
            "latest_indicators": snap,
            "layers": layers,
            "waiting_conditions": waiting_conditions,
            "trade_plan": trade_plan,
            "stages": stages,
            "llm_explanation": llm_explanation.model_dump(),
        }
