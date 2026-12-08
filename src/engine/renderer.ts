import type {
  ClipColorGrade,
  ClipEffect,
  ClipMask,
  FcpProject,
  GeneratorSettings,
  Keyframe,
  KeyframeEasing,
  MediaAsset,
  SpeedRampConfig,
  TimelineClip,
  TimelineTransition,
  TitleSettings,
} from '../types/editor';
import { drawProceduralScene } from '../utils/demoMedia';
import { clamp, formatTimecode } from '../utils/timecode';
import { getAnimatedFrameAt, getAnimatedTrack } from './animatedImageCache';
import { applyCurvesAndLutToImageData, buildCurveTable, hasActiveCurvesOrLut } from './lutParser';
import {
  webglCompositor,
  type GlChromaKeyParams,
  type GlEffectParam,
  type GlGradeParams,
  type GlLumaKeyParams,
  type GlShapeMaskParams,
  type GlTransitionOptions,
} from './webglCompositor';

export interface ExportOverlayOptions {
  burnTimecode?: boolean;
  timecodePos?: string;
  watermarkText?: string;
  watermarkOpacity?: number;
  scalingMode?: 'fit' | 'fill' | 'stretch';
}

export interface RenderFrameOptions {
  bypassColor?: boolean;
  splitCompareX?: number;
  renderCaptions?: boolean;
  gamutWarning?: boolean;
  exportOverlays?: ExportOverlayOptions;
}

interface CanvasBuffer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

// Reusable offscreen scratch buffers (zero per-frame allocations)
let lutScratchCanvas: HTMLCanvasElement | null = null;
let clipSourceCanvas: HTMLCanvasElement | null = null;
let transitionCanvasA: HTMLCanvasElement | null = null;
let transitionCanvasB: HTMLCanvasElement | null = null;
let fxTempCanvas: HTMLCanvasElement | null = null;

function ensureOffscreen(
  existing: HTMLCanvasElement | null,
  w: number,
  h: number,
  willReadFrequently = false
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined' || w <= 0 || h <= 0) return null;
  const targetW = Math.max(1, Math.round(w));
  const targetH = Math.max(1, Math.round(h));
  const canvas = existing ?? document.createElement('canvas');
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined);
  return ctx ? { canvas, ctx } : null;
}

function getLutScratch(w: number, h: number): CanvasBuffer | null {
  const buf = ensureOffscreen(lutScratchCanvas, w, h, true);
  if (buf) lutScratchCanvas = buf.canvas;
  return buf;
}

function getClipSourceScratch(w: number, h: number): CanvasBuffer | null {
  const buf = ensureOffscreen(clipSourceCanvas, w, h, false);
  if (buf) clipSourceCanvas = buf.canvas;
  return buf;
}

function getTransitionBuffers(w: number, h: number): { a: CanvasBuffer; b: CanvasBuffer } | null {
  const a = ensureOffscreen(transitionCanvasA, w, h, false);
  const b = ensureOffscreen(transitionCanvasB, w, h, false);
  if (!a || !b) return null;
  transitionCanvasA = a.canvas;
  transitionCanvasB = b.canvas;
  return { a, b };
}

function getFxTempScratch(w: number, h: number): CanvasBuffer | null {
  const buf = ensureOffscreen(fxTempCanvas, w, h, false);
  if (buf) fxTempCanvas = buf.canvas;
  return buf;
}

// Media element caches for smooth 60fps Canvas playback & scrubbing
const videoCache = new Map<string, HTMLVideoElement>();
const imageCache = new Map<string, HTMLImageElement>();

export function getVideoElement(asset: MediaAsset): HTMLVideoElement | null {
  if (!asset.srcUrl || asset.kind !== 'video') return null;
  let el = videoCache.get(asset.id);
  if (!el) {
    el = document.createElement('video');
    el.src = asset.srcUrl;
    el.muted = true; // Audio is handled by WebAudio engine (or synced separately)
    el.playsInline = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    videoCache.set(asset.id, el);
  }
  return el;
}

export function getImageElement(asset: MediaAsset): HTMLImageElement | null {
  if (!asset.srcUrl || asset.kind !== 'image') return null;
  let el = imageCache.get(asset.id);
  if (!el) {
    el = new Image();
    el.src = asset.srcUrl;
    el.crossOrigin = 'anonymous';
    imageCache.set(asset.id, el);
  }
  return el;
}

/**
 * Applies easing curve to normalized progress (0..1).
 * Supports linear, ease-in, ease-out, ease-in-out, and cubic-bezier.
 */
export function applyTransitionEasing(
  progress: number,
  easing?: KeyframeEasing | 'cubic-bezier' | string
): number {
  const t = clamp(progress, 0, 1);
  switch (easing) {
    case 'linear':
      return t;
    case 'ease-in':
      return t * t * t;
    case 'ease-out':
      return 1 - Math.pow(1 - t, 3);
    case 'cubic-bezier':
      // Expressive S-curve cubic approximation (0.22, 1, 0.36, 1)
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'ease-in-out':
    default:
      return t * t * (3 - 2 * t);
  }
}

/**
 * Evaluates a keyframed parameter at local clip time (seconds from clip start)
 * supporting Linear, Ease In, Ease Out, and Ease In-Out (Smoothstep) easing.
 */
export function evaluateKeyframes(
  keyframes: Keyframe[] | undefined,
  localTime: number,
  fallback: number
): number {
  if (!keyframes || keyframes.length === 0) return fallback;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0].value;
  if (localTime >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const t = (localTime - a.time) / span;
      const mode = a.easing || 'ease-in-out';
      let ease = t;
      if (mode === 'ease-in') {
        ease = t * t;
      } else if (mode === 'ease-out') {
        ease = 1 - (1 - t) * (1 - t);
      } else if (mode === 'ease-in-out') {
        ease = t * t * (3 - 2 * t);
      }
      return a.value + (b.value - a.value) * ease;
    }
  }
  return fallback;
}

/**
 * Piecewise-linear speed ramping integrator.
 * Maps a timeline local offset `localTime` (0..duration) to source-media elapsed seconds.
 */
export function mapClipTimeWithSpeedRamp(
  localTime: number,
  duration: number,
  speedRamp: SpeedRampConfig | undefined,
  baseSpeed = 1
): number {
  const safeBase = Number.isFinite(baseSpeed) && baseSpeed > 0 ? baseSpeed : 1;
  const safeLocal = Math.max(0, localTime);
  if (!speedRamp || !speedRamp.enabled || !speedRamp.points || speedRamp.points.length === 0) {
    return safeLocal * safeBase;
  }

  const safeDur = Math.max(0.001, duration);
  const allNormalized =
    safeDur > 1.05 && speedRamp.points.every((p) => p.time >= 0 && p.time <= 1.001);

  const pts = speedRamp.points
    .map((p) => ({
      time: clamp(allNormalized ? p.time * safeDur : p.time, 0, safeDur),
      speed: clamp(Number.isFinite(p.speed) ? p.speed : 1, 0, 16) * safeBase,
    }))
    .sort((a, b) => a.time - b.time);

  // Ensure endpoints cover [0, safeDur]
  if (pts[0].time > 0) {
    pts.unshift({ time: 0, speed: pts[0].speed });
  }
  if (pts[pts.length - 1].time < safeDur) {
    pts.push({ time: safeDur, speed: pts[pts.length - 1].speed });
  }

  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (safeLocal <= p0.time) break;
    const segLen = Math.max(0.00001, p1.time - p0.time);
    const segEnd = Math.min(safeLocal, p1.time);
    const dt = segEnd - p0.time;
    if (dt <= 0) continue;
    const frac = dt / segLen;
    const endSpeed = p0.speed + (p1.speed - p0.speed) * frac;
    acc += 0.5 * (p0.speed + endSpeed) * dt;
    if (safeLocal <= p1.time) break;
  }

  return acc;
}

