import type {
  ClipColorGrade,
  ClipEffect,
  FcpProject,
  GeneratorSettings,
  Keyframe,
  MediaAsset,
  TimelineClip,
  TimelineTransition,
  TitleSettings,
} from '../types/editor';
import { drawProceduralScene } from '../utils/demoMedia';
import { clamp } from '../utils/timecode';
import { getAnimatedFrameAt, getAnimatedTrack } from './animatedImageCache';
import { applyCurvesAndLutToImageData, hasActiveCurvesOrLut } from './lutParser';

// Offscreen scratch canvas for fast Curves / 3D .cube LUT pixel grading
let lutScratchCanvas: HTMLCanvasElement | null = null;
function getLutScratch(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  if (!lutScratchCanvas) {
    lutScratchCanvas = document.createElement('canvas');
  }
  if (lutScratchCanvas.width !== w || lutScratchCanvas.height !== h) {
    lutScratchCanvas.width = w;
    lutScratchCanvas.height = h;
  }
  const ctx = lutScratchCanvas.getContext('2d', { willReadFrequently: true });
  return ctx ? { canvas: lutScratchCanvas, ctx } : null;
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

  // Color temperature tint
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

  // Color wheel hue tint (combines global + midtones + highlights + shadows)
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

function drawPostEffects(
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
        const gx = ((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1 + 1) % 1;
        const gy = ((Math.sin(i * 39.346 + seed * 11.135) * 23421.631) % 1 + 1) % 1;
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
    }
  }
}

