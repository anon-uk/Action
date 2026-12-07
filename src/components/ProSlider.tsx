import React, { useRef, useState } from 'react';
import { clamp } from '../utils/timecode';

interface ProSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (next: number) => void;
  title?: string;
  ariaLabel?: string;
  style?: React.CSSProperties;
}

/**
 * Tactile, precision pro-editor slider:
 * - Full 24px tall pointer-captured hit zone (never miss the thumb!)
 * - Live active track fill (automatically bipolar around 0 when min < 0 < max)
 * - Double-click anywhere on the track to instantly reset to defaultValue
 * - Hold Shift while dragging for 5x fine precision
 */
export const ProSlider: React.FC<ProSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  title,
  ariaLabel,
  style,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const range = Math.max(0.0001, max - min);
  const pct = clamp(((value - min) / range) * 100, 0, 100);
  const isBipolar = min < 0 && max > 0;
  const zeroPct = isBipolar ? ((0 - min) / range) * 100 : 0;

  const quantize = (raw: number) => {
    const c = clamp(raw, min, max);
    const snapped = Math.round(c / step) * step;
    const decimals = step < 1 ? Math.min(3, String(step).split('.')[1]?.length || 2) : 0;
    return Number(clamp(snapped, min, max).toFixed(decimals));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = trackRef.current;
    if (!el) return;

    el.setPointerCapture(e.pointerId);
    setDragging(true);

    const rect = el.getBoundingClientRect();
    const computeFromClientX = (clientX: number) => {
      const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      return quantize(min + ratio * range);
    };

    // Immediate jump if clicking on track (unless Shift held for relative fine nudge)
    let lastX = e.clientX;
    let currentVal = e.shiftKey ? value : computeFromClientX(e.clientX);
    if (!e.shiftKey) {
      onChange(currentVal);
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.shiftKey) {
        // Fine precision mode: 5x slower relative drag
        const dx = ev.clientX - lastX;
        lastX = ev.clientX;
        currentVal = clamp(currentVal + (dx / Math.max(1, rect.width)) * range * 0.2, min, max);
        onChange(quantize(currentVal));
      } else {
        lastX = ev.clientX;
        currentVal = computeFromClientX(ev.clientX);
        onChange(currentVal);
      }
    };

    const onUp = (ev: PointerEvent) => {
      setDragging(false);
      try {
        el.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  const handleDoubleClick = () => {
    if (defaultValue !== undefined) {
      onChange(defaultValue);
    } else if (isBipolar) {
      onChange(0);
    }
  };

  const fillLeft = isBipolar ? Math.min(zeroPct, pct) : 0;
  const fillWidth = isBipolar ? Math.abs(pct - zeroPct) : pct;

  return (
    <div
      ref={trackRef}
      className={`pro-slider ${dragging ? 'dragging' : ''}`}
      style={style}
      title={title || 'Drag to adjust • Shift+Drag for fine control • Double-click to reset'}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      role="slider"
      aria-label={ariaLabel || title}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(quantize(value + step));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(quantize(value - step));
        }
      }}
    >
      <div className="pro-slider-track">
        {isBipolar && <div className="pro-slider-zero" style={{ left: `${zeroPct}%` }} />}
        <div
          className="pro-slider-fill"
          style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
        />
      </div>
      <div className="pro-slider-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
};
