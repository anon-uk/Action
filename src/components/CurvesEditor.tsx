import React, { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ColorCurves } from '../types/editor';
import { createDefaultCurves } from '../types/editor';
import { clamp } from '../utils/timecode';

type Channel = 'luma' | 'r' | 'g' | 'b';

const CHANNEL_META: { id: Channel; label: string; stroke: string }[] = [
  { id: 'luma', label: 'Luma', stroke: '#e8eaed' },
  { id: 'r', label: 'Red', stroke: '#ff5c6c' },
  { id: 'g', label: 'Green', stroke: '#4ade80' },
  { id: 'b', label: 'Blue', stroke: '#60a5fa' },
];

interface CurvesEditorProps {
  curves: ColorCurves;
  onChange: (next: ColorCurves) => void;
}

export const CurvesEditor: React.FC<CurvesEditorProps> = ({ curves, onChange }) => {
  const [channel, setChannel] = useState<Channel>('luma');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const points = curves[channel] || [
    [0, 0],
    [1, 1],
  ];
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const meta = CHANNEL_META.find((c) => c.id === channel)!;

  const updatePoints = (nextPts: [number, number][]) => {
    const cleaned = [...nextPts].sort((a, b) => a[0] - b[0]);
    onChange({
      ...curves,
      [channel]: cleaned,
    });
  };

  const W = 200;
  const H = 130;
  const PAD = 8;
  const innerW = W - PAD * 2;
  const innerH = H - PAD * 2;
  const toSvgX = (nx: number) => PAD + nx * innerW;
  const toSvgY = (ny: number) => PAD + (1 - ny) * innerH;

  const getNormalizedCoords = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0.5, 0.5];
    const rect = svg.getBoundingClientRect();
    const padX = (PAD / W) * rect.width;
    const padY = (PAD / H) * rect.height;
    const x = clamp((clientX - rect.left - padX) / Math.max(1, rect.width - padX * 2), 0, 1);
    const y = clamp(1 - (clientY - rect.top - padY) / Math.max(1, rect.height - padY * 2), 0, 1);
    return [Number(x.toFixed(3)), Number(y.toFixed(3))];
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const [nx, ny] = getNormalizedCoords(e.clientX, e.clientY);

    // Check if near an existing point
    let activeIdx = sorted.findIndex(([px, py]) => Math.hypot(px - nx, py - ny) < 0.085);
    const working: [number, number][] = [...sorted];

    if (activeIdx === -1) {
      working.push([nx, ny]);
      working.sort((a, b) => a[0] - b[0]);
      activeIdx = working.findIndex(([px, py]) => px === nx && py === ny);
      updatePoints(working);
    }

    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const [mx, my] = getNormalizedCoords(ev.clientX, ev.clientY);
      const next = [...working];
      // Pin first & last X endpoints to 0 and 1
      const lockedX = activeIdx === 0 ? 0 : activeIdx === next.length - 1 ? 1 : clamp(mx, 0.03, 0.97);
      next[activeIdx] = [lockedX, my];
      updatePoints(next);
    };
    const onUp = (ev: PointerEvent) => {
      try {
        svg.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      svg.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerup', onUp);
      svg.removeEventListener('pointercancel', onUp);
    };
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
  };

  // Build smooth SVG polyline
  const pathD = sorted
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${toSvgX(x).toFixed(1)} ${toSvgY(y).toFixed(1)}`)
    .join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div className="fcp-segmented">
          {CHANNEL_META.map((c) => (
            <button
              key={c.id}
              className={channel === c.id ? 'active' : ''}
              style={{ fontSize: 10, padding: '2px 8px', color: channel === c.id ? c.stroke : undefined }}
              onClick={() => setChannel(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <button
          className="fcp-icon-btn"
          style={{ height: 22, minWidth: 22 }}
          title="Reset Curves"
          onClick={() => onChange(createDefaultCurves())}
        >
          <RotateCcw size={11} />
        </button>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        onPointerDown={handleSvgPointerDown}
        style={{
          width: '100%',
          height: 130,
          background: 'var(--md-sys-color-surface-container-lowest)',
          border: '1px solid var(--md-sys-color-outline-variant)',
          borderRadius: 10,
          cursor: 'crosshair',
          touchAction: 'none',
          display: 'block',
        }}
      >
        {/* 4x4 grid */}
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={`gx-${t}`} x1={toSvgX(t)} y1={PAD} x2={toSvgX(t)} y2={H - PAD} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
        ))}
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={`gy-${t}`} x1={PAD} y1={toSvgY(t)} x2={W - PAD} y2={toSvgY(t)} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
        ))}
        {/* Identity reference diagonal */}
        <line x1={toSvgX(0)} y1={toSvgY(0)} x2={toSvgX(1)} y2={toSvgY(1)} stroke="rgba(255,255,255,0.14)" strokeDasharray="3 3" strokeWidth={1} />
        {/* Curve path */}
        <path d={pathD} fill="none" stroke={meta.stroke} strokeWidth={2} strokeLinejoin="round" />
        {/* Draggable control points */}
        {sorted.map(([px, py], idx) => (
          <circle
            key={`${idx}-${px}`}
            cx={toSvgX(px)}
            cy={toSvgY(py)}
            r={4.5}
            fill="#141519"
            stroke={meta.stroke}
            strokeWidth={2}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (idx > 0 && idx < sorted.length - 1) {
                const next = sorted.filter((_, i) => i !== idx);
                updatePoints(next);
              }
            }}
          />
        ))}
      </svg>
      <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>
        Click curve to add point • Drag to grade • Double-click point to remove
      </div>
    </div>
  );
};