export function drawTitleOverlay(
  ctx: CanvasRenderingContext2D,
  title: TitleSettings,
  localTime: number,
  duration: number,
  w: number,
  h: number
): void {
  const scaleFactor = w / 1920;
  const fadeIn = clamp(localTime / 0.35, 0, 1);
  const fadeOut = clamp((duration - localTime) / 0.35, 0, 1);
  const alpha = Math.min(fadeIn, fadeOut);

  ctx.save();
  ctx.globalAlpha *= alpha;

  const fontSize = Math.max(12, title.fontSize * scaleFactor);
  const subSize = Math.max(10, fontSize * 0.38);

  if (title.presetId === 'lower-third') {
    const padX = 96 * scaleFactor;
    const baseY = h * 0.82;
    const slideX = (1 - fadeIn) * -36 * scaleFactor;
    ctx.translate(slideX, 0);

    if (title.showBackground) {
      ctx.fillStyle = 'rgba(14, 14, 18, 0.78)';
      ctx.fillRect(padX - 18 * scaleFactor, baseY - fontSize * 1.08, 660 * scaleFactor, fontSize * 2.15);
    }
    // Accent vertical bar
    ctx.fillStyle = title.accentColor;
    ctx.fillRect(padX - 18 * scaleFactor, baseY - fontSize * 1.08, 7 * scaleFactor, fontSize * 2.15);

    ctx.textAlign = 'left';
    ctx.font = `700 ${fontSize}px ${title.fontFamily}`;
    ctx.fillStyle = title.color;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 12 * scaleFactor;
    ctx.fillText(title.text, padX + 4 * scaleFactor, baseY);

    if (title.subtitle) {
      ctx.font = `500 ${subSize}px ${title.fontFamily}`;
      ctx.fillStyle = 'rgba(235, 235, 245, 0.85)';
      ctx.fillText(title.subtitle, padX + 4 * scaleFactor, baseY + subSize * 1.45);
    }
  } else if (title.presetId === 'scrolling-credits') {
    const progress = duration > 0 ? localTime / duration : 0;
    const y = h * 1.05 - progress * h * 1.15;
    ctx.textAlign = 'center';
    ctx.font = `600 ${fontSize}px ${title.fontFamily}`;
    ctx.fillStyle = title.color;
    ctx.fillText(title.text, w / 2, y);
    if (title.subtitle) {
      ctx.font = `400 ${subSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.accentColor;
      ctx.fillText(title.subtitle, w / 2, y + subSize * 2.2);
    }
  } else {
    const xPos = title.align === 'left' ? w * 0.1 : title.align === 'right' ? w * 0.9 : w * 0.5;
    const yPos = h * 0.5;
    ctx.textAlign = title.align;

    if (title.showBackground) {
      ctx.fillStyle = 'rgba(12, 12, 16, 0.72)';
      const boxW = Math.min(w * 0.76, Math.max(460, title.text.length * fontSize * 0.7));
      const boxH = fontSize * 2.1;
      const bx = title.align === 'center' ? w / 2 - boxW / 2 : title.align === 'left' ? xPos - 24 : xPos - boxW + 24;
      ctx.fillRect(bx, yPos - boxH * 0.58, boxW, boxH);
    }

    ctx.font = `700 ${fontSize}px ${title.fontFamily}`;
    ctx.fillStyle = title.color;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 18 * scaleFactor;
    ctx.fillText(title.text, xPos, yPos);

    if (title.subtitle) {
      ctx.font = `500 ${subSize}px ${title.fontFamily}`;
      ctx.fillStyle = title.accentColor;
      ctx.fillText(title.subtitle, xPos, yPos + subSize * 1.85);
    }
  }

  ctx.restore();
}

export function drawGenerator(
  ctx: CanvasRenderingContext2D,
  gen: GeneratorSettings,
  localTime: number,
  w: number,
  h: number
): void {
  ctx.save();
  switch (gen.presetId) {
    case 'solid-color': {
      ctx.fillStyle = gen.primaryColor;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case 'gradient-backdrop': {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, gen.primaryColor);
      g.addColorStop(1, gen.secondaryColor);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      break;
    }
    case 'color-bars': {
      const bars = ['#C0C0C0', '#C0C000', '#00C0C0', '#00C000', '#C000C0', '#C00000', '#0000C0'];
      const bw = w / bars.length;
      bars.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(i * bw, 0, bw + 1, h * 0.72);
      });
      const sub = ['#0000C0', '#131313', '#C000C0', '#131313', '#00C0C0', '#131313', '#C0C0C0'];
      sub.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(i * bw, h * 0.72, bw + 1, h * 0.08);
      });
      ctx.fillStyle = '#090909';
      ctx.fillRect(0, h * 0.8, w, h * 0.2);
      break;
    }
    case 'countdown': {
      ctx.fillStyle = gen.secondaryColor;
      ctx.fillRect(0, 0, w, h);
      const count = Math.max(1, 5 - Math.floor(localTime));
      const frac = localTime % 1;
      const cx = w / 2;
      const cy = h / 2;
      const r = h * 0.34;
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

      // Radar sweep
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = gen.primaryColor;
      ctx.font = `700 ${Math.round(h * 0.32)}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(count), cx, cy);
      break;
    }
    default: {
      ctx.fillStyle = '#111';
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
  isPlaying: boolean
): void {
  if (clip.kind === 'gap' || clip.kind === 'audio') return;

  if (clip.kind === 'title' && clip.title) {
    drawTitleOverlay(ctx, clip.title, localTime, clip.duration, w, h);
    return;
  }

  if (clip.kind === 'generator' && clip.generator) {
    drawGenerator(ctx, clip.generator, localTime, w, h);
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
        const ratio = Math.min(w / bmp.width, h / bmp.height);
        const dw = bmp.width * ratio;
        const dh = bmp.height * ratio;
        ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh);
        return;
      }
    }
    const img = getImageElement(asset);
    if (img && img.complete && img.naturalWidth > 0) {
      const ratio = Math.min(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * ratio;
      const dh = img.naturalHeight * ratio;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    return;
  }

  if (asset.kind === 'video') {
    const video = getVideoElement(asset);
    if (video) {
      const targetTime = clamp(sourceTime, 0, Math.max(0.01, asset.duration - 0.03));
      if (isPlaying) {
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
        const ratio = Math.min(w / video.videoWidth, h / video.videoHeight);
        const dw = video.videoWidth * ratio;
        const dh = video.videoHeight * ratio;
        ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
    }
  }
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
  assetMap?: Map<string, MediaAsset>
): void {
  if (clip.disabled || clip.kind === 'audio' || clip.kind === 'gap') return;
  const localTime = clamp(timelineTime - clip.startTime, 0, clip.duration);
  const speed = clip.speed || 1;
  const effectiveLocal = clip.reversed ? Math.max(0, clip.duration - localTime) : localTime;
  const sourceTime = clip.sourceIn + effectiveLocal * speed;

  // Compound clip: composite its nested constituent clips recursively
  if (clip.kind === 'compound' && clip.nestedClips && clip.nestedClips.length > 0 && assetMap) {
    ctx.save();
    ctx.globalAlpha = clamp((clip.transform.opacity / 100) * extraAlpha, 0, 1);
    const nestedSorted = [...clip.nestedClips].sort((a, b) => a.lane - b.lane);
    for (const nc of nestedSorted) {
      if (localTime >= nc.startTime && localTime < nc.startTime + nc.duration) {
        renderClipLayer(ctx, nc, assetMap.get(nc.assetId), localTime, w, h, isPlaying, 1, bypassColor, assetMap);
      }
    }
    ctx.restore();
    return;
  }

  const tx = evaluateKeyframes(clip.transform.keyframes.x, localTime, clip.transform.x);
  const ty = evaluateKeyframes(clip.transform.keyframes.y, localTime, clip.transform.y);
  const scale = evaluateKeyframes(clip.transform.keyframes.scale, localTime, clip.transform.scaleX);
  const scaleX = scale / 100;
  const scaleY = (clip.transform.scaleLinked ? scale : clip.transform.scaleY) / 100;
  const rot = evaluateKeyframes(clip.transform.keyframes.rotation, localTime, clip.transform.rotation);
  const opacity = evaluateKeyframes(clip.transform.keyframes.opacity, localTime, clip.transform.opacity);

  const scaleFactorX = w / 1920;
  const scaleFactorY = h / 1080;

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

  // Apply Transform around center
  ctx.translate(w / 2 + tx * scaleFactorX, h / 2 + ty * scaleFactorY);
  if (Math.abs(rot) > 0.01) ctx.rotate((rot * Math.PI) / 180);
  if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    ctx.scale(scaleX, scaleY);
  }
  ctx.translate(-w / 2, -h / 2);

  const effectiveColor = bypassColor ? { ...clip.color, enabled: false } : clip.color;
  const needsPixelGrade =
    !bypassColor &&
    clip.color.enabled &&
    clip.kind !== 'title' &&
    hasActiveCurvesOrLut(clip.color.curves, clip.color.lut);

  // CSS Filters for Color Grade + Blur/BW/Sepia
  const cssFilter = buildCssFilter(effectiveColor, clip.effects);

  if (needsPixelGrade) {
    const scratch = getLutScratch(w, h);
    if (scratch) {
      scratch.ctx.clearRect(0, 0, w, h);
      scratch.ctx.filter = cssFilter;
      drawRawClipSource(scratch.ctx, clip, asset, sourceTime, localTime, w, h, isPlaying);
      scratch.ctx.filter = 'none';
      try {
        const imgData = scratch.ctx.getImageData(0, 0, w, h);
        applyCurvesAndLutToImageData(imgData, clip.color.curves, clip.color.lut);
        scratch.ctx.putImageData(imgData, 0, 0);
        ctx.drawImage(scratch.canvas, 0, 0);
      } catch {
        // Fallback if tainted canvas
        if (cssFilter !== 'none') ctx.filter = cssFilter;
        drawRawClipSource(ctx, clip, asset, sourceTime, localTime, w, h, isPlaying);
        ctx.filter = 'none';
      }
    }
  } else {
    if (cssFilter !== 'none') {
      ctx.filter = cssFilter;
    }
    drawRawClipSource(ctx, clip, asset, sourceTime, localTime, w, h, isPlaying);
    ctx.filter = 'none';
  }

  // Color wheel & temperature overlays
  if (clip.kind !== 'title') {
    if (!bypassColor) {
      drawColorTintOverlay(ctx, clip.color, w, h);
    }
    drawPostEffects(ctx, clip.effects, w, h, timelineTime);
  }

  ctx.restore();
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

function renderTimelinePass(
  ctx: CanvasRenderingContext2D,
  project: FcpProject,
  assetMap: Map<string, MediaAsset>,
  time: number,
  w: number,
  h: number,
  isPlaying: boolean,
  bypassColor: boolean
): void {
  // Pure black matte background
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // 1. Primary Storyline (lane === 0) + Transitions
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

    switch (tr.type) {
      case 'cross-dissolve': {
        renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
        renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, progress, bypassColor, assetMap);
        break;
      }
      case 'dip-to-black': {
        if (progress < 0.5) {
          renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1 - progress * 2, bypassColor, assetMap);
        } else {
          renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, (progress - 0.5) * 2, bypassColor, assetMap);
        }
        break;
      }
      case 'dip-to-white': {
        if (progress < 0.5) {
          renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
          ctx.fillStyle = `rgba(255,255,255,${progress * 2})`;
          ctx.fillRect(0, 0, w, h);
        } else {
          renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
          ctx.fillStyle = `rgba(255,255,255,${(1 - progress) * 2})`;
          ctx.fillRect(0, 0, w, h);
        }
        break;
      }
      case 'slide-left': {
        const ease = progress * progress * (3 - 2 * progress);
        renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
        ctx.save();
        ctx.translate((1 - ease) * w, 0);
        renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
        ctx.restore();
        break;
      }
      case 'wipe-right': {
        renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w * progress, h);
        ctx.clip();
        renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, 1, bypassColor, assetMap);
        ctx.restore();
        break;
      }
      case 'zoom': {
        const ease = progress * progress * (3 - 2 * progress);
        ctx.save();
        const s1 = 1 + ease * 0.25;
        ctx.translate(w / 2, h / 2);
        ctx.scale(s1, s1);
        ctx.translate(-w / 2, -h / 2);
        renderClipLayer(ctx, outClip, outAsset, time, w, h, isPlaying, 1 - ease, bypassColor, assetMap);
        ctx.restore();

        ctx.save();
        const s2 = 0.85 + ease * 0.15;
        ctx.translate(w / 2, h / 2);
        ctx.scale(s2, s2);
        ctx.translate(-w / 2, -h / 2);
        renderClipLayer(ctx, inClip, inAsset, time, w, h, isPlaying, ease, bypassColor, assetMap);
        ctx.restore();
        break;
      }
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
        assetMap
      );
    }
  }

  // 2. Connected Video / B-Roll / Title / Generator Clips (lane > 0, sorted ascending)
  const connectedVisuals = project.clips
    .filter(
      (c) =>
        c.lane > 0 &&
        c.kind !== 'audio' &&
        !c.disabled &&
        time >= c.startTime &&
        time < c.startTime + c.duration
    )
    .sort((a, b) => a.lane - b.lane);

  for (const clip of connectedVisuals) {
    renderClipLayer(ctx, clip, assetMap.get(clip.assetId), time, w, h, isPlaying, 1, bypassColor, assetMap);
  }
}

