import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { drawProceduralScene } from '../utils/demoMedia';
import { drawGenerator, drawTitleOverlay } from '../engine/renderer';
import { clamp } from '../utils/timecode';
import type {
  EffectType,
  GeneratorSettings,
  TitleSettings,
  TransitionType,
} from '../types/editor';

export type PreviewSpec =
  | { kind: 'effect'; effectType: EffectType }
  | { kind: 'transition'; transitionType: TransitionType }
  | { kind: 'title'; title: TitleSettings }
  | { kind: 'generator'; presetId: string; generator: GeneratorSettings };

const PREVIEW_W = 180;
const PREVIEW_H = 100;
const previewCache = new Map<string, string>();

// Shared offscreen scratch canvases for fast transition/effect compositing
let scratchA: HTMLCanvasElement | null = null;
let scratchB: HTMLCanvasElement | null = null;

function getScratchCanvases(): [HTMLCanvasElement, HTMLCanvasElement] | null {
  if (typeof document === 'undefined') return null;
  if (!scratchA) {
    scratchA = document.createElement('canvas');
    scratchA.width = PREVIEW_W;
    scratchA.height = PREVIEW_H;
  }
  if (!scratchB) {
    scratchB = document.createElement('canvas');
    scratchB.width = PREVIEW_W;
    scratchB.height = PREVIEW_H;
  }
  return [scratchA, scratchB];
}

function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function drawCheckerboard(ctx: CanvasRenderingContext2D, w: number, h: number, size = 8): void {
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      const dark = ((x / size) + (y / size)) % 2 === 0;
      ctx.fillStyle = dark ? '#2a2f3a' : '#404857';
      ctx.fillRect(x, y, size, size);
    }
  }
}

