"use client";

import { useState } from "react";
import {
  formatInputDisplay,
  parseInputNumeric,
  type NumericInputMode,
} from "@/lib/format";

interface FormattedNumberInputProps {
  value: string;
  onChange: (rawValue: string) => void;
  mode: NumericInputMode;
  unit?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function FormattedNumberInput({
  value,
  onChange,
  mode,
  unit,
  placeholder,
  required = false,
  disabled = false,
  className = "",
  ariaLabel,
}: FormattedNumberInputProps) {
  const [focused, setFocused] = useState(false);

  const displayValue = focused ? value : formatInputDisplay(value, mode);

  return (
    <div className={`relative flex items-center ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        value={displayValue}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        onFocus={(e) => {
          setFocused(true);
          window.requestAnimationFrame(() => {
            e.target.select();
          });
        }}
        onBlur={() => {
          setFocused(false);
          if (value.endsWith(".")) {
            onChange(value.slice(0, -1));
          }
        }}
        onChange={(e) => {
          const parsed = parseInputNumeric(e.target.value, mode);
          onChange(parsed);
        }}
        className={`w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono tabular-nums focus:border-emerald-500/60 focus:outline-none disabled:opacity-50 ${
          unit ? "pr-14" : ""
        }`}
      />
      {unit && (
        <span className="pointer-events-none absolute right-2.5 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-slate-300">
          {unit}
        </span>
      )}
    </div>
  );
}
