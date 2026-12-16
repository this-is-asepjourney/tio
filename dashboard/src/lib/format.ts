export interface PairParts {
  base: string;
  quote: string;
}

export interface CurrencyFormatOptions {
  compact?: boolean;
  signed?: boolean;
  showSymbol?: boolean;
  trimZeros?: boolean;
}

export interface CoinFormatOptions {
  compact?: boolean;
  showSymbol?: boolean;
}

export interface PercentFormatOptions {
  signed?: boolean;
  digits?: number;
}

export function parsePair(symbol?: string): PairParts {
  if (!symbol) return { base: "", quote: "IDR" };
  const cleaned = symbol.trim().toUpperCase();
  if (cleaned.includes("/")) {
    const [base, quote] = cleaned.split("/");
    return {
      base: base?.trim() || "",
      quote: quote?.trim() || "IDR",
    };
  }
  return { base: cleaned, quote: "IDR" };
}

function formatLocale(
  value: number,
  locale: "id-ID" | "en-US",
  minDigits: number,
  maxDigits: number
): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(value);
}

export function formatCurrency(
  val: number | null | undefined,
  quote = "IDR",
  opts: CurrencyFormatOptions = {}
): string {
  if (val === null || val === undefined || Number.isNaN(val) || !Number.isFinite(val)) {
    return "-";
  }

  const {
    compact = false,
    signed = false,
    showSymbol = true,
    trimZeros = false,
  } = opts;

  const q = (quote || "IDR").trim().toUpperCase();
  const isNeg = val < 0;
  const abs = Math.abs(val);
  const signPrefix = isNeg ? "-" : signed && val > 0 ? "+" : "";

  if (q === "IDR") {
    const prefix = showSymbol ? "Rp " : "";
    let body: string;

    if (compact) {
      if (abs >= 1e12) {
        const scaled = abs / 1e12;
        body = `${formatLocale(scaled, "id-ID", trimZeros ? 0 : 2, 2)} T`;
      } else if (abs >= 1e9) {
        const scaled = abs / 1e9;
        body = `${formatLocale(scaled, "id-ID", trimZeros ? 0 : 2, 2)} M`;
      } else if (abs >= 1e6) {
        const scaled = abs / 1e6;
        body = `${formatLocale(scaled, "id-ID", trimZeros ? 0 : 2, 2)} jt`;
      } else if (abs >= 100_000) {
        const scaled = abs / 1e3;
        body = `${formatLocale(scaled, "id-ID", 0, 1)} rb`;
      } else if (abs >= 1_000) {
        body = formatLocale(abs, "id-ID", 0, 0);
      } else if (abs >= 1) {
        body = formatLocale(abs, "id-ID", 0, 2);
      } else if (abs >= 0.01) {
        body = formatLocale(abs, "id-ID", 0, 6);
      } else {
        body = formatLocale(abs, "id-ID", 0, 8);
      }
    } else {
      if (abs >= 1_000) {
        body = formatLocale(abs, "id-ID", 0, 0);
      } else if (abs >= 1) {
        body = formatLocale(abs, "id-ID", 0, 2);
      } else if (abs >= 0.01) {
        body = formatLocale(abs, "id-ID", 0, 6);
      } else {
        body = formatLocale(abs, "id-ID", 0, 8);
      }
    }

    return `${signPrefix}${prefix}${body}`;
  }

  // USD or USDT / other crypto quotes use en-US formatting (1,234.56)
  let body: string;
  if (compact && abs >= 1e9) {
    body = `${formatLocale(abs / 1e9, "en-US", 0, 2)}B`;
  } else if (compact && abs >= 1e6) {
    body = `${formatLocale(abs / 1e6, "en-US", 0, 2)}M`;
  } else if (compact && abs >= 100_000) {
    body = `${formatLocale(abs / 1e3, "en-US", 0, 2)}K`;
  } else if (abs >= 10) {
    body = formatLocale(abs, "en-US", trimZeros ? 0 : 2, 2);
  } else if (abs >= 1) {
    body = formatLocale(abs, "en-US", trimZeros ? 0 : 2, 4);
  } else if (abs >= 0.01) {
    body = formatLocale(abs, "en-US", 0, 6);
  } else if (abs > 0) {
    body = formatLocale(abs, "en-US", 0, 8);
  } else {
    body = formatLocale(0, "en-US", trimZeros ? 0 : 2, 2);
  }

  if (!showSymbol) {
    return `${signPrefix}${body}`;
  }
  if (q === "USD") {
    return `${signPrefix}$${body}`;
  }
  return `${signPrefix}${body} ${q}`;
}