function drawEffectPreview(
  ctx: CanvasRenderingContext2D,
  effectType: EffectType,
  progress: number,
  w: number,
  h: number
): void {
  const p = clamp(progress, 0, 1);
  const sceneTime = 1.2 + p * 2.8;
  const strength = 0.25 + p * 0.75; // scrubbing modulates effect intensity/phase

  ctx.save();

  switch (effectType) {
    case 'gaussian-blur': {
      ctx.filter = `blur(${(1 + p * 5.5).toFixed(1)}px)`;
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'glow-halation': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.3 + p * 0.5;
      ctx.filter = `blur(${(3 + p * 5).toFixed(1)}px) brightness(135%)`;
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      const warm = ctx.createRadialGradient(w * 0.52, h * 0.38, 4, w * 0.52, h * 0.38, w * 0.55);
      warm.addColorStop(0, `rgba(255, 165, 80, ${0.42 * strength})`);
      warm.addColorStop(0.55, `rgba(255, 85, 45, ${0.22 * strength})`);
      warm.addColorStop(1, 'rgba(255, 85, 45, 0)');
      ctx.filter = 'none';
      ctx.fillStyle = warm;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'directional-blur': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.save();
      ctx.globalAlpha = 0.22;
      const spread = 2 + p * 14;
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        ctx.drawImage(ctx.canvas, (i / 3) * spread, 0);
      }
      ctx.restore();
      break;
    }

    case 'radial-blur': {
      drawProceduralScene(ctx, 'city-night-hyperlapse', sceneTime, w, h);
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          bctx.drawImage(ctx.canvas, 0, 0);
          ctx.save();
          ctx.globalAlpha = 0.24;
          for (let i = 1; i <= 4; i++) {
            const sc = 1 + i * (0.03 + p * 0.04);
            ctx.save();
            ctx.translate(w / 2, h / 2);
            ctx.scale(sc, sc);
            ctx.translate(-w / 2, -h / 2);
            ctx.drawImage(buf, 0, 0);
            ctx.restore();
          }
          ctx.restore();
        }
      }
      break;
    }

    case 'tilt-shift': {
      const canvases = getScratchCanvases();
      drawProceduralScene(ctx, 'forest-drone', sceneTime, w, h);
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          bctx.filter = 'blur(3.5px)';
          bctx.drawImage(ctx.canvas, 0, 0);
          bctx.filter = 'none';
          const bandY = h * (0.28 + p * 0.44);
          const bandH = h * 0.24;
          // Top blur
          ctx.drawImage(buf, 0, 0, w, Math.max(1, bandY - bandH / 2), 0, 0, w, Math.max(1, bandY - bandH / 2));
          // Bottom blur
          const botY = Math.min(h, bandY + bandH / 2);
          ctx.drawImage(buf, 0, botY, w, Math.max(1, h - botY), 0, botY, w, Math.max(1, h - botY));
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(0, bandY - bandH / 2);
          ctx.lineTo(w, bandY - bandH / 2);
          ctx.moveTo(0, botY);
          ctx.lineTo(w, botY);
          ctx.stroke();
        }
      }
      break;
    }

    case 'sharpen': {
      ctx.filter = `contrast(${Math.round(115 + p * 35)}%) saturate(${Math.round(108 + p * 18)}%)`;
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'black-and-white': {
      ctx.filter = `grayscale(${Math.round(strength * 100)}%) contrast(${Math.round(110 + p * 25)}%)`;
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'sepia': {
      ctx.filter = `sepia(${Math.round(strength * 100)}%) contrast(106%)`;
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'duotone': {
      ctx.filter = 'grayscale(100%) contrast(125%)';
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = '#ffb86b';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(28, 36, 110, ${(0.55 + p * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'color-isolation': {
      ctx.filter = 'grayscale(100%) contrast(112%)';
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.filter = 'none';
      // Reveal saturated sun/horizon accent band
      ctx.save();
      ctx.beginPath();
      ctx.arc(w * (0.35 + p * 0.3), h * 0.44, 28, 0, Math.PI * 2);
      ctx.clip();
      ctx.filter = 'saturate(175%)';
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.restore();
      break;
    }

    case 'film-grain': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.globalAlpha = 0.25 + p * 0.25;
      const seed = Math.floor(p * 30) + 1;
      for (let i = 0; i < 240; i++) {
        const gx = ((Math.sin(i * 12.9898 + seed * 7.13) * 43758.5453) % 1 + 1) % 1;
        const gy = ((Math.sin(i * 39.346 + seed * 3.71) * 23421.631) % 1 + 1) % 1;
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
        ctx.fillRect(gx * w, gy * h, 1.5, 1.5);
      }
      break;
    }

    case 'film-damage': {
      ctx.filter = 'sepia(45%) contrast(115%)';
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.filter = 'none';
      // Vertical projector scratches
      ctx.strokeStyle = 'rgba(255, 245, 220, 0.52)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const sx = ((i * 47 + p * 110) % (w - 10)) + 5;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + (i % 2 === 0 ? 1.5 : -1.5), h);
        ctx.stroke();
      }
      // Dust specks
      ctx.fillStyle = 'rgba(20, 14, 10, 0.6)';
      for (let i = 0; i < 18; i++) {
        const dx = ((Math.sin(i * 19.7 + p * 23) * 997) % 1 + 1) % 1;
        const dy = ((Math.cos(i * 13.3 + p * 17) * 997) % 1 + 1) % 1;
        ctx.fillRect(dx * w, dy * h, 2, 2);
      }
      break;
    }

    case 'drop-shadow': {
      ctx.fillStyle = '#181c26';
      ctx.fillRect(0, 0, w, h);
      const off = 4 + p * 8;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = off;
      ctx.shadowOffsetY = off;
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(24, 16, w - 48, h - 32);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(24, 16, w - 48, h - 32);
      ctx.clip();
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.restore();
      break;
    }

    case 'chromatic': {
      drawProceduralScene(ctx, 'city-night-hyperlapse', sceneTime, w, h);
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          bctx.drawImage(ctx.canvas, 0, 0);
          const shift = 2 + p * 6;
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.55;
          ctx.drawImage(buf, shift, 0);
          ctx.drawImage(buf, -shift, 0);
        }
      }
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = 'rgba(255, 45, 85, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(5, 3, w - 10, h - 6);
      ctx.strokeStyle = 'rgba(45, 200, 255, 0.72)';
      ctx.strokeRect(2, 3, w - 4, h - 6);
      break;
    }

    case 'glitch-rgb': {
      drawProceduralScene(ctx, 'city-night-hyperlapse', sceneTime, w, h);
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          bctx.drawImage(ctx.canvas, 0, 0);
          const slices = 7;
          for (let i = 0; i < slices; i++) {
            const sy = (i / slices) * h;
            const sh = h / slices;
            const jitter = Math.sin(i * 11.3 + p * 22) * (6 + p * 12);
            ctx.drawImage(buf, 0, sy, w, sh, jitter, sy, w, sh);
            if (i % 2 === 0) {
              ctx.fillStyle = i % 4 === 0 ? 'rgba(255, 0, 110, 0.24)' : 'rgba(0, 235, 255, 0.24)';
              ctx.fillRect(0, sy, w, sh * 0.45);
            }
          }
        }
      }
      break;
    }

    case 'vhs-crt': {
      drawProceduralScene(ctx, 'city-night-hyperlapse', sceneTime, w, h);
      // Scanlines
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      for (let y = 0; y < h; y += 3) {
        ctx.fillRect(0, y, w, 1.2);
      }
      // Tracking bar
      const barY = ((p * 1.4) % 1) * h;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(0, barY, w, 6);
      ctx.fillStyle = 'rgba(0, 255, 195, 0.14)';
      ctx.fillRect(0, barY + 2, w, 2);
      break;
    }

    case 'halftone': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      const pitch = Math.max(4, Math.round(5 + p * 5));
      ctx.fillStyle = 'rgba(10, 12, 18, 0.62)';
      for (let y = pitch / 2; y < h; y += pitch) {
        for (let x = pitch / 2; x < w; x += pitch) {
          const r = (pitch * 0.34) * (0.55 + 0.45 * Math.sin((x + y) * 0.08));
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'pixelate': {
      const block = Math.max(3, Math.round(4 + p * 10));
      const sw = Math.max(8, Math.floor(w / block));
      const sh = Math.max(6, Math.floor(h / block));
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          drawProceduralScene(bctx, 'coastal-sunset', sceneTime, sw, sh);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(buf, 0, 0, sw, sh, 0, 0, w, h);
          ctx.imageSmoothingEnabled = true;
          break;
        }
      }
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'vignette': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * (0.28 - p * 0.14), w / 2, h / 2, w * 0.62);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(0.55 + p * 0.4).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'chroma-key': {
      drawCheckerboard(ctx, w, h, 9);
      // Foreground silhouette keyed cleanly over alpha checkerboard
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#00b140');
      grad.addColorStop(1, '#047857');
      // Split reveal as user scrubs: left original green screen, right keyed alpha
      const splitX = Math.round(w * (1 - p));
      if (splitX > 0) {
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, splitX, h);
      }
      // Subject shape in center
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.36, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(w / 2, h * 0.78, 28, 24, 0, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, h);
      ctx.stroke();
      break;
    }

    case 'luma-key': {
      drawCheckerboard(ctx, w, h, 9);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(w / 2, h * 0.45, w * (0.28 + p * 0.16), h * (0.28 + p * 0.12), 0, 0, Math.PI * 2);
      ctx.clip();
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.restore();
      break;
    }

    case 'lens-distortion': {
      ctx.fillStyle = '#090b10';
      ctx.fillRect(0, 0, w, h);
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          drawProceduralScene(bctx, 'city-night-hyperlapse', sceneTime, w, h);
          const k = (p - 0.3) * 0.45;
          const bands = 16;
          for (let i = 0; i < bands; i++) {
            const frac = (i / (bands - 1)) * 2 - 1;
            const scale = 1 - k * frac * frac;
            const sy = (i / bands) * h;
            const sh = h / bands + 1;
            const dw = w * clamp(scale, 0.72, 1.25);
            ctx.drawImage(buf, 0, sy, w, sh, (w - dw) / 2, sy, dw, sh);
          }
          break;
        }
      }
      drawProceduralScene(ctx, 'city-night-hyperlapse', sceneTime, w, h);
      break;
    }

    case 'mirror-flip': {
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          drawProceduralScene(bctx, 'coastal-sunset', sceneTime, w, h);
          ctx.drawImage(buf, 0, 0, w / 2, h, 0, 0, w / 2, h);
          ctx.save();
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(buf, 0, 0, w / 2, h, 0, 0, w / 2, h);
          ctx.restore();
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.75)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(w / 2, 0);
          ctx.lineTo(w / 2, h);
          ctx.stroke();
          break;
        }
      }
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'wave-warp': {
      const canvases = getScratchCanvases();
      if (canvases) {
        const [buf] = canvases;
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.clearRect(0, 0, w, h);
          drawProceduralScene(bctx, 'coastal-sunset', sceneTime, w, h);
          const strips = 24;
          const amp = 4 + p * 8;
          for (let i = 0; i < strips; i++) {
            const sy = (i / strips) * h;
            const sh = h / strips + 1;
            const dx = Math.sin(i * 0.55 + p * Math.PI * 4) * amp;
            ctx.drawImage(buf, 0, sy, w, sh, dx, sy, w, sh);
          }
          break;
        }
      }
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
    }

    case 'letterbox': {
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      const barH = Math.round(10 + p * 8);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);
      break;
    }

    case 'broadcast-safe': {
      ctx.filter = 'contrast(92%) brightness(96%)';
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      ctx.filter = 'none';
      // Subtle zebra stripes over bright sky area
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * 0.25, h * 0.14, w * 0.5, h * 0.26);
      ctx.clip();
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.72)';
      ctx.lineWidth = 2;
      const offset = Math.round(p * 12);
      for (let x = -h; x < w + h; x += 7) {
        ctx.beginPath();
        ctx.moveTo(x + offset, 0);
        ctx.lineTo(x + offset + h, h);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(8, 6, w - 16, h - 12);
      break;
    }

    default:
      drawProceduralScene(ctx, 'coastal-sunset', sceneTime, w, h);
      break;
  }

  ctx.restore();
}

