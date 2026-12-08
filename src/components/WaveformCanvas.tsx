import React, { useEffect, useRef } from 'react';
import { clamp } from '../utils/timecode';

interface WaveformCanvasProps {
  peaks: number[];
  widthPx: number;
  heightPx: number;
  volumeDb: number;
  fadeInSec: number;
  fadeOutSec: number;
  durationSec: number;
  sourceInSec: number;
  sourceDurationSec: number;
  muted?: boolean;
  showClipping?: boolean;
  isAudioOnly?: boolean;
  scale?: 'linear' | 'log' | 'logarithmic';
}

/**
 * Authentic Final Cut Pro High-Resolution Canvas Audio Waveform:
 * - Retina DPR-scaled dense rectified peaks (1px–1.5px pitch)
 * - Two-tone FCP look: rich emerald RMS inner body + crisp bright peak outline
 * - Linear or broadcast -48 dB..0 dB logarithmic amplitude scaling
 * - Live volume dB scaling and Fade In / Fade Out envelope shaping
 * - Authentic FCP yellow (-6 dB..0 dB) and crimson-red (>= 0 dB) clipping peak tips
 */
export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  peaks,
  widthPx,
  heightPx,
  volumeDb,
  fadeInSec,
  fadeOutSec,
  durationSec,
  sourceInSec,
  sourceDurationSec,
  muted = false,
  showClipping = true,
  isAudioOnly = false,
  scale = 'linear',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;

    const w = Math.max(12, Math.floor(widthPx));
    const h = Math.max(12, Math.floor(heightPx));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isLog = scale === 'log' || scale === 'logarithmic';

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Subtle FCP audio track background + reference dB lines
    ctx.fillStyle = isAudioOnly ? 'rgba(13, 56, 37, 0.92)' : 'rgba(12, 48, 32, 0.9)';
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal reference guide hairlines on taller audio tracks
    if (h >= 24) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      const yMid = Math.round(h * 0.5) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, yMid);
      ctx.lineTo(w, yMid);
      if (isLog && h >= 36) {
        const yNeg6 = Math.round(h - (h - 2) * 0.92 * (42 / 48)) + 0.5;
        ctx.moveTo(0, yNeg6);
        ctx.lineTo(w, yNeg6);
      }
      ctx.stroke();
    }

    const gainLin = muted || volumeDb <= -59 ? 0 : Math.pow(10, volumeDb / 20);
    const totalSrc = Math.max(0.1, sourceDurationSec);
    const startFrac = clamp(sourceInSec / totalSrc, 0, 0.99);
    const spanFrac = clamp(durationSec / totalSrc, 0.01, 1 - startFrac);

    const step = w > 500 ? 1.5 : 1.25;
    const usableH = h - 2;
    const warnThresh = isLog ? 42 / 48 : 0.72; // -6 dB in log mode
    const clipThresh = isLog ? 47.5 / 48 : 0.96; // ~0 dB

    for (let x = 0; x < w; x += step) {
      const clipFrac = x / w;
      const localSec = clipFrac * durationSec;

      // Sample high-res peak array with linear interpolation + micro-transient detail
      const srcFrac = clamp(startFrac + clipFrac * spanFrac, 0, 0.999);
      const fIdx = srcFrac * (peaks.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(peaks.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const rawPeak = peaks[i0] * (1 - frac) + peaks[i1] * frac;

      // Apply live fade-in / fade-out envelope
      let env = 1;
      if (fadeInSec > 0.01 && localSec < fadeInSec) {
        env *= clamp(localSec / fadeInSec, 0, 1);
      }
      const rem = durationSec - localSec;
      if (fadeOutSec > 0.01 && rem < fadeOutSec) {
        env *= clamp(rem / fadeOutSec, 0, 1);
      }

      const amp = rawPeak * gainLin * env;
      let displayAmp: number;
      if (isLog) {
        if (amp <= 1e-4) {
          displayAmp = 0;
        } else {
          const db = 20 * Math.log10(Math.max(amp, 1e-4));
          displayAmp = clamp((db + 48) / 48, 0, 1.12);
        }
      } else {
        displayAmp = Math.min(1.18, amp);
      }

      const barH = displayAmp <= 0 ? 1 : Math.max(1, Math.min(usableH, displayAmp * usableH * 0.92));
      const rmsH = barH * 0.62;
      const barW = Math.max(1, step - 0.35);

      if (muted) {
        ctx.fillStyle = 'rgba(130, 140, 155, 0.45)';
        ctx.fillRect(x, h - barH, barW, barH);
        continue;
      }

      // 1. Outer peak spike (FCP bright seafoam green)
      ctx.fillStyle = '#4ad98b';
      ctx.fillRect(x, h - barH, barW, barH);

      // 2. Inner RMS body (richer emerald green for true FCP depth)
      ctx.fillStyle = '#25a361';
      ctx.fillRect(x, h - rmsH, barW, rmsH);

      // 3. Authentic FCP Clipping Peak Highlights (-6dB yellow, >=0dB crimson)
      if (showClipping && displayAmp > warnThresh) {
        const warnY = h - usableH * warnThresh * 0.92;
        const topY = h - barH;
        const warnH = Math.max(1, warnY - topY);
        ctx.fillStyle = '#f7c948';
        ctx.fillRect(x, topY, barW, warnH);

        if (displayAmp > clipThresh) {
          const clipY = h - usableH * Math.min(0.95, clipThresh) * 0.92;
          const clipH = Math.max(1.5, clipY - topY);
          ctx.fillStyle = '#ff5257';
          ctx.fillRect(x, topY, barW, clipH);
        }
      }
    }

    ctx.restore();
  }, [
    peaks,
    widthPx,
    heightPx,
    volumeDb,
    fadeInSec,
    fadeOutSec,
    durationSec,
    sourceInSec,
    sourceDurationSec,
    muted,
    showClipping,
    isAudioOnly,
    scale,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        pointerEvents: 'none',
      }}
    />
  );
};
