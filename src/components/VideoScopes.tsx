import React, { useEffect, useRef, useState } from 'react';
import type { ScopeMode } from '../types/editor';

export type VideoScopeMode = ScopeMode | 'histogram';
export type ScopeUnits = 'ire' | 'mv' | 'rgb';

export interface VideoScopesProps {
  sourceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  mode: VideoScopeMode;
  onModeChange: (mode: ScopeMode) => void;
  /** Scope trace brightness multiplier (default 1). */
  brightness?: number;
  /** Scale unit labels for waveform/parade/histogram (default 'ire'). */
  units?: ScopeUnits;
  /** Show the skin-tone I-line on the vectorscope (default true). */
  showSkinToneLine?: boolean;
}

const SAMPLE_W = 256;
const SAMPLE_H = 144;
const CANVAS_W = 240;
const CANVAS_H = 188;

const IS_LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([0x11223344]).buffer)[0] === 0x44;

function packRgba(r: number, g: number, b: number, a = 255): number {
  if (IS_LITTLE_ENDIAN) {
    return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
  }
  return ((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | (a & 0xff);
}

const BG_R = 8;
const BG_G = 10;
const BG_B = 15;
const BG_PIXEL_32 = packRgba(BG_R, BG_G, BG_B, 255);

interface VectorTarget {
  label: string;
  pb: number;
  pr: number;
  color: string;
}

// Rec.709 pure primary & secondary color coordinates in (Pb, Pr) space:
// Pb = -0.114572*R - 0.385428*G + 0.5*B
// Pr =  0.5*R      - 0.454153*G - 0.045847*B
const VECTOR_TARGETS: readonly VectorTarget[] = [
  { label: 'R', pb: -0.114572, pr: 0.5, color: 'rgba(255, 96, 102, 0.85)' },
  { label: 'Mg', pb: 0.385428, pr: 0.454153, color: 'rgba(232, 118, 255, 0.85)' },
  { label: 'B', pb: 0.5, pr: -0.045847, color: 'rgba(102, 168, 255, 0.85)' },
  { label: 'Cy', pb: 0.114572, pr: -0.5, color: 'rgba(86, 232, 238, 0.85)' },
  { label: 'G', pb: -0.385428, pr: -0.454153, color: 'rgba(104, 230, 140, 0.85)' },
  { label: 'Yl', pb: -0.5, pr: 0.045847, color: 'rgba(247, 214, 84, 0.85)' },
];

const UNIT_TICKS: Record<ScopeUnits, readonly { norm: number; label: string }[]> = {
  ire: [
    { norm: 0, label: '0' },
    { norm: 0.25, label: '25' },
    { norm: 0.5, label: '50' },
    { norm: 0.75, label: '75' },
    { norm: 1, label: '100' },
  ],
  mv: [
    { norm: 0, label: '0' },
    { norm: 0.25, label: '175' },
    { norm: 0.5, label: '350' },
    { norm: 0.75, label: '525' },
    { norm: 1, label: '700' },
  ],
  rgb: [
    { norm: 0, label: '0' },
    { norm: 0.25, label: '64' },
    { norm: 0.5, label: '128' },
    { norm: 0.75, label: '192' },
    { norm: 1, label: '255' },
  ],
};

interface ScopeBuffers {
  w: number;
  h: number;
  imageData: ImageData;
  pixels32: Uint32Array;
  density: Uint32Array;
  rSum: Uint32Array;
  gSum: Uint32Array;
  bSum: Uint32Array;
  histL: Uint32Array;
  histR: Uint32Array;
  histG: Uint32Array;
  histB: Uint32Array;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

/**
 * Real-time Broadcast Video Scopes (⌘7):
 * High-speed Kdenlive-style density-accumulated Uint32Array heatmap rendered
 * via a single `putImageData` per frame:
 * - Luma Waveform (IRE / mV / RGB graticule)
 * - RGB Parade (R / G / B separated columns)
 * - Vectorscope (Rec.709 75% & 100% color target boxes + toggleable skin-tone I-line)
 * - Histogram (overlaid Luma + R/G/B curves)
 */
export const VideoScopes: React.FC<VideoScopesProps> = ({
  sourceCanvasRef,
  mode,
  onModeChange,
  brightness = 1,
  units = 'ire',
  showSkinToneLine = true,
}) => {
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const buffersRef = useRef<ScopeBuffers | null>(null);
  const [localOverride, setLocalOverride] = useState<{
    fromProp: VideoScopeMode;
    chosen: VideoScopeMode;
  } | null>(null);

  const activeMode: VideoScopeMode =
    localOverride && localOverride.fromProp === mode ? localOverride.chosen : mode;

  const handleSelectMode = (next: VideoScopeMode) => {
    setLocalOverride({ fromProp: mode, chosen: next });
    onModeChange(next as ScopeMode);
  };

  useEffect(() => {
    if (!sampleCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = SAMPLE_W;
      c.height = SAMPLE_H;
      sampleCanvasRef.current = c;
    }

    const gain = Math.max(0.2, Math.min(3.5, Number.isFinite(brightness) ? brightness : 1));
    let rafId = 0;
    let lastDraw = 0;

    const getBuffers = (ctx: CanvasRenderingContext2D, w: number, h: number): ScopeBuffers => {
      const existing = buffersRef.current;
      if (existing && existing.w === w && existing.h === h) {
        return existing;
      }
      const imageData = ctx.createImageData(w, h);
      const total = w * h;
      const created: ScopeBuffers = {
        w,
        h,
        imageData,
        pixels32: new Uint32Array(imageData.data.buffer),
        density: new Uint32Array(total),
        rSum: new Uint32Array(total),
        gSum: new Uint32Array(total),
        bSum: new Uint32Array(total),
        histL: new Uint32Array(256),
        histR: new Uint32Array(256),
        histG: new Uint32Array(256),
        histB: new Uint32Array(256),
      };
      buffersRef.current = created;
      return created;
    };

    const renderScope = (now: number) => {
      rafId = requestAnimationFrame(renderScope);
      if (now - lastDraw < 45) return; // ~22fps crisp scopes with minimal CPU
      lastDraw = now;

      const src = sourceCanvasRef.current;
      const dst = scopeCanvasRef.current;
      const sample = sampleCanvasRef.current;
      if (!src || !dst || !sample) return;
      if (src.width === 0 || src.height === 0) return;

      const sctx = sample.getContext('2d', { willReadFrequently: true });
      const ctx = dst.getContext('2d');
      if (!sctx || !ctx) return;

      const sw = sample.width;
      const sh = sample.height;
      sctx.drawImage(src, 0, 0, sw, sh);
      const img = sctx.getImageData(0, 0, sw, sh).data;

      const w = dst.width;
      const h = dst.height;
      const buf = getBuffers(ctx, w, h);
      const { pixels32, density, rSum, gSum, bSum, histL, histR, histG, histB } = buf;

      // Clear framebuffer to dark scope well in one typed-array fill
      pixels32.fill(BG_PIXEL_32);

      const padLeft = 24;
      const padRight = 5;
      const padTop = 10;
      const padBottom = activeMode === 'histogram' ? 18 : 10;
      const plotW = w - padLeft - padRight;
      const plotH = h - padTop - padBottom;
      const plotBottom = h - padBottom;

      if (activeMode === 'waveform') {
        density.fill(0);
        const xScale = (plotW - 1) / (sw - 1);
        const yScale = (plotH - 1) / 255;

        for (let y = 0; y < sh; y++) {
          const rowOff = y * sw * 4;
          for (let x = 0; x < sw; x++) {
            const i = rowOff + (x << 2);
            // Rec.709 integer luma approximation: 0.2126 R + 0.7152 G + 0.0722 B
            const luma = (54 * img[i] + 183 * img[i + 1] + 19 * img[i + 2] + 128) >> 8;
            const px = (padLeft + x * xScale + 0.5) | 0;
            const py = (plotBottom - luma * yScale + 0.5) | 0;
            if (px >= padLeft && px < w - padRight && py >= padTop && py <= plotBottom) {
              density[py * w + px]++;
            }
          }
        }

        // Kdenlive-style logarithmic phosphor density ramp
        const normLog = Math.log1p(18);
        for (let idx = 0; idx < density.length; idx++) {
          const d = density[idx];
          if (d === 0) continue;
          const t = Math.min(1, (Math.log1p(d * 2.2) / normLog) * gain);
          const hot = t > 0.65 ? (t - 0.65) / 0.35 : 0;
          const r = clampByte(BG_R + 18 * t + 205 * hot * hot);
          const g = clampByte(BG_G + 228 * Math.pow(t, 0.72) + 25 * hot);
          const b = clampByte(BG_B + 148 * t + 85 * hot);
          pixels32[idx] = packRgba(r, g, b, 255);
        }

        ctx.putImageData(buf.imageData, 0, 0);

        // Draw crisp graticule & unit labels
        drawHorizontalGraticule(ctx, w, padTop, plotBottom, padLeft, padRight, units);
      } else if (activeMode === 'parade') {
        density.fill(0);
        const gap = 4;
        const colW = Math.floor((plotW - gap * 2) / 3);
        const xScale = (colW - 1) / (sw - 1);
        const yScale = (plotH - 1) / 255;
        const col0 = padLeft;
        const col1 = padLeft + colW + gap;
        const col2 = padLeft + (colW + gap) * 2;

        for (let y = 0; y < sh; y++) {
          const rowOff = y * sw * 4;
          for (let x = 0; x < sw; x++) {
            const i = rowOff + (x << 2);
            const dx = (x * xScale + 0.5) | 0;
            const pyR = (plotBottom - img[i] * yScale + 0.5) | 0;
            const pyG = (plotBottom - img[i + 1] * yScale + 0.5) | 0;
            const pyB = (plotBottom - img[i + 2] * yScale + 0.5) | 0;
            if (pyR >= padTop && pyR <= plotBottom) density[pyR * w + col0 + dx]++;
            if (pyG >= padTop && pyG <= plotBottom) density[pyG * w + col1 + dx]++;
            if (pyB >= padTop && pyB <= plotBottom) density[pyB * w + col2 + dx]++;
          }
        }

        const normLog = Math.log1p(22);
        for (let py = padTop; py <= plotBottom; py++) {
          const row = py * w;
          for (let dx = 0; dx < colW; dx++) {
            // Red column
            const idxR = row + col0 + dx;
            const dR = density[idxR];
            if (dR > 0) {
              const t = Math.min(1, (Math.log1p(dR * 2.4) / normLog) * gain);
              const hot = t > 0.65 ? (t - 0.65) / 0.35 : 0;
              pixels32[idxR] = packRgba(
                clampByte(BG_R + 245 * Math.pow(t, 0.72)),
                clampByte(BG_G + 78 * t + 145 * hot * hot),
                clampByte(BG_B + 82 * t + 145 * hot * hot),
                255
              );
            }
            // Green column
            const idxG = row + col1 + dx;
            const dG = density[idxG];
            if (dG > 0) {
              const t = Math.min(1, (Math.log1p(dG * 2.4) / normLog) * gain);
              const hot = t > 0.65 ? (t - 0.65) / 0.35 : 0;
              pixels32[idxG] = packRgba(
                clampByte(BG_R + 76 * t + 145 * hot * hot),
                clampByte(BG_G + 236 * Math.pow(t, 0.72)),
                clampByte(BG_B + 124 * t + 115 * hot * hot),
                255
              );
            }
            // Blue column
            const idxB = row + col2 + dx;
            const dB = density[idxB];
            if (dB > 0) {
              const t = Math.min(1, (Math.log1p(dB * 2.4) / normLog) * gain);
              const hot = t > 0.65 ? (t - 0.65) / 0.35 : 0;
              pixels32[idxB] = packRgba(
                clampByte(BG_R + 82 * t + 140 * hot * hot),
                clampByte(BG_G + 150 * t + 95 * hot * hot),
                clampByte(BG_B + 245 * Math.pow(t, 0.72)),
                255
              );
            }
          }
        }

        ctx.putImageData(buf.imageData, 0, 0);

        drawHorizontalGraticule(ctx, w, padTop, plotBottom, padLeft, padRight, units);
        // Subtle column divider & channel badges
        ctx.font = '8px JetBrains Mono, monospace';
        ctx.fillStyle = 'rgba(255, 110, 116, 0.65)';
        ctx.fillText('R', col0 + 3, padTop + 8);
        ctx.fillStyle = 'rgba(110, 224, 148, 0.65)';
        ctx.fillText('G', col1 + 3, padTop + 8);
        ctx.fillStyle = 'rgba(110, 178, 255, 0.65)';
        ctx.fillText('B', col2 + 3, padTop + 8);
      } else if (activeMode === 'vectorscope') {
        density.fill(0);
        rSum.fill(0);
        gSum.fill(0);
        bSum.fill(0);

        const cx = w * 0.5;
        const cy = h * 0.5;
        const radius = Math.min(w, h) * 0.43;
        const chromaScale = radius / 0.55;
        const inv255 = 1 / 255;

        for (let y = 0; y < sh; y++) {
          const rowOff = y * sw * 4;
          for (let x = 0; x < sw; x++) {
            const i = rowOff + (x << 2);
            const rByte = img[i];
            const gByte = img[i + 1];
            const bByte = img[i + 2];
            const R = rByte * inv255;
            const G = gByte * inv255;
            const B = bByte * inv255;
            const pb = -0.114572 * R - 0.385428 * G + 0.5 * B;
            const pr = 0.5 * R - 0.454153 * G - 0.045847 * B;
            const px = (cx + pb * chromaScale + 0.5) | 0;
            const py = (cy - pr * chromaScale + 0.5) | 0;
            if (px >= 0 && px < w && py >= 0 && py < h) {
              const idx = py * w + px;
              density[idx]++;
              rSum[idx] += rByte;
              gSum[idx] += gByte;
              bSum[idx] += bByte;
            }
          }
        }

        const normLog = Math.log1p(28);
        for (let idx = 0; idx < density.length; idx++) {
          const d = density[idx];
          if (d === 0) continue;
          const t = Math.min(1, (Math.log1p(d * 2.5) / normLog) * gain);
          const avgR = rSum[idx] / d;
          const avgG = gSum[idx] / d;
          const avgB = bSum[idx] / d;
          // Lift dark chroma slightly so saturated shadows remain visible, add hot core at high density
          const lift = 0.35 + 0.65 * t;
          const hot = t > 0.7 ? (t - 0.7) / 0.3 : 0;
          const r = clampByte(BG_R + (avgR * 0.85 + 38) * lift + 90 * hot);
          const g = clampByte(BG_G + (avgG * 0.85 + 38) * lift + 90 * hot);
          const b = clampByte(BG_B + (avgB * 0.85 + 38) * lift + 90 * hot);
          pixels32[idx] = packRgba(r, g, b, 255);
        }

        ctx.putImageData(buf.imageData, 0, 0);

        // Graticule rings & crosshairs
        ctx.save();
        ctx.strokeStyle = 'rgba(168, 199, 250, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(168, 199, 250, 0.14)';
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.75, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = 'rgba(168, 199, 250, 0.16)';
        ctx.beginPath();
        ctx.moveTo(cx - radius, cy);
        ctx.lineTo(cx + radius, cy);
        ctx.moveTo(cx, cy - radius);
        ctx.lineTo(cx, cy + radius);
        ctx.stroke();

        // Toggleable skin-tone I-line (~123 deg)
        if (showSkinToneLine) {
          const iAngle = (123 * Math.PI) / 180;
          const ix = cx + Math.cos(iAngle) * radius;
          const iy = cy - Math.sin(iAngle) * radius;
          ctx.strokeStyle = 'rgba(247, 201, 72, 0.52)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(ix, iy);
          ctx.stroke();
          ctx.font = '8px JetBrains Mono, monospace';
          ctx.fillStyle = 'rgba(247, 201, 72, 0.75)';
          ctx.fillText('I', ix - 6, iy + 2);
        }

        // 75% and 100% color target boxes (R, Mg, B, Cy, G, Yl)
        ctx.font = '8px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const target of VECTOR_TARGETS) {
          // 75% target box (primary broadcast safe target)
          const x75 = cx + target.pb * 0.75 * chromaScale;
          const y75 = cy - target.pr * 0.75 * chromaScale;
          ctx.strokeStyle = target.color;
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(x75 - 4) + 0.5, Math.round(y75 - 4) + 0.5, 8, 8);

          // 100% outer target box
          const x100 = cx + target.pb * chromaScale;
          const y100 = cy - target.pr * chromaScale;
          ctx.strokeStyle = 'rgba(168, 199, 250, 0.32)';
          ctx.strokeRect(Math.round(x100 - 3) + 0.5, Math.round(y100 - 3) + 0.5, 6, 6);

          // Target label slightly outside 75% box
          const lx = cx + target.pb * 0.92 * chromaScale;
          const ly = cy - target.pr * 0.92 * chromaScale;
          ctx.fillStyle = target.color;
          ctx.fillText(target.label, lx, ly);
        }
        ctx.restore();
      } else {
        // Histogram: Luma + R/G/B overlaid curves via single putImageData
        histL.fill(0);
        histR.fill(0);
        histG.fill(0);
        histB.fill(0);

        for (let i = 0; i < img.length; i += 4) {
          const r = img[i];
          const g = img[i + 1];
          const b = img[i + 2];
          const luma = (54 * r + 183 * g + 19 * b + 128) >> 8;
          histR[r]++;
          histG[g]++;
          histB[b]++;
          histL[luma]++;
        }

        // Robust peak ignoring extreme 0..3 / 252..255 clip spikes so midtones stay readable
        let peak = 1;
        for (let bin = 4; bin <= 251; bin++) {
          if (histR[bin] > peak) peak = histR[bin];
          if (histG[bin] > peak) peak = histG[bin];
          if (histB[bin] > peak) peak = histB[bin];
          if (histL[bin] > peak) peak = histL[bin];
        }
        if (peak <= 1) {
          for (let bin = 0; bin < 256; bin++) {
            if (histL[bin] > peak) peak = histL[bin];
          }
        }

        const logPeak = Math.log1p(peak);
        const hLeft = 8;
        const hRight = w - 8;
        const hW = hRight - hLeft;

        for (let px = hLeft; px < hRight; px++) {
          const bin0 = Math.floor(((px - hLeft) / hW) * 256);
          const bin1 = Math.max(bin0 + 1, Math.floor(((px - hLeft + 1) / hW) * 256));
          let maxR = 0;
          let maxG = 0;
          let maxB = 0;
          let maxL = 0;
          for (let b = bin0; b < bin1 && b < 256; b++) {
            if (histR[b] > maxR) maxR = histR[b];
            if (histG[b] > maxG) maxG = histG[b];
            if (histB[b] > maxB) maxB = histB[b];
            if (histL[b] > maxL) maxL = histL[b];
          }

          const yR = plotBottom - Math.min(plotH, Math.round((Math.log1p(maxR) / logPeak) * plotH * gain));
          const yG = plotBottom - Math.min(plotH, Math.round((Math.log1p(maxG) / logPeak) * plotH * gain));
          const yB = plotBottom - Math.min(plotH, Math.round((Math.log1p(maxB) / logPeak) * plotH * gain));
          const yL = plotBottom - Math.min(plotH, Math.round((Math.log1p(maxL) / logPeak) * plotH * gain));

          for (let py = padTop; py <= plotBottom; py++) {
            let r = BG_R;
            let g = BG_G;
            let b = BG_B;

            // Soft luma silhouette
            if (py >= yL) {
              r += 34;
              g += 38;
              b += 46;
            }
            // Additive R / G / B fills
            if (py >= yR) r += 118;
            if (py >= yG) g += 118;
            if (py >= yB) b += 128;

            // Crisp bright curve stroke along the top edge of each channel
            if (py === yR || py === yR + 1) {
              r = Math.max(r, 250);
              g = Math.max(g, 88);
              b = Math.max(b, 92);
            }
            if (py === yG || py === yG + 1) {
              r = Math.max(r, 82);
              g = Math.max(g, 240);
              b = Math.max(b, 134);
            }
            if (py === yB || py === yB + 1) {
              r = Math.max(r, 92);
              g = Math.max(g, 166);
              b = Math.max(b, 255);
            }
            if (py === yL) {
              r = Math.min(255, r + 95);
              g = Math.min(255, g + 98);
              b = Math.min(255, b + 104);
            }

            if (r !== BG_R || g !== BG_G || b !== BG_B) {
              pixels32[py * w + px] = packRgba(clampByte(r), clampByte(g), clampByte(b), 255);
            }
          }
        }

        ctx.putImageData(buf.imageData, 0, 0);

        // Vertical scale graticule & bottom unit labels
        ctx.save();
        ctx.strokeStyle = 'rgba(168, 199, 250, 0.14)';
        ctx.lineWidth = 1;
        ctx.font = '8.5px JetBrains Mono, monospace';
        ctx.fillStyle = 'rgba(168, 199, 250, 0.5)';
        ctx.textAlign = 'center';
        const ticks = UNIT_TICKS[units];
        for (const tick of ticks) {
          const x = Math.round(hLeft + tick.norm * hW) + 0.5;
          ctx.beginPath();
          ctx.moveTo(x, padTop);
          ctx.lineTo(x, plotBottom);
          ctx.stroke();
          ctx.fillText(tick.label, x, h - 5);
        }
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(renderScope);
    return () => cancelAnimationFrame(rafId);
  }, [sourceCanvasRef, activeMode, brightness, units, showSkinToneLine]);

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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 10,
            fontWeight: 700,
            color: 'var(--md-sys-color-on-surface-variant)',
            whiteSpace: 'nowrap',
          }}
        >
          SCOPES
        </span>
        <div className="fcp-segmented" style={{ padding: 1 }}>
          {(
            [
              ['waveform', 'Luma'],
              ['parade', 'RGB'],
              ['vectorscope', 'Vec'],
              ['histogram', 'Hist'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={activeMode === id ? 'active' : ''}
              style={{ height: 20, padding: '0 5px', fontSize: 9 }}
              onClick={() => handleSelectMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <canvas
        ref={scopeCanvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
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

function drawHorizontalGraticule(
  ctx: CanvasRenderingContext2D,
  w: number,
  padTop: number,
  plotBottom: number,
  padLeft: number,
  padRight: number,
  units: ScopeUnits
): void {
  const plotH = plotBottom - padTop;
  ctx.save();
  ctx.strokeStyle = 'rgba(168, 199, 250, 0.15)';
  ctx.lineWidth = 1;
  ctx.font = '8.5px JetBrains Mono, monospace';
  ctx.fillStyle = 'rgba(168, 199, 250, 0.48)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const ticks = UNIT_TICKS[units];
  for (const tick of ticks) {
    const y = Math.round(plotBottom - tick.norm * plotH) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft - 2, y);
    ctx.lineTo(w - padRight, y);
    ctx.stroke();
    ctx.fillText(tick.label, 2, y);
  }
  ctx.restore();
}