export function formatPrice(
  val: number | null | undefined,
  symbol?: string,
  opts: CurrencyFormatOptions = {}
): string {
  const { quote } = parsePair(symbol);
  return formatCurrency(val, quote, opts);
}

export function formatChartPrice(val: number, symbol?: string): string {
  if (Number.isNaN(val) || !Number.isFinite(val)) return "-";
  const { quote } = parsePair(symbol);
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";

  if (quote === "IDR") {
    if (abs >= 1e12) {
      return `${sign}${formatLocale(abs / 1e12, "id-ID", 0, 2)} T`;
    }
    if (abs >= 1e9) {
      return `${sign}${formatLocale(abs / 1e9, "id-ID", 0, 3)} M`;
    }
    if (abs >= 1e6) {
      return `${sign}${formatLocale(abs / 1e6, "id-ID", 0, 2)} jt`;
    }
    if (abs >= 100_000) {
      return `${sign}${formatLocale(abs / 1e3, "id-ID", 0, 1)} rb`;
    }
    if (abs >= 1_000) {
      return `${sign}${formatLocale(abs, "id-ID", 0, 0)}`;
    }
    if (abs >= 1) {
      return `${sign}${formatLocale(abs, "id-ID", 0, 2)}`;
    }
    if (abs >= 0.01) {
      return `${sign}${formatLocale(abs, "id-ID", 0, 6)}`;
    }
    return `${sign}${formatLocale(abs, "id-ID", 0, 8)}`;
  }

  // USDT / USD
  if (abs >= 1e9) {
    return `${sign}${formatLocale(abs / 1e9, "en-US", 0, 2)}B`;
  }
  if (abs >= 1e6) {
    return `${sign}${formatLocale(abs / 1e6, "en-US", 0, 2)}M`;
  }
  if (abs >= 100_000) {
    return `${sign}${formatLocale(abs / 1e3, "en-US", 0, 2)}K`;
  }
  if (abs >= 1_000) {
    return `${sign}${formatLocale(abs, "en-US", 0, 2)}`;
  }
  if (abs >= 10) {
    return `${sign}${formatLocale(abs, "en-US", 2, 2)}`;
  }
  if (abs >= 1) {
    return `${sign}${formatLocale(abs, "en-US", 2, 4)}`;
  }
  if (abs >= 0.01) {
    return `${sign}${formatLocale(abs, "en-US", 0, 6)}`;
  }
  return `${sign}${formatLocale(abs, "en-US", 0, 8)}`;
}

export function formatCoin(
  qty: number | null | undefined,
  symbolOrBase?: string,
  opts: CoinFormatOptions = {}
): string {
  if (qty === null || qty === undefined || Number.isNaN(qty) || !Number.isFinite(qty)) {
    return "-";
  }
  const { compact = false, showSymbol = true } = opts;
  const { base } = parsePair(symbolOrBase);
  const abs = Math.abs(qty);
  const sign = qty < 0 ? "-" : "";

  let body: string;
  if (compact && abs >= 1e6) {
    body = `${formatLocale(abs / 1e6, "en-US", 0, 2)}M`;
  } else if (compact && abs >= 1e4) {
    body = `${formatLocale(abs / 1e3, "en-US", 0, 2)}K`;
  } else if (abs >= 1_000) {
    body = formatLocale(abs, "en-US", 0, 2);
  } else if (abs >= 1) {
    body = formatLocale(abs, "en-US", 0, 4);
  } else if (abs >= 0.001) {
    body = formatLocale(abs, "en-US", 0, 6);
  } else if (abs > 0) {
    body = formatLocale(abs, "en-US", 0, 8);
  } else {
    body = "0";
  }

  return showSymbol && base ? `${sign}${body} ${base}` : `${sign}${body}`;
}

