import React, { useMemo } from 'react';
import { drawProceduralScene } from '../utils/demoMedia';
import { drawTitleOverlay } from '../engine/renderer';
import type { EffectType, GeneratorSettings, TitleSettings, TransitionType } from '../types/editor';

type PreviewSpec =
  | { kind: 'effect'; effectType: EffectType }
  | { kind: 'transition'; transitionType: TransitionType }
  | { kind: 'title'; title: TitleSettings }
  | { kind: 'generator'; presetId: string; generator: GeneratorSettings };

const previewCache = new Map<string, string>();

function renderPreviewDataUrl(spec: PreviewSpec): string {
  const key = JSON.stringify(spec);
  const cached = previewCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const w = 180;
  const h = 100;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (spec.kind === 'effect') {
    ctx.save();
    if (spec.effectType === 'gaussian-blur') ctx.filter = 'blur(4px)';
    else if (spec.effectType === 'black-and-white') ctx.filter = 'grayscale(100%) contrast(115%)';
    else if (spec.effectType === 'sepia') ctx.filter = 'sepia(100%)';
    else if (spec.effectType === 'sharpen') ctx.filter = 'contrast(128%) saturate(112%)';

    drawProceduralScene(ctx, 'coastal-sunset', 2.4, w, h);
    ctx.filter = 'none';

    if (spec.effectType === 'vignette') {
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.18, w / 2, h / 2, w * 0.62);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (spec.effectType === 'letterbox') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 14, w, 14);
    } else if (spec.effectType === 'film-grain') {
      ctx.globalAlpha = 0.32;
      for (let i = 0; i < 160; i++) {
        const gx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
        const gy = ((Math.sin(i * 39.346) * 23421.631) % 1 + 1) % 1;
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
        ctx.fillRect(gx * w, gy * h, 1.5, 1.5);
      }
    } else if (spec.effectType === 'chromatic') {
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = 'rgba(255, 45, 85, 0.7)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 2, w - 8, h - 4);
      ctx.strokeStyle = 'rgba(45, 200, 255, 0.7)';
      ctx.strokeRect(1, 2, w - 2, h - 4);
    }
    ctx.restore();
  } else if (spec.kind === 'transition') {
    const t = spec.transitionType;
    if (t === 'cross-dissolve') {
      drawProceduralScene(ctx, 'coastal-sunset', 2.0, w, h);
      ctx.save();
      ctx.globalAlpha = 0.5;
      drawProceduralScene(ctx, 'city-night-hyperlapse', 2.0, w, h);
      ctx.restore();
    } else if (t === 'dip-to-black') {
      drawProceduralScene(ctx, 'coastal-sunset', 2.0, w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.94)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (t === 'dip-to-white') {
      drawProceduralScene(ctx, 'coastal-sunset', 2.0, w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.92)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (t === 'slide-left' || t === 'wipe-right') {
      drawProceduralScene(ctx, 'coastal-sunset', 2.0, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(t === 'wipe-right' ? 0 : w * 0.48, 0, w * 0.52, h);
      ctx.clip();
      drawProceduralScene(ctx, 'city-night-hyperlapse', 2.0, w, h);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(w * 0.48 - 1, 0, 2, h);
    } else {
      // zoom
      drawProceduralScene(ctx, 'coastal-sunset', 2.0, w, h);
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.translate(w / 2, h / 2);
      ctx.scale(1.22, 1.22);
      ctx.translate(-w / 2, -h / 2);
      drawProceduralScene(ctx, 'city-night-hyperlapse', 2.0, w, h);
      ctx.restore();
    }
  } else if (spec.kind === 'title') {
    // Subtle dark studio backdrop so the title typography pops clearly without clipping
    drawProceduralScene(ctx, 'forest-drone', 1.2, w, h);
    ctx.fillStyle = 'rgba(8, 10, 14, 0.52)';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.06, -h * 0.04);
    ctx.scale(0.88, 0.88);
    const previewTitle: TitleSettings = {
      ...spec.title,
      fontSize: Math.min(spec.title.fontSize, 56),
    };
    drawTitleOverlay(ctx, previewTitle, 1.5, 4.0, w, h);
    ctx.restore();
  } else if (spec.kind === 'generator') {
    if (spec.presetId === 'color-bars') {
      const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      const bw = w / bars.length;
      bars.forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.fillRect(idx * bw, 0, bw + 1, h * 0.72);
      });
      const sub = ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0'];
      sub.forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.fillRect(idx * bw, h * 0.72, bw + 1, h * 0.28);
      });
    } else if (spec.presetId === 'countdown') {
      ctx.fillStyle = '#1b1d22';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2, 8);
      ctx.lineTo(w / 2, h - 8);
      ctx.moveTo(w / 2 - 44, h / 2);
      ctx.lineTo(w / 2 + 44, h / 2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 34px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('3', w / 2, h / 2 + 1);
    } else {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, spec.generator.primaryColor);
      grad.addColorStop(1, spec.generator.secondaryColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  const url = canvas.toDataURL('image/jpeg', 0.84);
  previewCache.set(key, url);
  return url;
}

export const PresetPreviewThumb: React.FC<{ spec: PreviewSpec; alt: string }> = ({ spec, alt }) => {
  const src = useMemo(() => renderPreviewDataUrl(spec), [spec]);
  return (
    <div
      className="fcp-effect-tile-preview"
      style={{
        height: 54,
        padding: 0,
        overflow: 'hidden',
        position: 'relative',
        background: '#0d0e11',
      }}
    >
      {src && (
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      )}
    </div>
  );
};