/**
 * Renders an entire project timeline frame at `time` (seconds) onto `ctx`.
 * Handles Primary Storyline, Transitions, Connected Clips, Captions, and Before/After Split Compare.
 */
export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  project: FcpProject,
  assets: MediaAsset[],
  time: number,
  w: number,
  h: number,
  isPlaying: boolean,
  options?: { bypassColor?: boolean; splitCompareX?: number }
): void {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  ctx.save();

  if (options?.splitCompareX !== undefined) {
    const splitPx = clamp(options.splitCompareX, 0.02, 0.98) * w;
    // Left side: Before (ungraded)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitPx, h);
    ctx.clip();
    renderTimelinePass(ctx, project, assetMap, time, w, h, isPlaying, true);
    ctx.restore();

    // Right side: After (graded)
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitPx, 0, w - splitPx, h);
    ctx.clip();
    renderTimelinePass(ctx, project, assetMap, time, w, h, isPlaying, false);
    ctx.restore();
  } else {
    renderTimelinePass(ctx, project, assetMap, time, w, h, isPlaying, Boolean(options?.bypassColor));
  }

  // Burn-in active Captions on top
  drawActiveCaptions(ctx, project, time, w, h);

  ctx.restore();
}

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
  } else if (asset.kind === 'image') {
    const img = getImageElement(asset);
    if (img && img.complete && img.naturalWidth > 0) {
      const ratio = Math.min(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * ratio;
      const dh = img.naturalHeight * ratio;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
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
        const ratio = Math.min(w / video.videoWidth, h / video.videoHeight);
        const dw = video.videoWidth * ratio;
        const dh = video.videoHeight * ratio;
        ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
    }
  } else if (asset.kind === 'audio') {
    // Draw clean FCP audio waveform preview in Viewer
    ctx.fillStyle = '#121D18';
    ctx.fillRect(0, 0, w, h);
    const wave = asset.waveform;
    const barW = w / Math.max(1, wave.length);
    const playX = (clamp(time / Math.max(0.01, asset.duration), 0, 1)) * w;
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