function drawTransitionPreview(
  ctx: CanvasRenderingContext2D,
  t: TransitionType,
  progress: number,
  w: number,
  h: number
): void {
  const p = clamp(progress, 0, 1);
  const e = easeInOut(p);
  const bell = Math.sin(p * Math.PI); // peaks at 0.5
  const canvases = getScratchCanvases();
  if (!canvases) return;
  const [cA, cB] = canvases;
  const ctxA = cA.getContext('2d');
  const ctxB = cB.getContext('2d');
  if (!ctxA || !ctxB) return;

  drawProceduralScene(ctxA, 'coastal-sunset', 2.0 + p * 0.6, w, h);
  drawProceduralScene(ctxB, 'city-night-hyperlapse', 2.0 + p * 0.6, w, h);

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  switch (t) {
    case 'whisper': {
      // Signature Whisper: ethereal feathered cross-blur, subtle horizontal air-drift & warm luminous veil
      const blurPx = (bell * 4.5).toFixed(1);
      const drift = (p - 0.5) * 14;
      ctx.save();
      ctx.filter = `blur(${blurPx}px)`;
      ctx.globalAlpha = 1 - e;
      ctx.drawImage(cA, -drift, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, drift * 0.6, 0);
      ctx.restore();
      // Luminous veil bloom peaking at midpoint
      const veil = ctx.createRadialGradient(w * (0.35 + p * 0.3), h * 0.45, 4, w / 2, h / 2, w * 0.65);
      veil.addColorStop(0, `rgba(255, 245, 230, ${(bell * 0.52).toFixed(2)})`);
      veil.addColorStop(0.5, `rgba(192, 132, 252, ${(bell * 0.28).toFixed(2)})`);
      veil.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'cross-dissolve': {
      ctx.drawImage(cA, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, 0, 0);
      break;
    }

    case 'additive-dissolve': {
      ctx.globalAlpha = Math.min(1, 1.35 * (1 - p));
      ctx.drawImage(cA, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, 1.35 * p);
      ctx.drawImage(cB, 0, 0);
      break;
    }

    case 'luma-fade': {
      ctx.drawImage(cA, 0, 0);
      ctx.save();
      ctx.globalAlpha = e;
      const g = ctx.createRadialGradient(w / 2, h * 0.42, 2, w / 2, h * 0.42, w * Math.max(0.05, e * 0.85));
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.drawImage(cB, 0, 0);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.globalAlpha = bell * 0.35;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'blur-dissolve': {
      ctx.filter = `blur(${(bell * 6).toFixed(1)}px)`;
      ctx.drawImage(cA, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, 0, 0);
      break;
    }

    case 'dip-to-black': {
      if (p < 0.5) {
        ctx.drawImage(cA, 0, 0);
        ctx.fillStyle = `rgba(0, 0, 0, ${(p * 2).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.drawImage(cB, 0, 0);
        ctx.fillStyle = `rgba(0, 0, 0, ${((1 - p) * 2).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }

    case 'dip-to-white': {
      if (p < 0.5) {
        ctx.drawImage(cA, 0, 0);
        ctx.fillStyle = `rgba(255, 255, 255, ${(p * 2).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.drawImage(cB, 0, 0);
        ctx.fillStyle = `rgba(255, 255, 255, ${((1 - p) * 2).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }

    case 'flash-cut': {
      ctx.drawImage(p < 0.5 ? cA : cB, 0, 0);
      const flash = Math.pow(bell, 2);
      ctx.fillStyle = `rgba(255, 251, 240, ${(flash * 0.96).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'film-burn': {
      ctx.drawImage(cA, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'screen';
      const flare = ctx.createRadialGradient(w * (1 - p), h * 0.35, 4, w * (1 - p), h * 0.5, w * 0.72);
      flare.addColorStop(0, `rgba(255, 220, 120, ${(bell * 0.95).toFixed(2)})`);
      flare.addColorStop(0.45, `rgba(249, 115, 22, ${(bell * 0.78).toFixed(2)})`);
      flare.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = flare;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'burn-through': {
      ctx.drawImage(cA, 0, 0);
      const r = e * Math.hypot(w, h) * 0.65;
      ctx.save();
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(cB, 0, 0);
      ctx.restore();
      if (bell > 0.05) {
        ctx.strokeStyle = `rgba(255, 130, 30, ${(bell * 0.95).toFixed(2)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case 'bloom-dissolve': {
      ctx.drawImage(cA, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'screen';
      const bloom = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.6);
      bloom.addColorStop(0, `rgba(254, 240, 138, ${(bell * 0.78).toFixed(2)})`);
      bloom.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'whip-pan': {
      const dx = e * w;
      ctx.filter = `blur(${(bell * 5).toFixed(1)}px)`;
      ctx.drawImage(cA, -dx, 0);
      ctx.drawImage(cB, w - dx, 0);
      break;
    }

    case 'whip-spin': {
      const angle = (p < 0.5 ? e : e - 1) * Math.PI * 0.85;
      ctx.translate(w / 2, h / 2);
      ctx.rotate(angle);
      ctx.scale(1 + bell * 0.22, 1 + bell * 0.22);
      ctx.translate(-w / 2, -h / 2);
      ctx.filter = `blur(${(bell * 3.5).toFixed(1)}px)`;
      ctx.drawImage(p < 0.5 ? cA : cB, 0, 0);
      break;
    }

    case 'push': {
      const dx = e * w;
      ctx.drawImage(cA, -dx, 0);
      ctx.drawImage(cB, w - dx, 0);
      break;
    }

    case 'slide-left': {
      ctx.drawImage(cA, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${(e * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
      const x = (1 - e) * w;
      ctx.drawImage(cB, x, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(x - 1, 0, 2, h);
      break;
    }

    case 'zoom': {
      const scA = 1 + e * 0.65;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(scA, scA);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(cA, 0, 0);
      ctx.restore();
      const scB = 0.72 + e * 0.28;
      ctx.save();
      ctx.globalAlpha = e;
      ctx.translate(w / 2, h / 2);
      ctx.scale(scB, scB);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(cB, 0, 0);
      ctx.restore();
      break;
    }

    case 'zoom-out': {
      const scA = 1 - e * 0.35;
      ctx.drawImage(cB, 0, 0);
      ctx.save();
      ctx.globalAlpha = 1 - e;
      ctx.translate(w / 2, h / 2);
      ctx.scale(scA, scA);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(cA, 0, 0);
      ctx.restore();
      break;
    }

    case 'wipe-right': {
      ctx.drawImage(cA, 0, 0);
      const cutX = e * w;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cutX, h);
      ctx.clip();
      ctx.drawImage(cB, 0, 0);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(cutX - 1, 0, 2, h);
      break;
    }

    case 'iris-circle': {
      ctx.drawImage(cA, 0, 0);
      const r = e * Math.hypot(w / 2, h / 2) * 1.05;
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(cB, 0, 0);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'clock-wipe': {
      ctx.drawImage(cA, 0, 0);
      const endAngle = -Math.PI / 2 + e * Math.PI * 2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, Math.hypot(w, h), -Math.PI / 2, endAngle);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(cB, 0, 0);
      ctx.restore();
      break;
    }

    case 'glitch-cut': {
      ctx.drawImage(p < 0.5 ? cA : cB, 0, 0);
      const slices = 8;
      for (let i = 0; i < slices; i++) {
        const sy = (i / slices) * h;
        const sh = h / slices;
        const shift = Math.sin(i * 17.3 + p * 30) * bell * 26;
        const src = (i + Math.floor(p * 10)) % 2 === 0 ? cB : cA;
        if (bell > 0.15) {
          ctx.drawImage(src, 0, sy, w, sh, shift, sy, w, sh);
          ctx.fillStyle = i % 2 === 0 ? `rgba(244, 63, 94, ${(bell * 0.35).toFixed(2)})` : `rgba(34, 211, 238, ${(bell * 0.35).toFixed(2)})`;
          ctx.fillRect(0, sy, w, sh * 0.35);
        }
      }
      break;
    }

    case 'morph': {
      const strips = 18;
      const amp = bell * 10;
      for (let i = 0; i < strips; i++) {
        const sy = (i / strips) * h;
        const sh = h / strips + 1;
        const dx = Math.sin(i * 0.7 + p * Math.PI * 3) * amp;
        ctx.globalAlpha = 1 - e;
        ctx.drawImage(cA, 0, sy, w, sh, dx, sy, w, sh);
        ctx.globalAlpha = e;
        ctx.drawImage(cB, 0, sy, w, sh, -dx, sy, w, sh);
      }
      break;
    }

    case 'cross-warp': {
      const squeezeA = Math.max(0.05, 1 - e);
      const squeezeB = Math.max(0.05, e);
      ctx.drawImage(cA, 0, 0, w, h, 0, 0, w * squeezeA, h);
      ctx.drawImage(cB, 0, 0, w, h, w * squeezeA, 0, w * squeezeB, h);
      break;
    }

    default: {
      ctx.drawImage(cA, 0, 0);
      ctx.globalAlpha = e;
      ctx.drawImage(cB, 0, 0);
      break;
    }
  }

  ctx.restore();
}

function drawSpecAtProgress(
  ctx: CanvasRenderingContext2D,
  spec: PreviewSpec,
  progress: number,
  w: number,
  h: number
): void {
  const p = clamp(progress, 0, 1);
  if (spec.kind === 'effect') {
    drawEffectPreview(ctx, spec.effectType, p, w, h);
  } else if (spec.kind === 'transition') {
    drawTransitionPreview(ctx, spec.transitionType, p, w, h);
  } else if (spec.kind === 'title') {
    drawProceduralScene(ctx, 'forest-drone', 0.8 + p * 2.5, w, h);
    ctx.fillStyle = 'rgba(8, 10, 14, 0.52)';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.04, -h * 0.02);
    ctx.scale(0.92, 0.92);
    const previewTitle: TitleSettings = {
      ...spec.title,
      fontSize: Math.min(spec.title.fontSize, 62),
    };
    drawTitleOverlay(ctx, previewTitle, p * 3.8, 4.0, w, h);
    ctx.restore();
  } else if (spec.kind === 'generator') {
    const gen: GeneratorSettings = {
      ...spec.generator,
      presetId: spec.presetId || spec.generator.presetId,
    };
    drawGenerator(ctx, gen, p * 4.8, w, h, 30);
  }
}

function renderRestingDataUrl(spec: PreviewSpec): string {
  const key = JSON.stringify(spec);
  const cached = previewCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = PREVIEW_W;
  canvas.height = PREVIEW_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const restingProgress = spec.kind === 'title' ? 0.42 : 0.5;
  drawSpecAtProgress(ctx, spec, restingProgress, PREVIEW_W, PREVIEW_H);

  const url = canvas.toDataURL('image/jpeg', 0.85);
  previewCache.set(key, url);
  return url;
}

export const PresetPreviewThumb: React.FC<{
  spec: PreviewSpec;
  alt: string;
  height?: number;
}> = ({ spec, alt, height = 54 }) => {
  const restingSrc = useMemo(() => renderRestingDataUrl(spec), [spec]);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<number>(0.5);

  const drawLiveFrame = useCallback(
    (progress: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      drawSpecAtProgress(ctx, spec, progress, PREVIEW_W, PREVIEW_H);
    },
    [spec]
  );

  useEffect(() => {
    if (hoverProgress === null) return;
    drawLiveFrame(hoverProgress);
  }, [hoverProgress, drawLiveFrame]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const next = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    pendingProgressRef.current = next;
    if (hoverProgress === null) {
      setHoverProgress(next);
      return;
    }
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setHoverProgress(pendingProgressRef.current);
        drawLiveFrame(pendingProgressRef.current);
      });
    }
  };

  const handleMouseLeave = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHoverProgress(null);
  };

  return (
    <div
      className="fcp-effect-tile-preview"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        height,
        padding: 0,
        overflow: 'hidden',
        position: 'relative',
        background: '#0d0e11',
        borderRadius: 8,
      }}
    >
      {hoverProgress === null ? (
        restingSrc && (
          <img
            src={restingSrc}
            alt={alt}
            draggable={false}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        )
      ) : (
        <>
          <canvas
            ref={canvasRef}
            width={PREVIEW_W}
            height={PREVIEW_H}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${(hoverProgress * 100).toFixed(1)}%`,
              width: 1.5,
              background: '#ff5c62',
              boxShadow: '0 0 6px rgba(255, 92, 98, 0.9)',
              pointerEvents: 'none',
            }}
          />
        </>
      )}
    </div>
  );
};
