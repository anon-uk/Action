import React, { useEffect, useState } from 'react';
import { clamp } from '../utils/timecode';

interface NumericInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  decimals?: number;
  onChange: (next: number) => void;
  ariaLabel?: string;
  width?: number | string;
}

/**
 * Editable numeric value box paired with every slider so editors can either
 * drag the slider OR click and type an exact number (Enter/Blur commits).
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  min,
  max,
  step = 1,
  suffix = '',
  decimals = 0,
  onChange,
  ariaLabel,
  width,
}) => {
  const formatVal = (n: number) => (decimals > 0 ? n.toFixed(decimals) : String(Math.round(n)));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(formatVal(value));

  useEffect(() => {
    if (!editing) {
      setDraft(formatVal(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editing]);

  const commit = () => {
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      const clamped = clamp(parsed, min, max);
      const rounded = step < 1 ? Math.round(clamped / step) * step : Math.round(clamped);
      onChange(Number(rounded.toFixed(decimals)));
    } else {
      setDraft(formatVal(value));
    }
    setEditing(false);
  };

  const maxChars = Math.max(formatVal(min).length, formatVal(max).length) + suffix.length;
  const resolvedWidth =
    width !== undefined
      ? width
      : suffix.length >= 3
        ? Math.max(76, Math.ceil(maxChars * 6.8) + 16)
        : undefined;

  return (
    <div className="fcp-num-input-wrap">
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        className="fcp-num-input"
        style={
          resolvedWidth !== undefined
            ? { width: resolvedWidth, minWidth: resolvedWidth }
            : undefined
        }
        value={editing ? draft : `${formatVal(value)}${suffix}`}
        onFocus={(e) => {
          setEditing(true);
          setDraft(formatVal(value));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(formatVal(value));
            setEditing(false);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clamp(Number((value + step).toFixed(decimals)), min, max));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(Number((value - step).toFixed(decimals)), min, max));
          }
        }}
      />
    </div>
  );
};