export function formatPercent(
  val: number | null | undefined,
  opts: PercentFormatOptions = {}
): string {
  if (val === null || val === undefined || Number.isNaN(val) || !Number.isFinite(val)) {
    return "-";
  }
  const { signed = false, digits = 2 } = opts;
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(digits)}%`;
}

export function roundPriceForPreset(price: number, quote = "IDR"): number {
  if (!Number.isFinite(price) || price <= 0) return price;
  const q = (quote || "IDR").trim().toUpperCase();
  if (q === "IDR") {
    if (price >= 1_000) return Math.round(price);
    if (price >= 1) return Number(price.toFixed(2));
    if (price >= 0.01) return Number(price.toFixed(6));
    return Number(price.toFixed(8));
  }
  if (price >= 10) return Number(price.toFixed(2));
  if (price >= 1) return Number(price.toFixed(4));
  if (price >= 0.01) return Number(price.toFixed(6));
  return Number(price.toFixed(8));
}

export type NumericInputMode = "IDR" | "USDT" | "COIN";

export function formatInputDisplay(raw: string, mode: NumericInputMode): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const num = Number(trimmed);
  if (Number.isNaN(num) || !Number.isFinite(num)) return trimmed;

  const isNeg = trimmed.startsWith("-");
  const unsigned = isNeg ? trimmed.slice(1) : trimmed;
  const [intPart = "0", decPart] = unsigned.split(".");
  const intNum = Number(intPart || "0");

  if (mode === "IDR") {
    const groupedInt = formatLocale(intNum, "id-ID", 0, 0);
    const dec = decPart !== undefined ? `,${decPart}` : "";
    return `${isNeg ? "-" : ""}${groupedInt}${dec}`;
  }

  // USDT or COIN: en-US grouping with dot decimal
  const groupedInt = formatLocale(intNum, "en-US", 0, 0);
  const dec = decPart !== undefined ? `.${decPart}` : "";
  return `${isNeg ? "-" : ""}${groupedInt}${dec}`;
}

export function parseInputNumeric(input: string, mode: NumericInputMode): string {
  // Strip currency labels, coin symbols, spaces
  let cleaned = input.replace(/[^\d.,-]/g, "");
  if (!cleaned) return "";

  const isNeg = cleaned.startsWith("-");
  cleaned = cleaned.replace(/-/g, "");

  const dotCount = (cleaned.match(/\./g) || []).length;
  const commaCount = (cleaned.match(/,/g) || []).length;

  let normalized = cleaned;
  if (mode === "IDR") {
    if (dotCount > 0 && commaCount > 0) {
      // e.g. 866.374.000,5 -> strip thousand dots, comma becomes decimal
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else if (dotCount > 1) {
      // e.g. 866.374.000 -> strip thousand dots
      normalized = cleaned.replace(/\./g, "");
    } else if (commaCount === 1) {
      // e.g. 245,5 -> decimal comma
      normalized = cleaned.replace(",", ".");
    } else if (commaCount > 1) {
      normalized = cleaned.replace(/,/g, "");
    }
  } else {
    // USDT or COIN
    if (dotCount > 0 && commaCount > 0) {
      // e.g. 86,613.50 -> strip thousand commas
      normalized = cleaned.replace(/,/g, "");
    } else if (commaCount > 1) {
      normalized = cleaned.replace(/,/g, "");
    } else if (commaCount === 1) {
      // Support Indonesian users typing 0,046169 as decimal comma
      normalized = cleaned.replace(",", ".");
    } else if (dotCount > 1) {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  // Keep at most one decimal point
  const firstDot = normalized.indexOf(".");
  if (firstDot >= 0) {
    normalized =
      normalized.slice(0, firstDot + 1) + normalized.slice(firstDot + 1).replace(/\./g, "");
  }

  return `${isNeg ? "-" : ""}${normalized}`;
}