function drawMediaWithScaling(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  scalingMode: 'fit' | 'fill' | 'stretch' = 'fit'
): void {
  if (srcW <= 0 || srcH <= 0) return;
  if (scalingMode === 'stretch') {
    ctx.drawImage(source, 0, 0, w, h);
    return;
  }
  const ratio =
    scalingMode === 'fill'
      ? Math.max(w / srcW, h / srcH)
      : Math.min(w / srcW, h / srcH);
  const dw = srcW * ratio;
  const dh = srcH * ratio;
  ctx.drawImage(source, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function buildCssFilter(color: ClipColorGrade, effects: ClipEffect[]): string {
  const filters: string[] = [];

  if (color.enabled) {
    const wheelLuma =
      (color.global.luma + color.midtones.luma * 0.7 + color.highlights.luma * 0.4 + color.shadows.luma * 0.4) *
      45;
    const brightness = clamp(100 + color.exposure * 0.8 + wheelLuma, 10, 250);
    const contrast = clamp(100 + color.contrast * 0.9, 10, 260);
    const saturate = clamp(100 + color.saturation, 0, 280);
    if (Math.abs(brightness - 100) > 0.5) filters.push(`brightness(${brightness.toFixed(1)}%)`);
    if (Math.abs(contrast - 100) > 0.5) filters.push(`contrast(${contrast.toFixed(1)}%)`);
    if (Math.abs(saturate - 100) > 0.5) filters.push(`saturate(${saturate.toFixed(1)}%)`);
  }

  for (const fx of effects) {
    if (!fx.enabled || fx.intensity <= 0) continue;
    const amt = fx.intensity / 100;
    if (fx.type === 'gaussian-blur') {
      filters.push(`blur(${(amt * 18).toFixed(1)}px)`);
    } else if (fx.type === 'black-and-white') {
      filters.push(`grayscale(${Math.round(amt * 100)}%)`);
      filters.push(`contrast(${Math.round(100 + amt * 18)}%)`);
    } else if (fx.type === 'sepia') {
      filters.push(`sepia(${Math.round(amt * 100)}%)`);
    } else if (fx.type === 'sharpen') {
      filters.push(`contrast(${Math.round(100 + amt * 22)}%)`);
    }
  }

  return filters.length > 0 ? filters.join(' ') : 'none';
}

function drawColorTintOverlay(
  ctx: CanvasRenderingContext2D,
  color: ClipColorGrade,
  w: number,
  h: number
): void {
  if (!color.enabled) return;

  if (Math.abs(color.temperature) > 2) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const alpha = Math.min(0.45, (Math.abs(color.temperature) / 100) * 0.42);
    ctx.fillStyle =
      color.temperature > 0
        ? `rgba(255, 165, 65, ${alpha})`
        : `rgba(70, 155, 255, ${alpha})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const wx = color.global.x + color.midtones.x * 0.75 + color.highlights.x * 0.45 + color.shadows.x * 0.45;
  const wy = color.global.y + color.midtones.y * 0.75 + color.highlights.y * 0.45 + color.shadows.y * 0.45;
  const mag = Math.hypot(wx, wy);
  if (mag > 0.04) {
    const angle = (Math.atan2(wy, wx) * 180) / Math.PI;
    const hue = (angle + 360) % 360;
    ctx.save();
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = `hsla(${hue.toFixed(0)}, 75%, 52%, ${Math.min(0.4, mag * 0.32)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function drawSupplementalEffects(
  ctx: CanvasRenderingContext2D,
  effects: ClipEffect[],
  w: number,
  h: number,
  t: number,
  sourceCanvas?: HTMLCanvasElement | null
): void {
  for (const fx of effects) {
    if (!fx.enabled || fx.intensity <= 0) continue;
    const amt = fx.intensity / 100;

    if (fx.type === 'film-damage') {
      const scratches = typeof fx.params?.scratches === 'number' ? fx.params.scratches / 100 : 0.55;
      const dust = typeof fx.params?.dust === 'number' ? fx.params.dust / 100 : 0.45;
      const flicker = typeof fx.params?.flicker === 'number' ? fx.params.flicker / 100 : 0.35;
      const seed = Math.floor(t * 18);

      ctx.save();
      // Subtle projector gate flicker
      if (flicker > 0.01) {
        const fl = ((Math.sin(seed * 19.31) * 43758.5453) % 1 + 1) % 1;
        ctx.fillStyle = fl > 0.5 ? `rgba(255,245,220,${(fl - 0.5) * 0.14 * amt * flicker})` : `rgba(0,0,0,${(0.5 - fl) * 0.2 * amt * flicker})`;
        ctx.fillRect(0, 0, w, h);
      }
      // Vertical projector scratches
      const scratchCount = Math.round(4 * scratches * amt);
      ctx.strokeStyle = `rgba(255,250,235,${(0.32 * amt).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, w * 0.0009);
      for (let i = 0; i < scratchCount; i++) {
        const sx = (((Math.sin(i * 41.7 + seed * 3.17) * 43758.5453) % 1) + 1) % 1;
        ctx.beginPath();
        ctx.moveTo(sx * w, 0);
        ctx.lineTo(sx * w + (sx - 0.5) * 8, h);
        ctx.stroke();
      }
      // Dust specks
      const dustCount = Math.round(40 * dust * amt);
      for (let i = 0; i < dustCount; i++) {
        const dx = (((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1) + 1) % 1;
        const dy = (((Math.sin(i * 39.346 + seed * 11.135) * 23421.631) % 1) + 1) % 1;
        const r = Math.max(1, (((Math.sin(i * 7.1 + seed) * 100) % 1 + 1) % 1) * 2.5 * (w / 1920));
        ctx.fillStyle = i % 3 === 0 ? `rgba(255,255,255,${0.35 * amt})` : `rgba(12,10,8,${0.45 * amt})`;
        ctx.beginPath();
        ctx.arc(dx * w, dy * h, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (fx.type === 'directional-blur' && sourceCanvas) {
      const angleDeg = typeof fx.params?.angle === 'number' ? fx.params.angle : 0;
      const dist = (typeof fx.params?.distance === 'number' ? fx.params.distance : 40) * amt * (w / 1920) * 0.45;
      const rad = (angleDeg * Math.PI) / 180;
      const dx = Math.cos(rad) * dist;
      const dy = Math.sin(rad) * dist;
      ctx.save();
      ctx.globalAlpha = 0.22;
      for (let s = -2; s <= 2; s++) {
        if (s === 0) continue;
        ctx.drawImage(sourceCanvas, dx * (s / 2), dy * (s / 2), w, h);
      }
      ctx.restore();
    } else if (fx.type === 'radial-blur' && sourceCanvas) {
      const cx = ((typeof fx.params?.centerX === 'number' ? fx.params.centerX : 50) / 100) * w;
      const cy = ((typeof fx.params?.centerY === 'number' ? fx.params.centerY : 50) / 100) * h;
      const mode = fx.params?.mode === 'spin' ? 'spin' : 'zoom';
      ctx.save();
      ctx.globalAlpha = 0.16 * amt;
      for (let s = 1; s <= 4; s++) {
        ctx.save();
        ctx.translate(cx, cy);
        if (mode === 'spin') {
          ctx.rotate((s * 0.018 * amt) * (s % 2 === 0 ? 1 : -1));
        } else {
          const sc = 1 + s * 0.018 * amt;
          ctx.scale(sc, sc);
        }
        ctx.translate(-cx, -cy);
        ctx.drawImage(sourceCanvas, 0, 0, w, h);
        ctx.restore();
      }
      ctx.restore();
    } else if (fx.type === 'tilt-shift' && sourceCanvas) {
      const focusY = ((typeof fx.params?.focusY === 'number' ? fx.params.focusY : 50) / 100) * h;
      const bandH = ((typeof fx.params?.bandHeight === 'number' ? fx.params.bandHeight : 30) / 100) * h;
      const topH = Math.max(0, focusY - bandH / 2);
      const botY = Math.min(h, focusY + bandH / 2);
      const tmp = getFxTempScratch(w, h);
      if (tmp) {
        tmp.ctx.clearRect(0, 0, w, h);
        tmp.ctx.filter = `blur(${(amt * 12).toFixed(1)}px)`;
        tmp.ctx.drawImage(sourceCanvas, 0, 0, w, h);
        tmp.ctx.filter = 'none';
        ctx.save();
        if (topH > 1) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, w, topH);
          ctx.clip();
          ctx.drawImage(tmp.canvas, 0, 0, w, h);
          ctx.restore();
        }
        if (h - botY > 1) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, botY, w, h - botY);
          ctx.clip();
          ctx.drawImage(tmp.canvas, 0, 0, w, h);
          ctx.restore();
        }
        ctx.restore();
      }
    }
  }
}

function drawPostEffectsCanvas2D(
  ctx: CanvasRenderingContext2D,
  effects: ClipEffect[],
  w: number,
  h: number,
  t: number
): void {
  for (const fx of effects) {
    if (!fx.enabled || fx.intensity <= 0) continue;
    const amt = fx.intensity / 100;

    if (fx.type === 'vignette') {
      ctx.save();
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.24, w / 2, h / 2, w * 0.68);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(amt * 0.85).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } else if (fx.type === 'letterbox') {
      const barH = h * 0.125 * amt;
      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);
      ctx.restore();
    } else if (fx.type === 'film-grain') {
      ctx.save();
      ctx.globalAlpha = amt * 0.22;
      const seed = Math.floor(t * 24);
      for (let i = 0; i < 180; i++) {
        const gx = (((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1) + 1) % 1;
        const gy = (((Math.sin(i * 39.346 + seed * 11.135) * 23421.631) % 1) + 1) % 1;
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
        ctx.fillRect(gx * w, gy * h, 2, 2);
      }
      ctx.restore();
    } else if (fx.type === 'chromatic') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = `rgba(255, 45, 85, ${(amt * 0.28).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, w * 0.004 * amt);
      ctx.strokeRect(amt * 6, 0, w - amt * 12, h);
      ctx.strokeStyle = `rgba(45, 200, 255, ${(amt * 0.28).toFixed(2)})`;
      ctx.strokeRect(-amt * 4, 0, w + amt * 8, h);
      ctx.restore();
    } else if (fx.type === 'vhs-crt') {
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${(0.22 * amt).toFixed(2)})`;
      const step = Math.max(3, Math.round(h / 180));
      for (let y = 0; y < h; y += step * 2) {
        ctx.fillRect(0, y, w, step);
      }
      ctx.restore();
    } else if (fx.type === 'duotone') {
      ctx.save();
      ctx.globalCompositeOperation = 'color';
      ctx.globalAlpha = amt * 0.65;
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, typeof fx.params?.darkColor === 'string' ? fx.params.darkColor : '#141C47');
      grad.addColorStop(1, typeof fx.params?.lightColor === 'string' ? fx.params.lightColor : '#FFB86B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }
}

function applyCanvas2dShapeMask(ctx: CanvasRenderingContext2D, mask: ClipMask, w: number, h: number): void {
  const cx = (0.5 + mask.x * 0.5) * w;
  const cy = (0.5 + mask.y * 0.5) * h;
  const mw = Math.max(2, mask.width * w);
  const mh = Math.max(2, mask.height * h);
  const rot = ((mask.rotation ?? 0) * Math.PI) / 180;

  ctx.beginPath();
  if (mask.invert) {
    ctx.rect(0, 0, w, h);
  }
  ctx.save();
  ctx.translate(cx, cy);
  if (Math.abs(rot) > 0.001) ctx.rotate(rot);
  if (mask.shape === 'ellipse') {
    ctx.ellipse(0, 0, mw / 2, mh / 2, 0, 0, Math.PI * 2, mask.invert);
  } else {
    ctx.rect(-mw / 2, -mh / 2, mw, mh);
  }
  ctx.restore();
  ctx.clip(mask.invert ? 'evenodd' : 'nonzero');
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#0E1016').trim().replace(/^#/, '');
  let r = 14;
  let g = 16;
  let b = 22;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 14;
    g = parseInt(clean[1] + clean[1], 16) || 16;
    b = parseInt(clean[2] + clean[2], 16) || 22;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 14;
    g = parseInt(clean.slice(2, 4), 16) || 16;
    b = parseInt(clean.slice(4, 6), 16) || 22;
  }
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  trackingPx: number,
  stroke?: { color: string; width: number }
): void {
  const ctxAny = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in ctxAny) {
    ctxAny.letterSpacing = `${trackingPx.toFixed(1)}px`;
  }
  if (stroke && stroke.width > 0) {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
  if ('letterSpacing' in ctxAny) {
    ctxAny.letterSpacing = '0px';
  }
}

/**
 * Renders all 16 Wave 2 Motion Titles (plus legacy preset IDs) with full typography,
 * background box/pill styling, stroke, shadow, and in/out animations.
 */
export function drawTitleOverlay(
  ctx: CanvasRenderingContext2D,
  title: TitleSettings,
  localTime: number,
  duration: number,
  w: number,
  h: number
): void {
  const s = w / 1920;
  const animMode = (title.animation || 'fade') as string;
  const inDur = Math.min(0.45, Math.max(0.15, duration * 0.2));
  const outDur = Math.min(0.4, Math.max(0.15, duration * 0.18));
  const inRaw = clamp(localTime / inDur, 0, 1);
  const outRaw = clamp((duration - localTime) / outDur, 0, 1);
  const inEase = applyTransitionEasing(inRaw, 'ease-out');
  const outEase = applyTransitionEasing(outRaw, 'ease-in');
  const env = animMode === 'none' ? 1 : Math.min(inEase, outEase);

  const fontSize = Math.max(12, title.fontSize * s);
  const subSize = Math.max(10, fontSize * 0.38);
  const fontWeight = title.fontWeight ?? 700;
  const tracking = (title.tracking ?? 0) * s;
  const bgAlpha = clamp((title.bgOpacity ?? 78) / 100, 0, 1);
  const bgFill = hexToRgba(title.bgColor || '#0E1016', bgAlpha);
  const stroke =
    title.strokeWidth && title.strokeWidth > 0
      ? { color: title.strokeColor || '#000000', width: title.strokeWidth * s }
      : undefined;

  // Typewriter text slicing
  let displayText = title.text || '';
  if (animMode === 'typewriter') {
    const typeSpan = Math.min(1.4, Math.max(0.4, duration * 0.55));
    const count = Math.floor(clamp(localTime / typeSpan, 0, 1) * displayText.length);
    const cursor = Math.floor(localTime * 3) % 2 === 0 ? '▌' : '';
    displayText = displayText.slice(0, count) + (count < displayText.length ? cursor : cursor);
  }

  // Normalize legacy preset IDs
  const presetId =
    title.presetId === 'basic-title'
      ? 'center-title'
      : title.presetId === 'cinematic-opener'
      ? 'split-reveal'
      : title.presetId === 'bold-callout'
      ? 'bold-opener'
      : title.presetId === 'scrolling-credits'
      ? 'end-credits'
      : title.presetId;

  ctx.save();

  // Global animation transforms
  if (animMode === 'fade' || animMode === 'blur-in' || animMode === 'slide-up' || animMode === 'pop' || animMode === 'split') {
    ctx.globalAlpha *= env;
  }
  if (animMode === 'slide-up') {
    ctx.translate(0, (1 - inEase) * 34 * s);
  } else if (animMode === 'pop') {
    const popScale = inRaw < 1 ? 0.72 + inEase * 0.34 - Math.max(0, inEase - 0.8) * 0.3 : 1;
    ctx.translate(w / 2, h / 2);
    ctx.scale(popScale, popScale);
    ctx.translate(-w / 2, -h / 2);
  } else if (animMode === 'blur-in' && inRaw < 0.99) {
    ctx.filter = `blur(${((1 - inEase) * 10 * s).toFixed(1)}px)`;
  }

  // Optional user posX/posY offset
  if (title.posX || title.posY) {
    ctx.translate((title.posX ?? 0) * s, (title.posY ?? 0) * s);
  }

  ctx.textBaseline = 'alphabetic';

  switch (presetId) {
    case 'lower-third': {
      const padX = 96 * s;
      const baseY = h * 0.82;
      const slideX = (1 - inEase) * -42 * s;
      ctx.translate(slideX, 0);

      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      const textW = ctx.measureText(displayText).width;
      ctx.font = `500 ${subSize}px ${title.fontFamily}`;
      const subW = title.subtitle ? ctx.measureText(title.subtitle).width : 0;
      const boxW = Math.max(460 * s, Math.max(textW, subW) + 72 * s);
      const boxH = fontSize * (title.subtitle ? 2.15 : 1.5);
      const boxY = baseY - fontSize * 1.05;

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(padX - 18 * s, boxY, boxW, boxH, 8 * s);
        ctx.fill();
      }
      ctx.fillStyle = title.accentColor;
      ctx.beginPath();
      ctx.roundRect(padX - 18 * s, boxY, 7 * s, boxH, 3 * s);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 12 * s;
      drawTrackedText(ctx, displayText, padX + 8 * s, baseY, tracking, stroke);

      if (title.subtitle) {
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = 'rgba(235, 235, 245, 0.86)';
        drawTrackedText(ctx, title.subtitle, padX + 8 * s, baseY + subSize * 1.48, tracking * 0.5);
      }
      break;
    }

    case 'minimal-tag': {
      const x = 84 * s;
      const y = h * 0.84;
      ctx.textAlign = 'left';
      ctx.fillStyle = title.accentColor;
      ctx.fillRect(x, y - fontSize * 1.15, 44 * s * inEase, 3 * s);

      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 8 * s;
      drawTrackedText(ctx, displayText, x, y, tracking, stroke);

      if (title.subtitle) {
        ctx.font = `400 ${subSize * 0.92}px ${title.fontFamily}`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        drawTrackedText(ctx, title.subtitle, x, y + subSize * 1.4, tracking * 0.6);
      }
      break;
    }

    case 'glass-pill': {
      const x = 88 * s;
      const y = h * 0.83;
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      const tw = ctx.measureText(displayText).width;
      ctx.font = `500 ${subSize}px ${title.fontFamily}`;
      const sw = title.subtitle ? ctx.measureText(title.subtitle).width : 0;
      const badgeW = title.badgeText ? 76 * s : 24 * s;
      const pillW = Math.max(380 * s, Math.max(tw, sw) + badgeW + 64 * s);
      const pillH = fontSize * 2.1;
      const pillY = y - fontSize * 1.1;

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(x, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.5 * s;
        ctx.stroke();
      }

      // Live / Accent badge pill
      const badgeX = x + 18 * s;
      const badgeY = pillY + pillH / 2;
      if (title.badgeText) {
        ctx.fillStyle = title.accentColor;
        ctx.beginPath();
        ctx.roundRect(badgeX, badgeY - 15 * s, 66 * s, 30 * s, 15 * s);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 ${16 * s}px ${title.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title.badgeText, badgeX + 33 * s, badgeY);
        ctx.textBaseline = 'alphabetic';
      } else {
        ctx.fillStyle = title.accentColor;
        ctx.beginPath();
        ctx.arc(badgeX + 10 * s, badgeY, 7 * s, 0, Math.PI * 2);
        ctx.fill();
      }

      const textX = badgeX + badgeW + 14 * s;
      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      drawTrackedText(ctx, displayText, textX, y - 4 * s, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
        drawTrackedText(ctx, title.subtitle, textX, y + subSize * 1.35, tracking * 0.4);
      }
      break;
    }

    case 'news-ticker': {
      const barH = 74 * s;
      const barY = h - barH - 28 * s;
      const tagW = 240 * s;

      // Full-width ribbon
      ctx.fillStyle = bgFill;
      ctx.fillRect(0, barY, w, barH);
      ctx.fillStyle = title.accentColor;
      ctx.fillRect(0, barY, w, 4 * s);

      // Left badge
      ctx.fillStyle = title.accentColor;
      ctx.fillRect(0, barY, tagW, barH);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.max(14, fontSize * 0.82)}px ${title.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title.badgeText || displayText, tagW / 2, barY + barH / 2);

      // Scrolling crawl text
      const crawl = (title.subtitle || displayText) + '   •   ';
      ctx.save();
      ctx.beginPath();
      ctx.rect(tagW + 16 * s, barY, w - tagW - 32 * s, barH);
      ctx.clip();
      ctx.font = `600 ${Math.max(12, fontSize * 0.78)}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.textAlign = 'left';
      const cw = Math.max(200 * s, ctx.measureText(crawl).width);
      const offset = (localTime * 160 * s) % cw;
      ctx.fillText(crawl, tagW + 24 * s - offset, barY + barH / 2);
      ctx.fillText(crawl, tagW + 24 * s - offset + cw, barY + barH / 2);
      ctx.restore();
      ctx.textBaseline = 'alphabetic';
      break;
    }

    case 'bold-opener': {
      ctx.textAlign = title.align;
      const xPos = title.align === 'left' ? w * 0.1 : title.align === 'right' ? w * 0.9 : w * 0.5;
      const yPos = h * 0.5;

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.fillRect(0, yPos - fontSize * 1.15, w, fontSize * 2.2);
      }

      // Accent rule expanding outward
      const ruleW = 140 * s * inEase;
      ctx.fillStyle = title.accentColor;
      ctx.fillRect(xPos - (title.align === 'center' ? ruleW / 2 : title.align === 'right' ? ruleW : 0), yPos - fontSize * 0.98, ruleW, 6 * s);

      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 24 * s;
      drawTrackedText(ctx, displayText, xPos, yPos + fontSize * 0.1, tracking, stroke);

      if (title.subtitle) {
        ctx.font = `700 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, xPos, yPos + fontSize * 0.1 + subSize * 1.7, tracking * 0.8);
      }
      break;
    }

    case 'split-reveal': {
      const cx = w / 2;
      const cy = h / 2;
      const ruleW = Math.min(w * 0.55, 680 * s) * inEase;
      ctx.fillStyle = title.accentColor;
      ctx.fillRect(cx - ruleW / 2, cy - 2 * s, ruleW, 3 * s);

      ctx.textAlign = 'center';
      // Top clip reveal
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, cy - 4 * s);
      ctx.clip();
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 16 * s;
      drawTrackedText(ctx, displayText, cx, cy - 22 * s + (1 - inEase) * fontSize * 0.9, tracking, stroke);
      ctx.restore();

      // Bottom clip reveal
      if (title.subtitle) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, cy + 4 * s, w, h - cy);
        ctx.clip();
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, cx, cy + subSize * 1.55 - (1 - inEase) * subSize * 1.4, tracking * 0.9);
        ctx.restore();
      }
      break;
    }

    case 'typewriter-code': {
      const x = w * 0.12;
      const y = h * 0.5;
      const boxW = w * 0.76;
      const boxH = fontSize * 2.8;
      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(x - 28 * s, y - fontSize * 1.25, boxW, boxH, 12 * s);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(title.accentColor, 0.55);
        ctx.lineWidth = 2 * s;
        ctx.stroke();
        // Terminal window dots
        ['#EF4444', '#F59E0B', '#22C55E'].forEach((c, idx) => {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(x + idx * 18 * s, y - fontSize * 0.85, 5 * s, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      drawTrackedText(ctx, displayText, x, y + fontSize * 0.12, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, x, y + fontSize * 0.12 + subSize * 1.8, tracking * 0.5);
      }
      break;
    }

    case 'kinetic-pop': {
      const cx = w / 2;
      const cy = h * 0.52;
      ctx.textAlign = 'center';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 14 * s;
      drawTrackedText(
        ctx,
        displayText,
        cx,
        cy,
        tracking,
        stroke || { color: '#09090B', width: 8 * s }
      );
      if (title.subtitle) {
        ctx.font = `800 ${subSize * 1.15}px ${title.fontFamily}`;
        const sw = ctx.measureText(title.subtitle).width;
        ctx.fillStyle = title.accentColor;
        ctx.beginPath();
        ctx.roundRect(cx - sw / 2 - 20 * s, cy + 20 * s, sw + 40 * s, subSize * 1.8, 8 * s);
        ctx.fill();
        ctx.fillStyle = '#09090B';
        ctx.shadowBlur = 0;
        drawTrackedText(ctx, title.subtitle, cx, cy + 20 * s + subSize * 1.25, tracking * 0.5);
      }
      break;
    }

    case 'social-handle': {
      const x = 86 * s;
      const y = h * 0.84;
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      const tw = ctx.measureText(displayText).width;
      const pillW = Math.max(320 * s, tw + 110 * s);
      const pillH = fontSize * 2.1;
      const py = y - fontSize * 1.15;

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(x, py, pillW, pillH, pillH / 2);
        ctx.fill();
      }
      // Circular avatar badge
      const rad = pillH * 0.36;
      ctx.fillStyle = title.accentColor;
      ctx.beginPath();
      ctx.arc(x + rad + 14 * s, py + pillH / 2, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${fontSize * 0.72}px ${title.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title.badgeText || '@', x + rad + 14 * s, py + pillH / 2);
      ctx.textBaseline = 'alphabetic';

      const tx = x + rad * 2 + 28 * s;
      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      drawTrackedText(ctx, displayText, tx, y - 4 * s, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `600 ${subSize * 0.88}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, tx, y + subSize * 1.25, tracking * 0.5);
      }
      break;
    }

    case 'youtube-subscribe': {
      const cx = w / 2;
      const cy = h * 0.83;
      const cardW = 540 * s;
      const cardH = 104 * s;
      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 22 * s);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1.5 * s;
        ctx.stroke();
      }
      // Play icon circle
      ctx.fillStyle = title.accentColor;
      ctx.beginPath();
      ctx.arc(cx - cardW / 2 + 54 * s, cy, 32 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${26 * s}px ${title.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title.badgeText || '▶', cx - cardW / 2 + 56 * s, cy);

      // Channel subtitle
      ctx.textAlign = 'left';
      ctx.font = `600 ${subSize * 1.05}px ${title.fontFamily}`;
      ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.fillText(title.subtitle || 'Channel', cx - cardW / 2 + 102 * s, cy);

      // Red CTA button
      const btnW = 190 * s;
      const btnH = 54 * s;
      const btnX = cx + cardW / 2 - btnW - 22 * s;
      ctx.fillStyle = title.accentColor;
      ctx.beginPath();
      ctx.roundRect(btnX, cy - btnH / 2, btnW, btnH, 27 * s);
      ctx.fill();
      ctx.fillStyle = title.color;
      ctx.font = `800 ${Math.max(14, fontSize * 0.65)}px ${title.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText(displayText, btnX + btnW / 2, cy);
      ctx.textBaseline = 'alphabetic';
      break;
    }

    case 'cinematic-sub': {
      const cx = w / 2;
      const cy = h * 0.87;
      ctx.textAlign = 'center';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      if (title.showBackground) {
        const tw = ctx.measureText(displayText).width;
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(cx - tw / 2 - 24 * s, cy - fontSize * 0.92, tw + 48 * s, fontSize * 1.35, 8 * s);
        ctx.fill();
      }
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.92)';
      ctx.shadowBlur = 12 * s;
      ctx.shadowOffsetY = 2 * s;
      drawTrackedText(ctx, displayText, cx, cy, tracking, stroke);
      break;
    }

    case 'end-credits': {
      const progress = duration > 0 ? localTime / duration : 0;
      const y = h * 1.06 - progress * h * 1.18;
      ctx.textAlign = 'center';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 10 * s;
      drawTrackedText(ctx, displayText, w / 2, y, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `400 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, w / 2, y + subSize * 2.1, tracking * 0.6);
      }
      break;
    }

    case 'callout-box': {
      const bx = w * 0.56;
      const by = h * 0.26;
      const boxW = 480 * s;
      const boxH = 112 * s;
      // Leader line & target dot
      ctx.strokeStyle = title.accentColor;
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(bx - 120 * s, by + 130 * s);
      ctx.lineTo(bx - 36 * s, by + boxH / 2);
      ctx.lineTo(bx, by + boxH / 2);
      ctx.stroke();
      ctx.fillStyle = title.accentColor;
      ctx.beginPath();
      ctx.arc(bx - 120 * s, by + 130 * s, 8 * s, 0, Math.PI * 2);
      ctx.fill();

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 10 * s);
        ctx.fill();
        ctx.strokeStyle = title.accentColor;
        ctx.lineWidth = 2 * s;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      drawTrackedText(ctx, displayText, bx + 22 * s, by + fontSize * 1.25, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
        drawTrackedText(ctx, title.subtitle, bx + 22 * s, by + fontSize * 1.25 + subSize * 1.55, tracking * 0.4);
      }
      break;
    }

    case 'chapter-marker': {
      const x = w * 0.1;
      const y = h * 0.54;
      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(x - 32 * s, y - fontSize * 1.75, w * 0.62, fontSize * 2.85, 14 * s);
        ctx.fill();
      }
      if (title.badgeText) {
        ctx.fillStyle = title.accentColor;
        ctx.beginPath();
        ctx.roundRect(x, y - fontSize * 1.38, 178 * s, 36 * s, 6 * s);
        ctx.fill();
        ctx.fillStyle = '#09090B';
        ctx.font = `800 ${18 * s}px ${title.fontFamily}`;
        ctx.textAlign = 'left';
        ctx.fillText(title.badgeText, x + 14 * s, y - fontSize * 1.38 + 24 * s);
      }
      ctx.textAlign = 'left';
      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 16 * s;
      drawTrackedText(ctx, displayText, x, y, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `600 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
        drawTrackedText(ctx, title.subtitle, x, y + subSize * 1.65, tracking * 0.7);
      }
      break;
    }

    case 'quote-card': {
      const cx = w / 2;
      const cy = h / 2;
      const cardW = w * 0.74;
      const cardH = Math.max(260 * s, fontSize * 3.6);
      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        ctx.beginPath();
        ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 18 * s);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(title.accentColor, 0.45);
        ctx.lineWidth = 2 * s;
        ctx.stroke();
      }
      // Oversized decorative quotation mark
      ctx.fillStyle = hexToRgba(title.accentColor, 0.35);
      ctx.font = `700 ${fontSize * 2.4}px ${title.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText('“', cx, cy - fontSize * 0.45);

      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      drawTrackedText(ctx, displayText, cx, cy + fontSize * 0.25, tracking, stroke);
      if (title.subtitle) {
        ctx.font = `600 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, cx, cy + fontSize * 0.25 + subSize * 2.1, tracking * 1.2);
      }
      break;
    }

    case 'center-title':
    default: {
      const xPos = title.align === 'left' ? w * 0.1 : title.align === 'right' ? w * 0.9 : w * 0.5;
      const yPos = h * 0.5;
      ctx.textAlign = title.align;

      if (title.showBackground) {
        ctx.fillStyle = bgFill;
        const boxW = Math.min(w * 0.78, Math.max(460 * s, displayText.length * fontSize * 0.68));
        const boxH = fontSize * 2.15;
        const bx = title.align === 'center' ? w / 2 - boxW / 2 : title.align === 'left' ? xPos - 24 * s : xPos - boxW + 24 * s;
        ctx.beginPath();
        ctx.roundRect(bx, yPos - boxH * 0.58, boxW, boxH, 12 * s);
        ctx.fill();
      }

      ctx.font = `${fontWeight} ${fontSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.color;
      ctx.shadowColor = 'rgba(0,0,0,0.72)';
      ctx.shadowBlur = 18 * s;
      drawTrackedText(ctx, displayText, xPos, yPos, tracking, stroke);

      if (title.subtitle) {
        ctx.font = `500 ${subSize}px ${title.fontFamily}`;
        ctx.fillStyle = title.accentColor;
        drawTrackedText(ctx, title.subtitle, xPos, yPos + subSize * 1.85, tracking * 0.7);
      }
      break;
    }
  }

  ctx.restore();
}

/**
 * Renders all 10 Wave 2 Procedural Generators (plus legacy preset IDs).
 */
export function drawGenerator(
  ctx: CanvasRenderingContext2D,
  gen: GeneratorSettings,
  localTime: number,
  w: number,
  h: number,
  fps = 30
): void {
  ctx.save();
  const presetId =
    gen.presetId === 'gradient-backdrop'
      ? 'linear-gradient'
      : gen.presetId === 'color-bars'
      ? 'smpte-bars'
      : gen.presetId === 'countdown'
      ? 'film-countdown'
      : gen.presetId;

  switch (presetId) {
    case 'solid-color': {
      ctx.fillStyle = gen.primaryColor || '#12151C';
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'linear-gradient': {
      const deg = gen.angle ?? 135;
      const rad = (deg * Math.PI) / 180;
      const cx = w / 2;
      const cy = h / 2;
      const len = Math.hypot(w, h) / 2;
      const g = ctx.createLinearGradient(
        cx - Math.cos(rad) * len,
        cy - Math.sin(rad) * len,
        cx + Math.cos(rad) * len,
        cy + Math.sin(rad) * len
      );
      g.addColorStop(0, gen.primaryColor || '#0F2027');
      if (gen.tertiaryColor) {
        g.addColorStop(0.5, gen.tertiaryColor);
      }
      g.addColorStop(1, gen.secondaryColor || '#2C5364');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'radial-gradient': {
      const scale = clamp(gen.scale ?? 1, 0.2, 3);
      const r = Math.max(w, h) * 0.65 * scale;
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r);
      g.addColorStop(0, gen.primaryColor || '#312E81');
      if (gen.tertiaryColor) {
        g.addColorStop(0.55, gen.tertiaryColor);
      }
      g.addColorStop(1, gen.secondaryColor || '#09090B');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'smpte-bars': {
      const bars = ['#C0C0C0', '#C0C000', '#00C0C0', '#00C000', '#C000C0', '#C00000', '#0000C0'];
      const bw = w / bars.length;
      bars.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(i * bw, 0, bw + 1, h * 0.68);
      });
      const sub = ['#0000C0', '#131313', '#C000C0', '#131313', '#00C0C0', '#131313', '#C0C0C0'];
      sub.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(i * bw, h * 0.68, bw + 1, h * 0.08);
      });
      // PLUGE bottom bar
      ctx.fillStyle = '#00214C';
      ctx.fillRect(0, h * 0.76, w * 0.18, h * 0.24);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(w * 0.18, h * 0.76, w * 0.18, h * 0.24);
      ctx.fillStyle = '#32006A';
      ctx.fillRect(w * 0.36, h * 0.76, w * 0.18, h * 0.24);
      ctx.fillStyle = '#090909';
      ctx.fillRect(w * 0.54, h * 0.76, w * 0.46, h * 0.24);
      // Super-black / Black / +4% PLUGE strips
      ctx.fillStyle = '#000000';
      ctx.fillRect(w * 0.68, h * 0.76, w * 0.04, h * 0.24);
      ctx.fillStyle = '#141414';
      ctx.fillRect(w * 0.72, h * 0.76, w * 0.04, h * 0.24);
      ctx.fillStyle = '#242424';
      ctx.fillRect(w * 0.76, h * 0.76, w * 0.04, h * 0.24);
      break;
    }

    case 'film-countdown': {
      ctx.fillStyle = gen.secondaryColor || '#18181B';
      ctx.fillRect(0, 0, w, h);
      const speed = gen.speed ?? 1;
      const t = localTime * speed;
      const count = Math.max(1, 5 - (Math.floor(t) % 5));
      const frac = t % 1;
      const cx = w / 2;
      const cy = h / 2;
      const r = h * 0.36;

      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(2, w * 0.002);
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = gen.primaryColor || '#F3F4F6';
      ctx.font = `700 ${Math.round(h * 0.34)}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(count), cx, cy);
      break;
    }

    case 'timecode-burn': {
      const s = w / 1920;
      const tc = formatTimecode(localTime, fps);
      const label = gen.label ? `${gen.label}  ${tc}` : tc;
      const fontSize = Math.max(18, Math.round(56 * s));
      ctx.font = `700 ${fontSize}px "SF Mono", "JetBrains Mono", monospace`;
      const tw = ctx.measureText(label).width;
      const boxW = tw + 56 * s;
      const boxH = fontSize * 1.7;
      const bx = (w - boxW) / 2;
      const by = (h - boxH) / 2;

      ctx.fillStyle = hexToRgba(gen.secondaryColor || '#0B0D12', 0.84);
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 10 * s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.stroke();

      ctx.fillStyle = gen.primaryColor || '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2);
      break;
    }

    case 'grid-overlay': {
      ctx.fillStyle = gen.secondaryColor || '#090D16';
      ctx.fillRect(0, 0, w, h);
      const cols = Math.max(4, Math.round(gen.density ?? 12));
      const cell = w / cols;
      ctx.strokeStyle = hexToRgba(gen.primaryColor || '#38BDF8', 0.35);
      ctx.lineWidth = Math.max(1, w * 0.001);
      ctx.beginPath();
      for (let x = 0; x <= w; x += cell) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0; y <= h; y += cell) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      // Center crosshair accent
      ctx.strokeStyle = hexToRgba(gen.primaryColor || '#38BDF8', 0.7);
      ctx.beginPath();
      ctx.moveTo(w / 2 - 20, h / 2);
      ctx.lineTo(w / 2 + 20, h / 2);
      ctx.moveTo(w / 2, h / 2 - 20);
      ctx.lineTo(w / 2, h / 2 + 20);
      ctx.stroke();
      break;
    }

    case 'noise-grain': {
      ctx.fillStyle = gen.secondaryColor || '#0F172A';
      ctx.fillRect(0, 0, w, h);
      const density = clamp(gen.density ?? 50, 5, 100);
      const rate = clamp(gen.speed ?? 24, 1, 60);
      const seed = Math.floor(localTime * rate);
      const count = Math.round(density * 14);
      const dotSize = Math.max(2, Math.round((w / 1920) * 4));
      for (let i = 0; i < count; i++) {
        const nx = (((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1) + 1) % 1;
        const ny = (((Math.sin(i * 39.346 + seed * 11.135) * 23421.631) % 1) + 1) % 1;
        const a = (((Math.sin(i * 93.1 + seed * 17.7) * 19341.2) % 1) + 1) % 1;
        ctx.fillStyle = i % 3 === 0 ? hexToRgba(gen.primaryColor || '#E2E8F0', a * 0.7) : `rgba(255,255,255,${(a * 0.45).toFixed(2)})`;
        ctx.fillRect(nx * w, ny * h, dotSize, dotSize);
      }
      break;
    }

    case 'lower-third-bar': {
      const s = w / 1920;
      const barH = 92 * s;
      const barW = 680 * s;
      const x = 80 * s;
      const y = h * 0.79;
      const reveal = applyTransitionEasing(clamp(localTime / 0.4, 0, 1), 'ease-out');

      ctx.fillStyle = hexToRgba(gen.secondaryColor || '#0F111A', 0.88);
      ctx.beginPath();
      ctx.roundRect(x, y, barW * reveal, barH, 10 * s);
      ctx.fill();

      ctx.fillStyle = gen.primaryColor || '#EC4899';
      ctx.beginPath();
      ctx.roundRect(x, y, 10 * s, barH, 4 * s);
      ctx.fill();

      if (gen.label && reveal > 0.3) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${Math.round(34 * s)}px -apple-system, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(gen.label, x + 32 * s, y + barH / 2);
      }
      break;
    }

    case 'checkerboard': {
      const cell = Math.max(8, Math.round((gen.scale ?? 48) * (w / 1920)));
      const c1 = gen.primaryColor || '#334155';
      const c2 = gen.secondaryColor || '#1E293B';
      for (let y = 0; y < h; y += cell) {
        const row = Math.floor(y / cell);
        for (let x = 0; x < w; x += cell) {
          const col = Math.floor(x / cell);
          ctx.fillStyle = (row + col) % 2 === 0 ? c1 : c2;
          ctx.fillRect(x, y, cell + 0.5, cell + 0.5);
        }
      }
      break;
    }

    default: {
      ctx.fillStyle = gen.primaryColor || '#111111';
      ctx.fillRect(0, 0, w, h);
    }
  }
  ctx.restore();
}

function drawRawClipSource(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  sourceTime: number,
  localTime: number,
  w: number,
  h: number,
  isPlaying: boolean,
  fps = 30,
  scalingMode: 'fit' | 'fill' | 'stretch' = 'fit'
): void {
  if (clip.kind === 'gap' || clip.kind === 'audio') return;

  if (clip.kind === 'title' && clip.title) {
    drawTitleOverlay(ctx, clip.title, localTime, clip.duration, w, h);
    return;
  }

  if (clip.kind === 'generator' && clip.generator) {
    drawGenerator(ctx, clip.generator, localTime, w, h, fps);
    return;
  }

  if (!asset) return;

  if (asset.proceduralId) {
    drawProceduralScene(ctx, asset.proceduralId, sourceTime, w, h);
    return;
  }

  if (asset.kind === 'image') {
    const animTrack = getAnimatedTrack(asset.id);
    if (animTrack) {
      const bmp = getAnimatedFrameAt(animTrack, sourceTime);
      if (bmp) {
        drawMediaWithScaling(ctx, bmp, bmp.width, bmp.height, w, h, scalingMode);
        return;
      }
    }
    const img = getImageElement(asset);
    if (img && img.complete && img.naturalWidth > 0) {
      drawMediaWithScaling(ctx, img, img.naturalWidth, img.naturalHeight, w, h, scalingMode);
    }
    return;
  }

  if (asset.kind === 'video') {
    const video = getVideoElement(asset);
    if (video) {
      const targetTime = clamp(sourceTime, 0, Math.max(0.01, asset.duration - 0.03));
      if (isPlaying && !clip.freezeFrame) {
        if (video.paused) {
          video.currentTime = targetTime;
          video.play().catch(() => {});
        } else if (Math.abs(video.currentTime - targetTime) > 0.25) {
          video.currentTime = targetTime;
        }
      } else {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - targetTime) > 0.04) {
          try {
            video.currentTime = targetTime;
          } catch {
            // ignore seek error before metadata
          }
        }
      }
      if (video.readyState >= 2 && video.videoWidth > 0) {
        drawMediaWithScaling(ctx, video, video.videoWidth, video.videoHeight, w, h, scalingMode);
      }
    }
  }
}

function hasActiveColorAdjustments(color: ClipColorGrade): boolean {
  if (!color.enabled) return false;
  if (
    Math.abs(color.exposure) > 0.01 ||
    Math.abs(color.contrast) > 0.01 ||
    Math.abs(color.saturation) > 0.01 ||
    Math.abs(color.temperature) > 0.01
  ) {
    return true;
  }
  const wheels = [color.global, color.shadows, color.midtones, color.highlights];
  for (const wh of wheels) {
    if (Math.abs(wh.x) > 0.005 || Math.abs(wh.y) > 0.005 || Math.abs(wh.luma) > 0.005) {
      return true;
    }
  }
  return hasActiveCurvesOrLut(color.curves, color.lut);
}

function buildGlGradeParams(
  clip: TimelineClip,
  timelineTime: number,
  bypassColor: boolean,
  gamutWarning: boolean
): { params: GlGradeParams; needsGpu: boolean } {
  const colorActive = !bypassColor && clip.kind !== 'title' && hasActiveColorAdjustments(clip.color);

  let curvesTables: GlGradeParams['curvesTables'] = null;
  if (colorActive && clip.color.curves) {
    const luma = buildCurveTable(clip.color.curves.luma);
    const r = buildCurveTable(clip.color.curves.r);
    const g = buildCurveTable(clip.color.curves.g);
    const b = buildCurveTable(clip.color.curves.b);
    if (luma || r || g || b) {
      curvesTables = { luma, r, g, b };
    }
  }

  const lut =
    colorActive && clip.color.lut && clip.color.lut.size >= 2 && clip.color.lut.intensity > 0
      ? clip.color.lut
      : null;

  // Chroma Key: from clip.chromaKey or enabled 'chroma-key' effect
  let chromaKey: GlChromaKeyParams | null = null;
  if (clip.chromaKey?.enabled) {
    chromaKey = {
      enabled: true,
      color: clip.chromaKey.color,
      tolerance: clip.chromaKey.tolerance,
      softness: clip.chromaKey.softness,
      spillSuppression: clip.chromaKey.spillSuppression,
    };
  }

  let lumaKey: GlLumaKeyParams | null = null;
  let fxBroadcastSafe = false;
  let fxShowZebra = false;
  let fxZebraThreshold = 235 / 255;

  const glEffects: GlEffectParam[] = [];
  for (const fx of clip.effects) {
    if (!fx.enabled) continue;
    if (fx.type === 'chroma-key' && !chromaKey) {
      chromaKey = {
        enabled: true,
        color: typeof fx.params?.color === 'string' ? fx.params.color : '#00B140',
        tolerance: typeof fx.params?.tolerance === 'number' ? fx.params.tolerance : 35,
        softness: typeof fx.params?.softness === 'number' ? fx.params.softness : 15,
        spillSuppression: typeof fx.params?.spillSuppression === 'number' ? fx.params.spillSuppression : 60,
      };
      continue;
    }
    if (fx.type === 'luma-key' && !lumaKey) {
      lumaKey = {
        enabled: true,
        threshold: typeof fx.params?.threshold === 'number' ? fx.params.threshold : 18,
        softness: typeof fx.params?.softness === 'number' ? fx.params.softness : 12,
        invert: Boolean(fx.params?.invert),
      };
      continue;
    }
    if (fx.type === 'broadcast-safe') {
      fxBroadcastSafe = true;
      if (fx.params?.showZebra === true || fx.intensity > 50) fxShowZebra = true;
      if (typeof fx.params?.zebraThreshold === 'number') {
        fxZebraThreshold = clamp(fx.params.zebraThreshold / 100, 0.5, 1);
      }
      continue;
    }
    if (
      fx.type === 'directional-blur' ||
      fx.type === 'radial-blur' ||
      fx.type === 'tilt-shift' ||
      fx.type === 'film-damage' ||
      fx.type === 'drop-shadow'
    ) {
      // Handled by supplemental Canvas2D pass
      continue;
    }

    const mappedParams = fx.params ? { ...fx.params } : undefined;
    if (fx.type === 'mirror-flip' && mappedParams && typeof mappedParams.mode === 'string') {
      const parsed = parseInt(mappedParams.mode, 10);
      if (Number.isFinite(parsed)) mappedParams.mode = parsed;
    }

    glEffects.push({
      type: fx.type,
      enabled: true,
      intensity: fx.intensity,
      params: mappedParams,
    });
  }

  let shapeMask: GlShapeMaskParams | null = null;
  if (clip.mask?.enabled) {
    shapeMask = {
      enabled: true,
      shape: clip.mask.shape,
      x: 0.5 + clip.mask.x * 0.5,
      y: 0.5 + clip.mask.y * 0.5,
      width: clip.mask.width,
      height: clip.mask.height,
      feather: clamp(clip.mask.feather / 100, 0, 1) * 0.35,
      rotation: clip.mask.rotation ?? 0,
      invert: clip.mask.invert,
    };
  }

  const broadcastSafe =
    gamutWarning || fxBroadcastSafe
      ? {
          enabled: true,
          showZebra: gamutWarning || fxShowZebra,
          zebraThreshold: fxZebraThreshold,
        }
      : null;

  const needsGpu = Boolean(
    colorActive ||
      curvesTables ||
      lut ||
      chromaKey ||
      lumaKey ||
      shapeMask ||
      glEffects.length > 0 ||
      broadcastSafe
  );

  return {
    needsGpu,
    params: {
      color: colorActive ? clip.color : null,
      curvesTables,
      lut,
      chromaKey,
      lumaKey,
      shapeMask,
      effects: glEffects,
      time: timelineTime,
      broadcastSafe,
    },
  };
}

function renderClipLayer(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  timelineTime: number,
  w: number,
  h: number,
  isPlaying: boolean,
  extraAlpha = 1,
  bypassColor = false,
  assetMap?: Map<string, MediaAsset>,
  fps = 30,
  gamutWarning = false,
  scalingMode: 'fit' | 'fill' | 'stretch' = 'fit'
): void {
  if (clip.disabled || clip.kind === 'audio' || clip.kind === 'gap') return;
  const localTime = clamp(timelineTime - clip.startTime, 0, clip.duration);

  // Freeze Frame & Speed Ramping time mapping
  const freezeFrameTime = (clip as TimelineClip & { freezeFrameTime?: number }).freezeFrameTime;
  let sourceTime: number;
  if (typeof freezeFrameTime === 'number' && Number.isFinite(freezeFrameTime)) {
    sourceTime = freezeFrameTime;
  } else if (clip.freezeFrame) {
    sourceTime = clip.sourceIn;
  } else {
    const effectiveLocal = clip.reversed ? Math.max(0, clip.duration - localTime) : localTime;
    const mappedElapsed = mapClipTimeWithSpeedRamp(
      effectiveLocal,
      clip.duration,
      clip.speedRamp,
      clip.speed || 1
    );
    sourceTime = clip.sourceIn + mappedElapsed;
  }

  // Compound clip: composite its nested constituent clips recursively
  if (clip.kind === 'compound' && clip.nestedClips && clip.nestedClips.length > 0 && assetMap) {
    ctx.save();
    ctx.globalAlpha = clamp((clip.transform.opacity / 100) * extraAlpha, 0, 1);
    const nestedSorted = [...clip.nestedClips].sort((a, b) => a.lane - b.lane);
    for (const nc of nestedSorted) {
      if (localTime >= nc.startTime && localTime < nc.startTime + nc.duration) {
        renderClipLayer(
          ctx,
          nc,
          assetMap.get(nc.assetId),
          localTime,
          w,
          h,
          isPlaying,
          1,
          bypassColor,
          assetMap,
          fps,
          gamutWarning,
          scalingMode
        );
      }
    }
    ctx.restore();
    return;
  }

  const tx = evaluateKeyframes(clip.transform.keyframes.x, localTime, clip.transform.x);
  const ty = evaluateKeyframes(clip.transform.keyframes.y, localTime, clip.transform.y);
  const scale = evaluateKeyframes(clip.transform.keyframes.scale, localTime, clip.transform.scaleX);
  let scaleX = scale / 100;
  let scaleY = (clip.transform.scaleLinked ? scale : clip.transform.scaleY) / 100;
  const rot = evaluateKeyframes(clip.transform.keyframes.rotation, localTime, clip.transform.rotation);
  const opacity = evaluateKeyframes(clip.transform.keyframes.opacity, localTime, clip.transform.opacity);

  const scaleFactorX = w / 1920;
  const scaleFactorY = h / 1080;

  // Ken Burns animated pan & zoom
  let kbOffsetX = 0;
  let kbOffsetY = 0;
  if (clip.kenBurns?.enabled) {
    const rawT = clip.duration > 0 ? clamp(localTime / clip.duration, 0, 1) : 0;
    const kbT = applyTransitionEasing(rawT, clip.kenBurns.easing || 'ease-in-out');
    const curX = clip.kenBurns.startRect.x + (clip.kenBurns.endRect.x - clip.kenBurns.startRect.x) * kbT;
    const curY = clip.kenBurns.startRect.y + (clip.kenBurns.endRect.y - clip.kenBurns.startRect.y) * kbT;
    const curScale =
      clip.kenBurns.startRect.scale + (clip.kenBurns.endRect.scale - clip.kenBurns.startRect.scale) * kbT;
    const isNorm = Math.abs(curX) <= 2 && Math.abs(curY) <= 2;
    kbOffsetX = isNorm ? curX * w : curX * scaleFactorX;
    kbOffsetY = isNorm ? curY * h : curY * scaleFactorY;
    scaleX *= curScale;
    scaleY *= curScale;
  }

  ctx.save();
  ctx.globalAlpha = clamp((opacity / 100) * extraAlpha, 0, 1);
  ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';

  // Apply crop clipping rectangle
  const cropL = (clip.crop.left / 100) * w;
  const cropR = (clip.crop.right / 100) * w;
  const cropT = (clip.crop.top / 100) * h;
  const cropB = (clip.crop.bottom / 100) * h;
  if (cropL > 0 || cropR > 0 || cropT > 0 || cropB > 0) {
    ctx.beginPath();
    ctx.rect(cropL, cropT, Math.max(0, w - cropL - cropR), Math.max(0, h - cropT - cropB));
    ctx.clip();
  }

  // Apply Transform around anchor pivot (anchorX / anchorY)
  const rawAx = clip.transform.anchorX ?? 0;
  const rawAy = clip.transform.anchorY ?? 0;
  const ax = Math.abs(rawAx) <= 1 && Math.abs(rawAy) <= 1 && (rawAx !== 0 || rawAy !== 0)
    ? rawAx * w * 0.5
    : rawAx * scaleFactorX;
  const ay = Math.abs(rawAx) <= 1 && Math.abs(rawAy) <= 1 && (rawAx !== 0 || rawAy !== 0)
    ? rawAy * h * 0.5
    : rawAy * scaleFactorY;

  ctx.translate(w / 2 + tx * scaleFactorX + kbOffsetX + ax, h / 2 + ty * scaleFactorY + kbOffsetY + ay);
  if (Math.abs(rot) > 0.01) ctx.rotate((rot * Math.PI) / 180);
  if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    ctx.scale(scaleX, scaleY);
  }
  ctx.translate(-(w / 2 + ax), -(h / 2 + ay));

  // Optional Drop Shadow effect
  const dropShadowFx = clip.effects.find((fx) => fx.enabled && fx.type === 'drop-shadow' && fx.intensity > 0);
  if (dropShadowFx) {
    const dsAmt = dropShadowFx.intensity / 100;
    ctx.shadowColor = hexToRgba(
      typeof dropShadowFx.params?.color === 'string' ? dropShadowFx.params.color : '#000000',
      0.75 * dsAmt
    );
    ctx.shadowOffsetX = (typeof dropShadowFx.params?.offsetX === 'number' ? dropShadowFx.params.offsetX : 12) * scaleFactorX;
    ctx.shadowOffsetY = (typeof dropShadowFx.params?.offsetY === 'number' ? dropShadowFx.params.offsetY : 14) * scaleFactorY;
    ctx.shadowBlur = (typeof dropShadowFx.params?.blur === 'number' ? dropShadowFx.params.blur : 18) * scaleFactorX;
  }

  const { params: glParams, needsGpu } = buildGlGradeParams(clip, timelineTime, bypassColor, gamutWarning);
  const hasSupplemental = clip.effects.some(
    (fx) =>
      fx.enabled &&
      fx.intensity > 0 &&
      (fx.type === 'directional-blur' ||
        fx.type === 'radial-blur' ||
        fx.type === 'tilt-shift' ||
        fx.type === 'film-damage')
  );

  let renderedViaGpu = false;

  if (needsGpu) {
    const rawBuf = getClipSourceScratch(w, h);
    if (rawBuf) {
      rawBuf.ctx.clearRect(0, 0, w, h);
      drawRawClipSource(rawBuf.ctx, clip, asset, sourceTime, localTime, w, h, isPlaying, fps, scalingMode);
      const glCanvas = webglCompositor.renderGradedClip(rawBuf.canvas, w, h, glParams);
      if (glCanvas) {
        ctx.drawImage(glCanvas, 0, 0, w, h);
        if (hasSupplemental) {
          drawSupplementalEffects(ctx, clip.effects, w, h, timelineTime, glCanvas);
        }
        renderedViaGpu = true;
      }
    }
  }

  if (!renderedViaGpu) {
    // Graceful Canvas2D fallback (or fast zero-copy direct draw when ungraded)
    ctx.save();
    if (clip.mask?.enabled) {
      applyCanvas2dShapeMask(ctx, clip.mask, w, h);
    }

    const effectiveColor = bypassColor ? { ...clip.color, enabled: false } : clip.color;
    const needsPixelGrade =
      !bypassColor &&
      clip.color.enabled &&
      clip.kind !== 'title' &&
      hasActiveCurvesOrLut(clip.color.curves, clip.color.lut);

    const cssFilter = buildCssFilter(effectiveColor, clip.effects);

    if (needsPixelGrade || hasSupplemental) {
      const scratch = getLutScratch(w, h);
      if (scratch) {
        scratch.ctx.clearRect(0, 0, w, h);
        scratch.ctx.filter = cssFilter;
        drawRawClipSource(scratch.ctx, clip, asset, sourceTime, localTime, w, h, isPlaying, fps, scalingMode);
        scratch.ctx.filter = 'none';
        if (needsPixelGrade) {
          try {
            const imgData = scratch.ctx.getImageData(0, 0, w, h);
            applyCurvesAndLutToImageData(imgData, clip.color.curves, clip.color.lut);
            scratch.ctx.putImageData(imgData, 0, 0);
          } catch {
            // ignore tainted canvas
          }
        }
        ctx.drawImage(scratch.canvas, 0, 0);
        if (hasSupplemental) {
          drawSupplementalEffects(ctx, clip.effects, w, h, timelineTime, scratch.canvas);
        }
      }
    } else {
      if (cssFilter !== 'none') {
        ctx.filter = cssFilter;
      }
      drawRawClipSource(ctx, clip, asset, sourceTime, localTime, w, h, isPlaying, fps, scalingMode);
      ctx.filter = 'none';
    }

    if (clip.kind !== 'title') {
      if (!bypassColor) {
        drawColorTintOverlay(ctx, clip.color, w, h);
      }
      drawPostEffectsCanvas2D(ctx, clip.effects, w, h, timelineTime);
    }
    ctx.restore();
  }

  ctx.restore();
}

function directionToVector(direction?: 'left' | 'right' | 'up' | 'down'): [number, number] {
  switch (direction) {
    case 'right':
      return [-1, 0];
    case 'up':
      return [0, -1];
    case 'down':
      return [0, 1];
    case 'left':
    default:
      return [1, 0];
  }
}

function renderTransitionFallbackCanvas2D(
  ctx: CanvasRenderingContext2D,
  canvasA: HTMLCanvasElement,
  canvasB: HTMLCanvasElement,
  tr: TimelineTransition,
  progress: number,
  w: number,
  h: number
): void {
  const p = clamp(progress, 0, 1);
  switch (tr.type) {
    case 'dip-to-black': {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      if (p < 0.5) {
        ctx.globalAlpha = 1 - p * 2;
        ctx.drawImage(canvasA, 0, 0, w, h);
      } else {
        ctx.globalAlpha = (p - 0.5) * 2;
        ctx.drawImage(canvasB, 0, 0, w, h);
      }
      ctx.restore();
      break;
    }
    case 'dip-to-white':
    case 'flash-cut': {
      ctx.save();
      if (p < 0.5) {
        ctx.drawImage(canvasA, 0, 0, w, h);
        ctx.fillStyle = `rgba(255,255,255,${(p * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.drawImage(canvasB, 0, 0, w, h);
        ctx.fillStyle = `rgba(255,255,255,${((1 - p) * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
      break;
    }
    case 'push':
    case 'whip-pan': {
      const [dx, dy] = directionToVector(tr.direction);
      ctx.save();
      ctx.drawImage(canvasA, -dx * p * w, -dy * p * h, w, h);
      ctx.drawImage(canvasB, dx * (1 - p) * w, dy * (1 - p) * h, w, h);
      ctx.restore();
      break;
    }
    case 'slide-left': {
      ctx.save();
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.drawImage(canvasB, (1 - p) * w, 0, w, h);
      ctx.restore();
      break;
    }
    case 'wipe-right': {
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * p, h);
      ctx.clip();
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.restore();
      break;
    }
    case 'iris-circle': {
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.hypot(w, h) * 0.52 * p, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.restore();
      break;
    }
    case 'clock-wipe': {
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.restore();
      break;
    }
    case 'zoom':
    case 'zoom-out': {
      const dir = tr.type === 'zoom' ? 1 : -1;
      ctx.save();
      const s1 = 1 + dir * p * 0.25;
      ctx.translate(w / 2, h / 2);
      ctx.scale(s1, s1);
      ctx.translate(-w / 2, -h / 2);
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.restore();

      ctx.save();
      const s2 = 1 - dir * (1 - p) * 0.2;
      ctx.translate(w / 2, h / 2);
      ctx.scale(s2, s2);
      ctx.translate(-w / 2, -h / 2);
      ctx.globalAlpha = p;
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.restore();
      break;
    }
    case 'whisper':
    case 'blur-dissolve':
    case 'bloom-dissolve': {
      const bell = Math.sin(p * Math.PI);
      ctx.save();
      ctx.filter = `blur(${(bell * 8).toFixed(1)}px)`;
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.globalAlpha = p;
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.filter = 'none';
      if (tr.type === 'whisper' || tr.type === 'bloom-dissolve') {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = bell * 0.22;
        ctx.fillStyle = '#FFF5E6';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
      break;
    }
    default: {
      ctx.save();
      ctx.drawImage(canvasA, 0, 0, w, h);
      ctx.globalAlpha = p;
      ctx.drawImage(canvasB, 0, 0, w, h);
      ctx.restore();
      break;
    }
  }
}

function drawActiveCaptions(
  ctx: CanvasRenderingContext2D,
  project: FcpProject,
  time: number,
  w: number,
  h: number
): void {
  const captions = project.captions;
  if (!captions || captions.length === 0) return;
  const active = captions.filter((c) => time >= c.startTime && time <= c.endTime);
  if (active.length === 0) return;

  const style = project.captionStyle || {
    fontSize: 42,
    color: '#ffffff',
    bgOpacity: 72,
    yPosition: 86,
  };

  const scale = w / 1920;
  const fontSize = Math.max(12, Math.round(style.fontSize * scale));
  const lineH = fontSize * 1.32;
  const padX = Math.max(10, 18 * scale);
  const padY = Math.max(4, 8 * scale);

  ctx.save();
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines: string[] = [];
  for (const cue of active) {
    lines.push(...cue.text.split('\n').filter(Boolean));
  }
  const blockH = lines.length * lineH + padY * 2;
  const centerY = (clamp(style.yPosition, 10, 95) / 100) * h;
  const startY = centerY - blockH / 2 + padY + lineH / 2;

  let maxW = 0;
  for (const line of lines) {
    const m = ctx.measureText(line).width;
    if (m > maxW) maxW = m;
  }

  if (style.bgOpacity > 0) {
    const boxW = Math.min(w * 0.9, maxW + padX * 2);
    const boxX = (w - boxW) / 2;
    const boxY = centerY - blockH / 2;
    ctx.fillStyle = `rgba(10, 11, 14, ${clamp(style.bgOpacity / 100, 0, 1)})`;
    const r = Math.max(4, 8 * scale);
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, blockH, r);
    ctx.fill();
  }

  ctx.fillStyle = style.color || '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = Math.max(2, 6 * scale);
  lines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, startY + idx * lineH, w * 0.88);
  });

  ctx.restore();
}

/**
 * Reusable export overlay helper for burning in SMPTE timecode and text watermarks.
 */
export function drawExportOverlays(
  ctx: CanvasRenderingContext2D,
  time: number,
  fps: number,
  w: number,
  h: number,
  overlays: ExportOverlayOptions
): void {
  const s = w / 1920;

  if (overlays.burnTimecode) {
    const tc = formatTimecode(time, fps);
    const fontSize = Math.max(14, Math.round(30 * s));
    const padX = Math.max(10, 18 * s);
    const padY = Math.max(6, 10 * s);
    const margin = Math.max(16, 36 * s);

    ctx.save();
    ctx.font = `700 ${fontSize}px "SF Mono", "JetBrains Mono", monospace`;
    const tw = ctx.measureText(tc).width;
    const bw = tw + padX * 2;
    const bh = fontSize + padY * 2;

    const pos = overlays.timecodePos || 'bottom-right';
    const bx = pos.includes('left') ? margin : pos.includes('center') ? (w - bw) / 2 : w - bw - margin;
    const by = pos.includes('top') ? margin : h - bh - margin;

    ctx.fillStyle = 'rgba(8, 10, 14, 0.78)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 6 * s);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tc, bx + bw / 2, by + bh / 2);
    ctx.restore();
  }

  if (overlays.watermarkText && overlays.watermarkText.trim().length > 0) {
    const rawOp = overlays.watermarkOpacity ?? 0.35;
    const alpha = rawOp > 1 ? clamp(rawOp / 100, 0, 1) : clamp(rawOp, 0, 1);
    const fontSize = Math.max(14, Math.round(34 * s));
    const margin = Math.max(18, 40 * s);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 8 * s;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(overlays.watermarkText.trim(), w - margin, margin);
    ctx.restore();
  }
}

function renderTimelinePass(
  ctx: CanvasRenderingContext2D,
  project: FcpProject,
  assetMap: Map<string, MediaAsset>,
  time: number,
  w: number,
  h: number,
  isPlaying: boolean,
  bypassColor: boolean,
  gamutWarning: boolean,
  scalingMode: 'fit' | 'fill' | 'stretch'
): void {
  // Pure black matte background
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  const isLaneHidden = (lane: number): boolean => Boolean(project.lanes?.[lane]?.hidden);

  // 1. Primary Storyline (lane === 0) + Dual Offscreen Buffer Transitions
  if (!isLaneHidden(0)) {
    const primaryClips = project.clips
      .filter((c) => c.lane === 0)
      .sort((a, b) => a.startTime - b.startTime);

    let activeTransition: {
      tr: TimelineTransition;
      outClip: TimelineClip;
      inClip: TimelineClip;
      progress: number;
    } | null = null;

    for (let i = 0; i < primaryClips.length - 1; i++) {
      const outClip = primaryClips[i];
      const inClip = primaryClips[i + 1];
      const tr = project.transitions.find((t) => t.afterClipId === outClip.id);
      if (!tr) continue;
      const cutPoint = outClip.startTime + outClip.duration;
      const half = tr.duration / 2;
      if (time >= cutPoint - half && time <= cutPoint + half) {
        const progress = clamp((time - (cutPoint - half)) / Math.max(0.01, tr.duration), 0, 1);
        activeTransition = { tr, outClip, inClip, progress };
        break;
      }
    }

    if (activeTransition) {
      const { tr, outClip, inClip, progress } = activeTransition;
      const outAsset = assetMap.get(outClip.assetId);
      const inAsset = assetMap.get(inClip.assetId);
      const easedProgress = applyTransitionEasing(progress, tr.easing);

      const bufs = getTransitionBuffers(w, h);
      if (bufs) {
        bufs.a.ctx.fillStyle = '#000000';
        bufs.a.ctx.fillRect(0, 0, w, h);
        renderClipLayer(
          bufs.a.ctx,
          outClip,
          outAsset,
          time,
          w,
          h,
          isPlaying,
          1,
          bypassColor,
          assetMap,
          project.fps,
          gamutWarning,
          scalingMode
        );

        bufs.b.ctx.fillStyle = '#000000';
        bufs.b.ctx.fillRect(0, 0, w, h);
        renderClipLayer(
          bufs.b.ctx,
          inClip,
          inAsset,
          time,
          w,
          h,
          isPlaying,
          1,
          bypassColor,
          assetMap,
          project.fps,
          gamutWarning,
          scalingMode
        );

        const trOpts: GlTransitionOptions = {
          dir: directionToVector(tr.direction),
          blur: typeof tr.params?.blur === 'number' ? tr.params.blur : undefined,
          intensity: typeof tr.params?.intensity === 'number' ? tr.params.intensity : undefined,
          color: typeof tr.params?.color === 'string' ? tr.params.color : undefined,
        };

        const glTr = webglCompositor.renderTransition(
          bufs.a.canvas,
          bufs.b.canvas,
          w,
          h,
          tr.type,
          easedProgress,
          trOpts
        );
        if (glTr) {
          ctx.drawImage(glTr, 0, 0, w, h);
        } else {
          renderTransitionFallbackCanvas2D(ctx, bufs.a.canvas, bufs.b.canvas, tr, easedProgress, w, h);
        }
      } else {
        renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1, bypassColor, assetMap, project.fps, gamutWarning, scalingMode);
        renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, easedProgress, bypassColor, assetMap, project.fps, gamutWarning, scalingMode);
      }
    } else {
      const activePrimary = primaryClips.find(
        (c) => time >= c.startTime && time < c.startTime + c.duration
      );
      if (activePrimary) {
        renderClipLayer(
          ctx,
          activePrimary,
          assetMap.get(activePrimary.assetId),
          time,
          w,
          h,
          isPlaying,
          1,
          bypassColor,
          assetMap,
          project.fps,
          gamutWarning,
          scalingMode
        );
      }
    }
  }

  // 2. Connected Video / B-Roll / Title / Generator Clips (lane > 0, sorted ascending, skipping hidden lanes)
  const connectedVisuals = project.clips
    .filter(
      (c) =>
        c.lane > 0 &&
        !isLaneHidden(c.lane) &&
        c.kind !== 'audio' &&
        !c.disabled &&
        time >= c.startTime &&
        time < c.startTime + c.duration
    )
    .sort((a, b) => a.lane - b.lane);

  for (const clip of connectedVisuals) {
    renderClipLayer(
      ctx,
      clip,
      assetMap.get(clip.assetId),
      time,
      w,
      h,
      isPlaying,
      1,
      bypassColor,
      assetMap,
      project.fps,
      gamutWarning,
      scalingMode
    );
  }
}

/**
 * Renders an entire project timeline frame at `time` (seconds) onto `ctx`.
 * Handles Primary Storyline, Dual-Buffer GPU Transitions, Connected Clips,
 * Lane Visibility, Captions, Export Overlays, Gamut Warning, and Before/After Split Compare.
 */
export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  project: FcpProject,
  assets: MediaAsset[],
  time: number,
  w: number,
  h: number,
  isPlaying: boolean,
  options?: RenderFrameOptions
): void {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const gamutWarning = Boolean(options?.gamutWarning);
  const scalingMode = options?.exportOverlays?.scalingMode || 'fit';

  ctx.save();

  if (options?.splitCompareX !== undefined) {
    const splitPx = clamp(options.splitCompareX, 0.02, 0.98) * w;
    // Left side: Before (ungraded)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitPx, h);
    ctx.clip();
    renderTimelinePass(ctx, project, assetMap, time, w, h, isPlaying, true, false, scalingMode);
    ctx.restore();

    // Right side: After (graded)
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitPx, 0, w - splitPx, h);
    ctx.clip();
    renderTimelinePass(ctx, project, assetMap, time, w, h, isPlaying, false, gamutWarning, scalingMode);
    ctx.restore();
  } else {
    renderTimelinePass(
      ctx,
      project,
      assetMap,
      time,
      w,
      h,
      isPlaying,
      Boolean(options?.bypassColor),
      gamutWarning,
      scalingMode
    );
  }

  // Burn-in active Captions on top (enabled by default unless renderCaptions === false)
  if (options?.renderCaptions !== false) {
    drawActiveCaptions(ctx, project, time, w, h);
  }

  // Optional Export Overlays (Timecode burn-in, Watermark)
  if (options?.exportOverlays) {
    drawExportOverlays(ctx, time, project.fps || 30, w, h, options.exportOverlays);
  }

  ctx.restore();
}

export const renderFrame = renderTimelineFrame;

/**
 * Renders a single Browser MediaAsset frame when the user skims a clip in the Browser
 */
export function renderBrowserAssetFrame(
  ctx: CanvasRenderingContext2D,
  asset: MediaAsset,
  time: number,
  w: number,
  h: number
): void {
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  if (asset.proceduralId) {
    drawProceduralScene(ctx, asset.proceduralId, time, w, h);
  } else if (asset.kind === 'title' && asset.titleDefaults) {
    drawTitleOverlay(ctx, asset.titleDefaults, time, asset.duration || 4, w, h);
  } else if (asset.kind === 'generator' && asset.generatorDefaults) {
    drawGenerator(ctx, asset.generatorDefaults, time, w, h, asset.fps || 30);
  } else if (asset.kind === 'image') {
    const img = getImageElement(asset);
    if (img && img.complete && img.naturalWidth > 0) {
      drawMediaWithScaling(ctx, img, img.naturalWidth, img.naturalHeight, w, h, 'fit');
    }
  } else if (asset.kind === 'video') {
    const video = getVideoElement(asset);
    if (video) {
      const targetTime = clamp(time, 0, Math.max(0.01, asset.duration - 0.03));
      if (Math.abs(video.currentTime - targetTime) > 0.04) {
        try {
          video.currentTime = targetTime;
        } catch {
          // ignore
        }
      }
      if (video.readyState >= 2 && video.videoWidth > 0) {
        drawMediaWithScaling(ctx, video, video.videoWidth, video.videoHeight, w, h, 'fit');
      }
    }
  } else if (asset.kind === 'audio') {
    // Draw clean FCP audio waveform preview in Viewer
    ctx.fillStyle = '#121D18';
    ctx.fillRect(0, 0, w, h);
    const wave = asset.waveform;
    const barW = w / Math.max(1, wave.length);
    const playX = clamp(time / Math.max(0.01, asset.duration), 0, 1) * w;
    wave.forEach((v, i) => {
      const bh = v * h * 0.65;
      ctx.fillStyle = i * barW <= playX ? '#30D158' : '#1E5E3E';
      ctx.fillRect(i * barW + 1, (h - bh) / 2, Math.max(2, barW - 2), bh);
    });
  }

  ctx.restore();
}

export function pauseAllVideoElements(): void {
  videoCache.forEach((v) => {
    if (!v.paused) v.pause();
  });
}
