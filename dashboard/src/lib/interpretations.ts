export interface MetricInterpretation {
  label: string;
  tone: "emerald" | "amber" | "rose" | "sky" | "slate";
  hint: string;
}

export function interpretRegime(regime: string): MetricInterpretation {
  switch (regime) {
    case "TRENDING_UP":
      return {
        label: "Tren Naik Kuat",
        tone: "emerald",
        hint: "Pembeli dominan & harga di atas MA 200. Strategi trend following aktif mencari breakout beli.",
      };
    case "TRENDING_DOWN":
      return {
        label: "Tren Turun",
        tone: "rose",
        hint: "Penjual mendominasi & harga di bawah MA 200. Disarankan bersabar (wait & see) untuk beli spot.",
      };
    case "RISK_OFF":
      return {
        label: "Volatilitas Ekstrem (Siaga)",
        tone: "rose",
        hint: "Pergerakan terlalu liar. Hindari membuka posisi baru sampai volatilitas mereda.",
      };
    default:
      return {
        label: "Datar / Konsolidasi",
        tone: "sky",
        hint: "Pasar belum punya tren kuat. Strategi Mean Reversion mencari pantulan di batas bawah.",
      };
  }
}

export function interpretRSI(rsi: number | null | undefined): MetricInterpretation {
  if (rsi === null || rsi === undefined || Number.isNaN(rsi)) {
    return { label: "Belum tersedia", tone: "slate", hint: "Menunggu cukup candle closed." };
  }
  if (rsi <= 32) {
    return {
      label: "Jenuh Jual (Oversold)",
      tone: "emerald",
      hint: "Harga sudah turun cukup dalam; rawan/berpotensi memantul naik.",
    };
  }
  if (rsi >= 70) {
    return {
      label: "Jenuh Beli (Overbought)",
      tone: "amber",
      hint: "Kenaikan sudah cukup panas; hati-hati mengejar harga di pucuk.",
    };
  }
  return {
    label: "Netral / Sehat",
    tone: "slate",
    hint: "Momentum berada di area normal (33–69), tidak ekstrem.",
  };
}

export function interpretADX(adx: number | null | undefined): MetricInterpretation {
  if (adx === null || adx === undefined || Number.isNaN(adx)) {
    return { label: "Belum tersedia", tone: "slate", hint: "Menunggu data ADX." };
  }
  if (adx >= 25) {
    return {
      label: "Tren Kuat (>=25)",
      tone: "emerald",
      hint: "Pergerakan punya tenaga tren yang jelas (bukan sekadar noise).",
    };
  }
  if (adx >= 20) {
    return {
      label: "Tren Mulai Terbentuk",
      tone: "sky",
      hint: "Pasar mulai memilih arah namun belum terlalu kuat.",
    };
  }
  return {
    label: "Tren Lemah / Datar",
    tone: "amber",
    hint: "Pasar cenderung sideways; sinyal breakout sering gagal.",
  };
}

export function interpretVolumeZ(vz: number | null | undefined): MetricInterpretation {
  if (vz === null || vz === undefined || Number.isNaN(vz)) {
    return { label: "Belum tersedia", tone: "slate", hint: "Menunggu data volume." };
  }
  if (vz >= 2.5) {
    return {
      label: "Lonjakan Ekstrem!",
      tone: "amber",
      hint: "Aktivitas transaksi jauh di atas normal (anomali volume).",
    };
  }
  if (vz >= 0.5) {
    return {
      label: "Ramai / Terkonfirmasi",
      tone: "emerald",
      hint: "Volume di atas rata-rata 20 candle, mendukung validitas pergerakan.",
    };
  }
  return {
    label: "Relatif Sepi",
    tone: "slate",
    hint: "Minat transaksi di bawah rata-rata; waspadai pergerakan semu.",
  };
}

export function interpretWyckoff(tag: string | undefined): MetricInterpretation {
  if (tag === "BREAKOUT_VOLUME") {
    return {
      label: "Breakout Terkonfirmasi",
      tone: "emerald",
      hint: "Harga menembus batas atas 20-bar disertai volume sehat.",
    };
  }
  if (tag === "CLIMAX_VOLUME") {
    return {
      label: "Volume Klimaks",
      tone: "amber",
      hint: "Ledakan volume tinggi — sering menandai titik kelelahan/balik arah.",
    };
  }
  if (tag === "EFFORT_NO_RESULT") {
    return {
      label: "Usaha Besar, Gerak Kecil",
      tone: "amber",
      hint: "Volume besar tapi harga tertahan; tanda ada penahanan order besar.",
    };
  }
  return {
    label: "Struktur Normal",
    tone: "slate",
    hint: "Tidak ada anomali volume vs rentang candle yang mencolok.",
  };
}

export function buildDecisionGuide(
  regime: string,
  rsi: number | null | undefined,
  adx: number | null | undefined,
  warnings: string[]
): { headline: string; action: string; tone: "emerald" | "amber" | "rose" | "sky" } {
  if (warnings.length > 0) {
    return {
      headline: "Prioritaskan Proteksi Modal (Ada Peringatan Risiko)",
      action:
        "Batas risiko portofolio sedang aktif. Sebaiknya jangan membuka posisi baru dengan uang asli dulu; gunakan Mode Demo untuk evaluasi strategi.",
      tone: "rose",
    };
  }
  if (regime === "RISK_OFF") {
    return {
      headline: "Tahan Diri — Kondisi Pasar RISK_OFF",
      action:
        "Volatilitas terlalu ekstrem bagi pemula. Tunggu pasar tenang dan kembali ke TRENDING_UP atau SIDEWAYS.",
      tone: "rose",
    };
  }
  if (regime === "TRENDING_UP") {
    const overheated = rsi !== null && rsi !== undefined && rsi >= 72;
    return {
      headline: overheated
        ? "Tren Naik Kuat, Namun RSI Mulai Panas"
        : "Kondisi Kondusif untuk Mengikuti Tren Naik",
      action: overheated
        ? "Tren masih naik, tapi jangan FOMO membeli di pucuk. Tunggu koreksi sehat atau latih entry di Mode Demo."
        : "Jika ada sinyal Trend Following aktif dengan jarak Stop Loss jelas, Anda bisa simulasikan entry di Mode Demo terlebih dulu.",
      tone: overheated ? "amber" : "emerald",
    };
  }
  if (regime === "TRENDING_DOWN") {
    return {
      headline: "Pasar Sedang Tren Turun — Mode Sabar (Wait & See)",
      action:
        "Untuk trading spot di Indodax/Tokocrypto, membeli saat tren turun berisiko tinggi. Tunggu tanda pembalikan arah.",
      tone: "amber",
    };
  }
  return {
    headline: `Pasar Konsolidasi (ADX ${adx?.toFixed(1) ?? "-"})`,
    action:
      "Harga bergerak dalam rentang datar. Hindari mengejar breakout; tunggu sinyal Mean Reversion di area batas bawah (RSI <= 32).",
    tone: "sky",
  };
}
