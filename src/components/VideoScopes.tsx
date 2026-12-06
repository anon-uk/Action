import React, { useEffect, useRef } from 'react';
import type { ScopeMode } from '../types/editor';

interface VideoScopesProps {
  sourceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  mode: ScopeMode;
  onModeChange: (mode: ScopeMode) => void;
}

/**
 * Real-time Final Cut Pro Video Scopes (⌘7):
 * Samples the live Viewer canvas at ~20fps to draw:
 * - Luma Waveform (0..100 IRE graticule)
 * - RGB Parade (R / G / B separated columns)
 * - Vectorscope (chroma wheel + skin-tone I-line)
 */
export const VideoScopes: React.FC<VideoScopesProps> = ({
  sourceCanvasRef,
  mode,
  onModeChange,
}) => {
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!sampleCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      sampleCanvasRef.current = c;
    }

    let rafId = 0;
    let lastDraw = 0;

    const renderScope = (now: number) => {
      rafId = requestAnimationFrame(renderScope);
      if (now - lastDraw < 50) return; // ~20fps crisp scopes with minimal CPU
      lastDraw = now;

      const src = sourceCanvasRef.current;
      const dst = scopeCanvasRef.current;
      const sample = sampleCanvasRef.current;
      if (!src || !dst || !sample) return;

      const sctx = sample.getContext('2d', { willReadFrequently: true });
      const ctx = dst.getContext('2d');
      if (!sctx || !ctx) return;

      const sw = sample.width;
      const sh = sample.height;
      sctx.drawImage(src, 0, 0, sw, sh);
      const img = sctx.getImageData(0, 0, sw, sh).data;

      const w = dst.width;
      const h = dst.height;

      // Dark scope well
      ctx.fillStyle = '#080a0f';
      ctx.fillRect(0, 0, w, h);

      if (mode === 'waveform' || mode === 'parade') {
        // IRE Graticule lines (0, 25, 50, 75, 100)
        ctx.strokeStyle = 'rgba(168, 199, 250, 0.14)';
        ctx.lineWidth = 1;
        ctx.font = '9px JetBrains Mono, monospace';
        ctx.fillStyle = 'rgba(168, 199, 250, 0.45)';
        for (const ire of [0, 25, 50, 75, 100]) {
          const y = Math.round(h - 10 - (ire / 100) * (h - 20));
          ctx.beginPath();
          ctx.moveTo(22, y);
          ctx.lineTo(w - 4, y);
          ctx.stroke();
          ctx.fillText(String(ire), 2, y + 3);
        }

        const plotW = w - 28;
        const plotH = h - 20;

        if (mode === 'waveform') {
          ctx.fillStyle = 'rgba(110, 235, 165, 0.24)';
          for (let x = 0; x < sw; x += 2) {
            const px = 24 + (x / sw) * plotW;
            for (let y = 0; y < sh; y += 2) {
              const i = (y * sw + x) * 4;
              const luma = (0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) / 255;
              const py = h - 10 - luma * plotH;
              ctx.fillRect(px, py, 1.8, 1.8);
            }
          }
        } else {
          // RGB Parade
          const colW = plotW / 3 - 4;
          const colors = [
            'rgba(255, 92, 98, 0.28)',
            'rgba(109, 213, 140, 0.28)',
            'rgba(110, 178, 255, 0.30)',
          ];
          for (let ch = 0; ch < 3; ch++) {
            ctx.fillStyle = colors[ch];
            const baseX = 24 + ch * (colW + 5);
            for (let x = 0; x < sw; x += 3) {
              const px = baseX + (x / sw) * colW;
              for (let y = 0; y < sh; y += 2) {
                const i = (y * sw + x) * 4;
                const val = img[i + ch] / 255;
                const py = h - 10 - val * plotH;
                ctx.fillRect(px, py, 1.5, 1.5);
              }
            }
          }
        }
      } else {
        // Vectorscope
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(w, h) * 0.43;

        ctx.strokeStyle = 'rgba(168, 199, 250, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();

        // Skin tone I-line (approx 123 deg)
        ctx.strokeStyle = 'rgba(247, 201, 72, 0.35)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - r * 0.54, cy - r * 0.84);
        ctx.stroke();

        // Plot Cb / Cr chroma cloud
        for (let y = 0; y < sh; y += 2) {
          for (let x = 0; x < sw; x += 2) {
            const i = (y * sw + x) * 4;
            const R = img[i] / 255;
            const G = img[i + 1] / 255;
            const B = img[i + 2] / 255;
            const cb = -0.1687 * R - 0.3313 * G + 0.5 * B;
            const cr = 0.5 * R - 0.4187 * G - 0.0813 * B;
            const px = cx + cb * r * 1.9;
            const py = cy - cr * r * 1.9;
            ctx.fillStyle = `rgba(${img[i]}, ${img[i + 1]}, ${img[i + 2]}, 0.36)`;
            ctx.fillRect(px, py, 1.8, 1.8);
          }
        }
      }
    };

    rafId = requestAnimationFrame(renderScope);
    return () => cancelAnimationFrame(rafId);
  }, [sourceCanvasRef, mode]);

  return (
    <div
      style={{
        width: 224,
        minWidth: 204,
        height: '100%',
        background: 'var(--md-sys-color-surface-container-low)',
        borderRight: '1px solid var(--md-sys-color-outline-variant)',
        display: 'flex',
        flexDirection: 'column',
        padding: 8,
        gap: 8,
        animation: 'm3-tab-content-enter 0.25s var(--md-spring-default-spatial) both',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: 'var(--font-display)', fontSize: 10.5, fontWeight: 700, color: 'var(--md-sys-color-on-surface-variant)' }}>
          VIDEO SCOPES
        </span>
        <div className="fcp-segmented" style={{ padding: 1 }}>
          {(
            [
              ['waveform', 'Luma'],
              ['parade', 'RGB'],
              ['vectorscope', 'Vec'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={mode === id ? 'active' : ''}
              style={{ height: 20, padding: '0 7px', fontSize: 9.5 }}
              onClick={() => onModeChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <canvas
        ref={scopeCanvasRef}
        width={208}
        height={176}
        style={{
          width: '100%',
          flex: 1,
          borderRadius: 12,
          border: '1px solid var(--md-sys-color-outline-variant)',
          background: '#080a0f',
        }}
      />
    </div>
  );
};
