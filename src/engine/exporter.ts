import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import type {
  ExportProgressInfo,
  ExportSettings,
  FcpProject,
  Keyframe,
  MediaAsset,
  TimelineClip,
} from '../types/editor';
import { clamp, formatTimecode } from '../utils/timecode';
import { LOUDNESS_TARGET_LUFS, getAvcCodecString } from './exportPresets';
import { encodeFramesToGif } from './gifEncoder';
import {
  encodeAudioBufferToWav,
  measureIntegratedLufs,
  normalizeAudioBufferLufs,
} from './loudness';
import { renderTimelineFrame } from './renderer';

export class ExportCancelledError extends Error {
  constructor(message = 'Export cancelled') {
    super(message);
    this.name = 'ExportCancelledError';
  }
}

export interface ExportOptions {
  signal?: AbortSignal;
  onProgressInfo?: (info: ExportProgressInfo) => void;
  /** Playhead time (seconds) used when rangeMode === 'playhead' or still frame export. */
  playhead?: number;
  /** PCM bit depth for WAV exports (default 16). */
  wavBitDepth?: 16 | 24;
  /** Optional extended format override for MOV, SRT, or direct still formats. */
  formatOverride?: 'mov' | 'srt' | 'still-png' | 'still-jpg';
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  measuredLufs?: number;
  srtBlob?: Blob;
  srtFilename?: string;
}

export interface StillFrameExportOptions {
  width?: number;
  height?: number;
  format?: 'png' | 'jpeg' | 'webp';
  quality?: number;
  filename?: string;
  scalingMode?: 'fit' | 'fill' | 'stretch';
  burnInCaptions?: boolean;
  burnInTimecode?: boolean;
  watermarkText?: string;
  watermarkOpacity?: number;
}

export function getProjectDuration(project: FcpProject): number {
  let maxEnd = 0;
  for (const clip of project.clips) {
    const end = clip.startTime + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }
}

function stripKnownExtension(filename: string): string {
  const cleaned = (filename || 'Action_Master').trim();
  return (
    cleaned.replace(/\.(mp4|mov|webm|wav|m4a|gif|png|jpe?g|webp|srt)$/i, '') || 'Action_Master'
  );
}

function makeEvenDimension(value: number, fallback: number): number {
  const safe = Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
  return Math.max(16, Math.round(safe / 2) * 2);
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  const p2 = (n: number) => String(n).padStart(2, '0');
  const p3 = (n: number) => String(n).padStart(3, '0');
  return `${p2(hrs)}:${p2(min)}:${p2(sec)},${p3(ms)}`;
}

/**
 * Builds standard SubRip (.srt) caption text from project captions, optionally
 * trimmed and time-shifted to an export range.
 */
export function buildSrtContent(
  project: FcpProject,
  rangeStart?: number,
  rangeEnd?: number
): string {
  const cues = [...(project.captions ?? [])].sort((a, b) => a.startTime - b.startTime);
  if (cues.length === 0) return '';

  const offset = rangeStart ?? 0;
  const lines: string[] = [];
  let index = 1;

  for (const cue of cues) {
    const text = cue.text.trim();
    if (!text) continue;
    if (rangeEnd !== undefined && cue.startTime >= rangeEnd) continue;
    if (rangeStart !== undefined && cue.endTime <= rangeStart) continue;

    const start = Math.max(0, (rangeStart !== undefined ? Math.max(cue.startTime, rangeStart) : cue.startTime) - offset);
    const end = Math.max(
      start + 0.05,
      (rangeEnd !== undefined ? Math.min(cue.endTime, rangeEnd) : cue.endTime) - offset
    );

    lines.push(`${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}`);
    index++;
  }

  return lines.length > 0 ? `${lines.join('\n\n')}\n` : '';
}

/**
 * Exports project captions as a downloadable `.srt` Blob.
 */
export function exportCaptionsToSrt(
  project: FcpProject,
  filenameBase?: string,
  rangeStart?: number,
  rangeEnd?: number
): { blob: Blob; filename: string; text: string } {
  const text = buildSrtContent(project, rangeStart, rangeEnd);
  const base = stripKnownExtension(filenameBase || project.name || 'Action_Captions');
  return {
    blob: new Blob([text], { type: 'application/x-subrip;charset=utf-8' }),
    filename: `${base}.srt`,
    text,
  };
}

/**
 * Evaluates a keyframed parameter at local clip time (seconds from clip start).
 */
function evalAudioKeyframes(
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
      const mode = a.easing || 'linear';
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

function dbToLinear(db: number): number {
  if (db <= -59) return 0;
  return Math.pow(10, db / 20);
}

function createSilentAudioBuffer(durationSec: number, sampleRate: number): AudioBuffer | null {
  if (typeof OfflineAudioContext === 'undefined') return null;
  const frames = Math.max(1, Math.ceil(Math.max(0.05, durationSec) * sampleRate));
  const ctx = new OfflineAudioContext(2, frames, sampleRate);
  return ctx.createBuffer(2, frames, sampleRate);
}

function isClipAudibleForLanes(clip: TimelineClip, project: FcpProject, hasSoloLane: boolean): boolean {
  if (clip.disabled || clip.audio.muted) return false;
  if (clip.audio.volumeDb <= -59 && (!clip.audio.volumeKeyframes || clip.audio.volumeKeyframes.length === 0)) {
    return false;
  }
  const laneState = project.lanes?.[clip.lane];
  if (laneState?.muted) return false;
  if (hasSoloLane && !laneState?.solo) return false;
  return true;
}

/**
 * Offline-renders the timeline's audio mix for `[rangeStart, rangeEnd]` into a stereo
 * AudioBuffer, honoring lane mute/solo, clip volume/pan/fades, volume keyframes,
 * channel mode, voice isolation, 3-band EQ, compressor, master limiter, and LUFS normalization.
 */
async function renderOfflineAudioMix(
  project: FcpProject,
  assets: MediaAsset[],
  rangeStart: number,
  rangeEnd: number,
  settings: ExportSettings,
  signal?: AbortSignal
): Promise<{ buffer: AudioBuffer | null; measuredLufs?: number }> {
  if (typeof OfflineAudioContext === 'undefined') return { buffer: null };
  throwIfAborted(signal);

  const duration = Math.max(0.05, rangeEnd - rangeStart);
  const sampleRate = settings.audioSampleRate ?? 48000;
  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate));
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const hasSoloLane = Boolean(
    project.lanes && Object.values(project.lanes).some((lane) => Boolean(lane?.solo))
  );

  const audibleClips = project.clips.filter((c) => {
    if (!isClipAudibleForLanes(c, project, hasSoloLane)) return false;
    const clipEnd = c.startTime + c.duration;
    if (clipEnd <= rangeStart || c.startTime >= rangeEnd) return false;
    const asset = assetMap.get(c.assetId);
    return Boolean(asset && asset.hasAudio && asset.srcUrl);
  });

  if (audibleClips.length === 0) return { buffer: null };

  try {
    const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

    let masterDest: AudioNode = offline.destination;
    if (settings.masterLimiter !== false) {
      const masterLimiter = offline.createDynamicsCompressor();
      masterLimiter.threshold.value = -1;
      masterLimiter.knee.value = 0;
      masterLimiter.ratio.value = 20;
      masterLimiter.attack.value = 0.001;
      masterLimiter.release.value = 0.05;
      masterLimiter.connect(offline.destination);
      masterDest = masterLimiter;
    }

    const decodedCache = new Map<string, AudioBuffer>();

    for (const clip of audibleClips) {
      throwIfAborted(signal);
      const asset = assetMap.get(clip.assetId)!;
      let buf = decodedCache.get(asset.id);
      if (!buf && asset.srcUrl) {
        try {
          const resp = await fetch(asset.srcUrl, { signal });
          const ab = await resp.arrayBuffer();
          buf = await offline.decodeAudioData(ab);
          decodedCache.set(asset.id, buf);
        } catch (err) {
          if (signal?.aborted) throw new ExportCancelledError();
          void err;
          continue;
        }
      }
      if (!buf) continue;

      const clipStart = clip.startTime;
      const clipEnd = clip.startTime + clip.duration;
      const segStart = Math.max(rangeStart, clipStart);
      const segEnd = Math.min(rangeEnd, clipEnd);
      if (segEnd <= segStart) continue;

      const outStart = segStart - rangeStart;
      const outEnd = segEnd - rangeStart;
      const speed = clamp(clip.speed || 1, 0.25, 4);

      const src = offline.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed;

      let node: AudioNode = src;

      // Channel mode routing (mono / dual-mono-l / dual-mono-r)
      const channelMode = clip.audio.channelMode;
      if (channelMode === 'mono') {
        const monoNode = offline.createGain();
        monoNode.channelCount = 1;
        monoNode.channelCountMode = 'explicit';
        node.connect(monoNode);
        node = monoNode;
      } else if (channelMode === 'dual-mono-l' || channelMode === 'dual-mono-r') {
        const splitter = offline.createChannelSplitter(2);
        const merger = offline.createChannelMerger(2);
        const srcCh = channelMode === 'dual-mono-r' && buf.numberOfChannels > 1 ? 1 : 0;
        node.connect(splitter);
        splitter.connect(merger, srcCh, 0);
        splitter.connect(merger, srcCh, 1);
        node = merger;
      }

      // Voice Isolation (HPF rumble cut + 2.8 kHz speech presence + 9 kHz hiss roll-off)
      const voiceIso = clamp((clip.audio.voiceIsolation ?? 0) / 100, 0, 1);
      if (voiceIso > 0.01) {
        const isoHp = offline.createBiquadFilter();
        isoHp.type = 'highpass';
        isoHp.frequency.value = 60 + voiceIso * 60;
        isoHp.Q.value = 0.707;
        node.connect(isoHp);

        const isoPresence = offline.createBiquadFilter();
        isoPresence.type = 'peaking';
        isoPresence.frequency.value = 2800;
        isoPresence.Q.value = 1.2;
        isoPresence.gain.value = voiceIso * 4.5;
        isoHp.connect(isoPresence);

        const isoAir = offline.createBiquadFilter();
        isoAir.type = 'highshelf';
        isoAir.frequency.value = 9000;
        isoAir.gain.value = -voiceIso * 3.5;
        isoPresence.connect(isoAir);

        node = isoAir;
      }

      // Per-clip 3-Band EQ + High-Pass
      if (clip.audio.eq?.enabled) {
        if (clip.audio.eq.highPassHz > 20) {
          const hp = offline.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = clip.audio.eq.highPassHz;
          node.connect(hp);
          node = hp;
        }
        const low = offline.createBiquadFilter();
        low.type = 'lowshelf';
        low.frequency.value = 100;
        low.gain.value = clamp(clip.audio.eq.lowGainDb, -12, 12);
        node.connect(low);

        const mid = offline.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1000;
        mid.Q.value = 1.0;
        mid.gain.value = clamp(clip.audio.eq.midGainDb, -12, 12);
        low.connect(mid);

        const high = offline.createBiquadFilter();
        high.type = 'highshelf';
        high.frequency.value = 8000;
        high.gain.value = clamp(clip.audio.eq.highGainDb, -12, 12);
        mid.connect(high);
        node = high;
      }

      // Per-clip Dynamics Compressor
      if (clip.audio.compressor?.enabled) {
        const comp = offline.createDynamicsCompressor();
        comp.threshold.value = clamp(clip.audio.compressor.thresholdDb, -40, 0);
        comp.ratio.value = clamp(clip.audio.compressor.ratio, 1, 12);
        comp.knee.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;
        const makeup = offline.createGain();
        makeup.gain.value = Math.pow(10, clamp(clip.audio.compressor.makeupDb, 0, 18) / 20);
        node.connect(comp);
        comp.connect(makeup);
        node = makeup;
      }

      // Volume keyframes + Fade In / Fade Out envelope
      const gain = offline.createGain();
      const volumeKeyframes = clip.audio.volumeKeyframes;

      if (volumeKeyframes && volumeKeyframes.length > 0) {
        const stepSec = 0.02;
        const segDur = outEnd - outStart;
        const steps = Math.max(1, Math.ceil(segDur / stepSec));
        for (let s = 0; s <= steps; s++) {
          const frac = s / steps;
          const outT = outStart + frac * segDur;
          const localT = segStart - clipStart + frac * segDur;
          const db = evalAudioKeyframes(volumeKeyframes, localT, clip.audio.volumeDb);
          let g = dbToLinear(db);
          if (clip.audio.fadeIn > 0.01 && localT < clip.audio.fadeIn) {
            g *= clamp(localT / clip.audio.fadeIn, 0, 1);
          }
          const rem = clip.duration - localT;
          if (clip.audio.fadeOut > 0.01 && rem < clip.audio.fadeOut) {
            g *= clamp(rem / clip.audio.fadeOut, 0, 1);
          }
          if (s === 0) {
            gain.gain.setValueAtTime(Math.max(0.00001, g), outT);
          } else {
            gain.gain.linearRampToValueAtTime(Math.max(0.00001, g), outT);
          }
        }
      } else {
        const baseGain = Math.max(0.00001, dbToLinear(clip.audio.volumeDb));
        const localStart = segStart - clipStart;
        const localEnd = segEnd - clipStart;

        const fadeIn = Math.max(0, clip.audio.fadeIn);
        const fadeOut = Math.max(0, clip.audio.fadeOut);

        const gainAtLocal = (localT: number): number => {
          let g = baseGain;
          if (fadeIn > 0.01 && localT < fadeIn) {
            g *= clamp(localT / fadeIn, 0, 1);
          }
          const rem = clip.duration - localT;
          if (fadeOut > 0.01 && rem < fadeOut) {
            g *= clamp(rem / fadeOut, 0, 1);
          }
          return Math.max(0.00001, g);
        };

        gain.gain.setValueAtTime(gainAtLocal(localStart), outStart);
        if (fadeIn > 0.01 && localStart < fadeIn && fadeIn < localEnd) {
          const fadeInEndOut = outStart + (fadeIn - localStart);
          gain.gain.linearRampToValueAtTime(gainAtLocal(fadeIn), fadeInEndOut);
        }
        const fadeOutLocalStart = clip.duration - fadeOut;
        if (fadeOut > 0.01 && localEnd > fadeOutLocalStart) {
          if (fadeOutLocalStart > localStart) {
            const fadeOutStartOut = outStart + (fadeOutLocalStart - localStart);
            gain.gain.setValueAtTime(gainAtLocal(fadeOutLocalStart), fadeOutStartOut);
          }
          gain.gain.linearRampToValueAtTime(gainAtLocal(localEnd), outEnd);
        }
      }

      const panner = offline.createStereoPanner();
      panner.pan.value = clamp(clip.audio.pan / 100, -1, 1);

      node.connect(gain);
      gain.connect(panner);
      panner.connect(masterDest);

      const localClipOffset = segStart - clipStart;
      const offset = clamp(clip.sourceIn + localClipOffset * speed, 0, Math.max(0.01, buf.duration - 0.02));
      const playDur = Math.max(0.02, (segEnd - segStart) * speed);
      src.start(outStart, offset, playDur);
    }

    throwIfAborted(signal);
    const rendered = await offline.startRendering();
    throwIfAborted(signal);

    // Apply ITU-R BS.1770-4 / EBU R128 loudness normalization if requested
    const targetKey = settings.loudnessTarget ?? 'none';
    const targetLufs = LOUDNESS_TARGET_LUFS[targetKey] ?? null;

    if (targetLufs !== null) {
      const norm = normalizeAudioBufferLufs(rendered, targetLufs, settings.masterLimiter !== false);
      const finalLufs = Number.isFinite(norm.measuredLufs) ? targetLufs : undefined;
      return { buffer: rendered, measuredLufs: finalLufs };
    }

    const measured = measureIntegratedLufs(rendered);
    return {
      buffer: rendered,
      measuredLufs: Number.isFinite(measured) ? measured : undefined,
    };
  } catch (err) {
    if (err instanceof ExportCancelledError || signal?.aborted) {
      throw new ExportCancelledError();
    }
    return { buffer: null };
  }
}

/**
 * Draws optional burn-in SMPTE timecode and text watermark onto the export canvas.
 */
function drawExportFrameOverlays(
  ctx: CanvasRenderingContext2D,
  time: number,
  width: number,
  height: number,
  fps: number,
  opts: {
    burnInTimecode?: boolean;
    watermarkText?: string;
    watermarkOpacity?: number;
  }
): void {
  if (opts.burnInTimecode) {
    const tc = formatTimecode(time, fps);
    const fontSize = Math.max(14, Math.round(height * 0.028));
    const padX = Math.round(fontSize * 0.55);
    const padY = Math.round(fontSize * 0.32);
    const margin = Math.round(Math.min(width, height) * 0.035);

    ctx.save();
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    const metrics = ctx.measureText(tc);
    const boxW = Math.ceil(metrics.width) + padX * 2;
    const boxH = fontSize + padY * 2;
    const x = width - margin - boxW;
    const y = height - margin - boxH;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, boxW, boxH, 6);
    } else {
      ctx.rect(x, y, boxW, boxH);
    }
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(tc, x + padX, y + boxH / 2 + 1);
    ctx.restore();
  }

  const wm = opts.watermarkText?.trim();
  if (wm) {
    const opacity = clamp((opts.watermarkOpacity ?? 35) / 100, 0.05, 1);
    const fontSize = Math.max(16, Math.round(height * 0.032));
    const margin = Math.round(Math.min(width, height) * 0.04);

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'right';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.25));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(wm, width - margin, margin);
    ctx.restore();
  }
}

interface ExportRenderContext {
  outCanvas: HTMLCanvasElement;
  outCtx: CanvasRenderingContext2D;
  scratchCanvas: HTMLCanvasElement | null;
  scratchCtx: CanvasRenderingContext2D | null;
  renderW: number;
  renderH: number;
  drawX: number;
  drawY: number;
  useScratch: boolean;
  effectiveProject: FcpProject;
}

function createExportRenderContext(
  project: FcpProject,
  width: number,
  height: number,
  scalingMode: 'fit' | 'fill' | 'stretch',
  burnInCaptions: boolean
): ExportRenderContext {
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Unable to create offscreen 2D context for export');

  const effectiveProject: FcpProject =
    !burnInCaptions && project.captions && project.captions.length > 0
      ? { ...project, captions: [] }
      : project;

  const projW = Math.max(1, project.width || 1920);
  const projH = Math.max(1, project.height || 1080);
  const projAspect = projW / projH;
  const outAspect = width / height;
  const aspectDiffers = Math.abs(outAspect - projAspect) > 0.015;

  if (!aspectDiffers || scalingMode === 'stretch') {
    return {
      outCanvas,
      outCtx,
      scratchCanvas: null,
      scratchCtx: null,
      renderW: width,
      renderH: height,
      drawX: 0,
      drawY: 0,
      useScratch: false,
      effectiveProject,
    };
  }

  let renderW: number;
  let renderH: number;
  if (scalingMode === 'fill') {
    if (outAspect > projAspect) {
      renderW = width;
      renderH = Math.max(2, Math.round(width / projAspect));
    } else {
      renderH = height;
      renderW = Math.max(2, Math.round(height * projAspect));
    }
  } else {
    // 'fit'
    if (outAspect > projAspect) {
      renderH = height;
      renderW = Math.max(2, Math.round(height * projAspect));
    } else {
      renderW = width;
      renderH = Math.max(2, Math.round(width / projAspect));
    }
  }

  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = renderW;
  scratchCanvas.height = renderH;
  const scratchCtx = scratchCanvas.getContext('2d');
  if (!scratchCtx) {
    return {
      outCanvas,
      outCtx,
      scratchCanvas: null,
      scratchCtx: null,
      renderW: width,
      renderH: height,
      drawX: 0,
      drawY: 0,
      useScratch: false,
      effectiveProject,
    };
  }

  return {
    outCanvas,
    outCtx,
    scratchCanvas,
    scratchCtx,
    renderW,
    renderH,
    drawX: Math.round((width - renderW) / 2),
    drawY: Math.round((height - renderH) / 2),
    useScratch: true,
    effectiveProject,
  };
}

function renderExportFrame(
  rc: ExportRenderContext,
  assets: MediaAsset[],
  time: number,
  fps: number,
  overlays: {
    burnInTimecode?: boolean;
    watermarkText?: string;
    watermarkOpacity?: number;
  }
): void {
  const { outCanvas, outCtx, scratchCanvas, scratchCtx, renderW, renderH, drawX, drawY, useScratch, effectiveProject } =
    rc;

  if (useScratch && scratchCanvas && scratchCtx) {
    renderTimelineFrame(scratchCtx, effectiveProject, assets, time, renderW, renderH, false);
    outCtx.fillStyle = '#000000';
    outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    outCtx.drawImage(scratchCanvas, drawX, drawY, renderW, renderH);
  } else {
    renderTimelineFrame(outCtx, effectiveProject, assets, time, outCanvas.width, outCanvas.height, false);
  }

  drawExportFrameOverlays(outCtx, time, outCanvas.width, outCanvas.height, fps, overlays);
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Failed to encode still frame as ${mimeType}`));
      },
      mimeType,
      quality
    );
  });
}

/**
 * Captures and exports a single timeline frame at `time` (seconds) as PNG, JPEG, or WebP.
 * Used by both the Share modal ("Current Frame") and the Viewer "Save Frame as Still" (`⇧H`) action.
 */
export async function exportSingleStillFrame(
  project: FcpProject,
  assets: MediaAsset[],
  time: number,
  options?: StillFrameExportOptions
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const width = Math.max(16, Math.round(options?.width || project.width || 1920));
  const height = Math.max(16, Math.round(options?.height || project.height || 1080));
  const stillFmt = options?.format ?? 'png';
  const mimeType =
    stillFmt === 'jpeg' ? 'image/jpeg' : stillFmt === 'webp' ? 'image/webp' : 'image/png';
  const ext = stillFmt === 'jpeg' ? '.jpg' : stillFmt === 'webp' ? '.webp' : '.png';

  const rc = createExportRenderContext(
    project,
    width,
    height,
    options?.scalingMode ?? 'fit',
    options?.burnInCaptions ?? true
  );

  renderExportFrame(rc, assets, Math.max(0, time), project.fps || 30, {
    burnInTimecode: options?.burnInTimecode,
    watermarkText: options?.watermarkText,
    watermarkOpacity: options?.watermarkOpacity,
  });

  const blob = await canvasToBlob(
    rc.outCanvas,
    mimeType,
    stillFmt === 'png' ? undefined : (options?.quality ?? 0.94)
  );

  const base = stripKnownExtension(options?.filename || `${project.name || 'Action'}_Frame`);
  return { blob, filename: `${base}${ext}`, mimeType };
}

function resolveDefaultBitrateMbps(width: number, height: number, quality: 'high' | 'medium'): number {
  const pixels = width * height;
  if (pixels >= 3840 * 2160) return quality === 'high' ? 35 : 18;
  if (pixels >= 1920 * 1080) return quality === 'high' ? 12 : 6;
  return quality === 'high' ? 6 : 3;
}

async function selectVideoCodecForContainer(
  container: 'mp4' | 'mov' | 'webm',
  requestedCodec: string | undefined,
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<{ codec: VideoCodec; fullCodecString?: string } | null> {
  const normalized = (requestedCodec || '').toLowerCase();
  const candidates: VideoCodec[] =
    container === 'webm'
      ? normalized === 'av1'
        ? ['av1', 'vp9', 'vp8']
        : normalized === 'vp8'
          ? ['vp8', 'vp9', 'av1']
          : ['vp9', 'vp8', 'av1']
      : normalized === 'av1'
        ? ['av1', 'avc']
        : normalized === 'hevc' || normalized === 'h265'
          ? ['hevc', 'avc']
          : normalized === 'vp9'
            ? ['vp9', 'avc']
            : ['avc'];

  for (const codec of candidates) {
    if (codec === 'avc') {
      const highStr = getAvcCodecString('high', width, height, fps);
      const mainStr = getAvcCodecString('main', width, height, fps);
      if (await canEncodeVideo('avc', { width, height, bitrate, fullCodecString: highStr })) {
        return { codec: 'avc', fullCodecString: highStr };
      }
      if (await canEncodeVideo('avc', { width, height, bitrate, fullCodecString: mainStr })) {
        return { codec: 'avc', fullCodecString: mainStr };
      }
      if (await canEncodeVideo('avc', { width, height, bitrate })) {
        return { codec: 'avc' };
      }
    } else if (await canEncodeVideo(codec, { width, height, bitrate })) {
      return { codec };
    }
  }

  return null;
}

async function selectAudioCodecForContainer(
  container: 'mp4' | 'mov' | 'webm' | 'm4a',
  sampleRate: number,
  bitrate: number
): Promise<AudioCodec | null> {
  const candidates: AudioCodec[] =
    container === 'webm' ? ['opus'] : container === 'm4a' ? ['aac'] : ['aac', 'opus'];

  for (const codec of candidates) {
    if (await canEncodeAudio(codec, { numberOfChannels: 2, sampleRate, bitrate })) {
      return codec;
    }
  }
  return null;
}

/**
 * Exports the edited Final Cut Pro timeline to MP4, MOV, WebM, WAV, M4A, GIF, Still (PNG/JPEG/WebP), or SRT
 * using `mediabunny` + WebCodecs with full offline audio mixing, LUFS normalization, overlays,
 * live progress telemetry, and AbortSignal cancellation.
 */
export async function exportTimelineVideo(
  project: FcpProject,
  assets: MediaAsset[],
  settings: ExportSettings,
  onProgress?: (progress: number) => void,
  options?: ExportOptions
): Promise<ExportResult> {
  const signal = options?.signal;
  const emitProgress = (info: ExportProgressInfo): void => {
    const clamped = clamp(info.progress, 0, 1);
    onProgress?.(clamped);
    options?.onProgressInfo?.({ ...info, progress: clamped });
  };

  throwIfAborted(signal);
  emitProgress({ phase: 'preparing', progress: 0, message: 'Preparing export pipeline…' });

  const projectDuration = Math.max(0.1, getProjectDuration(project));
  const rawRangeMode = settings.rangeMode as string | undefined;

  let rangeStart = 0;
  let rangeEnd = projectDuration;
  if (rawRangeMode === 'range' || rawRangeMode === 'in-out') {
    const rIn = clamp(settings.rangeIn ?? 0, 0, projectDuration);
    const rOut = clamp(settings.rangeOut ?? projectDuration, 0, projectDuration);
    if (rOut > rIn + 0.02) {
      rangeStart = rIn;
      rangeEnd = rOut;
    }
  } else if (rawRangeMode === 'playhead') {
    rangeStart = clamp(options?.playhead ?? settings.rangeIn ?? 0, 0, projectDuration);
    rangeEnd = rangeStart;
  }

  const exportDuration = Math.max(0.1, rangeEnd - rangeStart);
  const rawFormat = (options?.formatOverride ?? settings.format) as string;
  const cleanBase = stripKnownExtension(settings.filename || project.name || 'Action_Master');

  const optionalSrt = settings.exportSrtSidecar
    ? exportCaptionsToSrt(project, cleanBase, rangeStart, rangeEnd)
    : undefined;

  // ── 1. SRT Caption-Only Export ──────────────────────────────────────────────
  if (rawFormat === 'srt') {
    const srt = exportCaptionsToSrt(project, cleanBase, rangeStart, rangeEnd);
    emitProgress({ phase: 'done', progress: 1, message: 'SRT captions exported' });
    return {
      blob: srt.blob,
      filename: srt.filename,
      mimeType: 'application/x-subrip;charset=utf-8',
    };
  }

  // ── 2. Single Still Frame Export (PNG / JPEG / WebP) ────────────────────────
  if (rawFormat === 'still' || rawFormat === 'still-png' || rawFormat === 'still-jpg') {
    const stillFormat =
      rawFormat === 'still-png'
        ? 'png'
        : rawFormat === 'still-jpg'
          ? 'jpeg'
          : (settings.stillFormat ?? 'png');
    const targetTime =
      rawRangeMode === 'playhead'
        ? rangeStart
        : clamp(options?.playhead ?? rangeStart, 0, projectDuration);

    emitProgress({ phase: 'rendering', progress: 0.4, currentFrame: 1, totalFrames: 1, message: 'Capturing frame…' });
    const res = await exportSingleStillFrame(project, assets, targetTime, {
      width: settings.width || project.width || 1920,
      height: settings.height || project.height || 1080,
      format: stillFormat,
      filename: cleanBase,
      scalingMode: settings.scalingMode ?? 'fit',
      burnInCaptions: settings.burnInCaptions ?? true,
      burnInTimecode: settings.burnInTimecode,
      watermarkText: settings.watermarkText,
      watermarkOpacity: settings.watermarkOpacity,
    });
    emitProgress({ phase: 'done', progress: 1, currentFrame: 1, totalFrames: 1, message: 'Still frame saved' });
    return res;
  }

  // ── 3. Lossless WAV Audio-Only Export ───────────────────────────────────────
  if (rawFormat === 'wav') {
    emitProgress({ phase: 'audio', progress: 0.25, message: 'Mixing offline stereo audio…' });
    const sampleRate = settings.audioSampleRate ?? 48000;
    const mixed = await renderOfflineAudioMix(project, assets, rangeStart, rangeEnd, settings, signal);
    const buffer = mixed.buffer ?? createSilentAudioBuffer(exportDuration, sampleRate);
    if (!buffer) {
      throw new Error('OfflineAudioContext is not available in this browser for WAV export');
    }
    throwIfAborted(signal);
    emitProgress({ phase: 'muxing', progress: 0.85, message: 'Encoding PCM WAV…' });
    const bitDepth = options?.wavBitDepth ?? 16;
    const blob = encodeAudioBufferToWav(buffer, bitDepth);
    const lufsNote =
      mixed.measuredLufs !== undefined ? ` (${mixed.measuredLufs.toFixed(1)} LUFS)` : '';
    emitProgress({ phase: 'done', progress: 1, message: `WAV audio ready${lufsNote}` });
    return {
      blob,
      filename: `${cleanBase}.wav`,
      mimeType: 'audio/wav',
      measuredLufs: mixed.measuredLufs,
      srtBlob: optionalSrt?.blob,
      srtFilename: optionalSrt?.filename,
    };
  }

  // ── 4. M4A (AAC) Audio-Only Export via Mediabunny ───────────────────────────
  if (rawFormat === 'm4a') {
    emitProgress({ phase: 'audio', progress: 0.25, message: 'Mixing offline stereo audio…' });
    const sampleRate = settings.audioSampleRate ?? 48000;
    const audioBitrate = (settings.audioBitrateKbps ?? 256) * 1000;
    const mixed = await renderOfflineAudioMix(project, assets, rangeStart, rangeEnd, settings, signal);
    const buffer = mixed.buffer ?? createSilentAudioBuffer(exportDuration, sampleRate);
    if (!buffer) {
      throw new Error('OfflineAudioContext is not available in this browser for M4A export');
    }
    throwIfAborted(signal);

    const audioCodec = await selectAudioCodecForContainer('m4a', sampleRate, audioBitrate);
    if (!audioCodec) {
      // Fallback to WAV if AAC WebCodecs encoder is unavailable
      const wavBlob = encodeAudioBufferToWav(buffer, 16);
      emitProgress({ phase: 'done', progress: 1, message: 'AAC unavailable; exported lossless WAV' });
      return {
        blob: wavBlob,
        filename: `${cleanBase}.wav`,
        mimeType: 'audio/wav',
        measuredLufs: mixed.measuredLufs,
      };
    }

    emitProgress({ phase: 'muxing', progress: 0.65, message: 'Encoding AAC M4A…' });
    const target = new BufferTarget();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });
    const audioSource = new AudioBufferSource({
      codec: audioCodec,
      quality: new Quality({ bitrate: audioBitrate }),
    });
    output.addAudioTrack(audioSource);

    try {
      await output.start();
      throwIfAborted(signal);
      await audioSource.add(buffer);
      audioSource.close();
      await output.finalize();
    } catch (err) {
      await output.cancel().catch(() => {});
      throw err;
    }

    if (!target.buffer) {
      throw new Error('Failed to finalize M4A audio buffer');
    }
    const lufsNote =
      mixed.measuredLufs !== undefined ? ` (${mixed.measuredLufs.toFixed(1)} LUFS)` : '';
    emitProgress({ phase: 'done', progress: 1, message: `M4A audio ready${lufsNote}` });
    return {
      blob: new Blob([target.buffer], { type: 'audio/mp4' }),
      filename: `${cleanBase}.m4a`,
      mimeType: 'audio/mp4',
      measuredLufs: mixed.measuredLufs,
      srtBlob: optionalSrt?.blob,
      srtFilename: optionalSrt?.filename,
    };
  }

  // ── 5. Animated GIF89a Export ───────────────────────────────────────────────
  if (rawFormat === 'gif') {
    const maxDim = 720;
    const reqW = Math.max(64, Math.round(settings.width || 640));
    const reqH = Math.max(64, Math.round(settings.height || 360));
    const scale = Math.min(1, maxDim / Math.max(reqW, reqH));
    const gifW = Math.max(32, Math.round(reqW * scale));
    const gifH = Math.max(32, Math.round(reqH * scale));
    const gifFps = clamp(Math.round(settings.fps || 15), 5, 20);
    const totalFrames = Math.min(450, Math.max(1, Math.ceil(exportDuration * gifFps)));

    const rc = createExportRenderContext(
      project,
      gifW,
      gifH,
      settings.scalingMode ?? 'fit',
      settings.burnInCaptions ?? true
    );
    const frames: ImageData[] = [];
    const renderStartWall = performance.now();

    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted(signal);
      const timelineTime = rangeStart + i / gifFps;
      renderExportFrame(rc, assets, timelineTime, gifFps, {
        burnInTimecode: settings.burnInTimecode,
        watermarkText: settings.watermarkText,
        watermarkOpacity: settings.watermarkOpacity,
      });
      frames.push(rc.outCtx.getImageData(0, 0, gifW, gifH));

      if (i % 3 === 0 || i === totalFrames - 1) {
        const elapsedSec = Math.max(0.01, (performance.now() - renderStartWall) / 1000);
        const curFps = (i + 1) / elapsedSec;
        const eta = Math.max(0, (totalFrames - i - 1) / Math.max(0.1, curFps));
        emitProgress({
          phase: 'rendering',
          progress: ((i + 1) / totalFrames) * 0.75,
          currentFrame: i + 1,
          totalFrames,
          etaSeconds: eta,
          message: `Capturing GIF frame ${i + 1}/${totalFrames} (${curFps.toFixed(1)} fps)`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    throwIfAborted(signal);
    emitProgress({
      phase: 'muxing',
      progress: 0.82,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Quantizing palette & LZW encoding GIF89a…',
    });
    await new Promise((r) => setTimeout(r, 0));

    const delayCs = Math.max(2, Math.round(100 / gifFps));
    const blob = encodeFramesToGif(frames, gifW, gifH, delayCs);
    emitProgress({
      phase: 'done',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Animated GIF ready',
    });
    return {
      blob,
      filename: `${cleanBase}.gif`,
      mimeType: 'image/gif',
      srtBlob: optionalSrt?.blob,
      srtFilename: optionalSrt?.filename,
    };
  }

  // ── 6. Video Container Export (MP4 / MOV / WebM) via Mediabunny ─────────────
  const container: 'mp4' | 'mov' | 'webm' =
    rawFormat === 'mov' ? 'mov' : rawFormat === 'webm' ? 'webm' : 'mp4';

  const width = makeEvenDimension(settings.width, project.width || 1920);
  const height = makeEvenDimension(settings.height, project.height || 1080);
  const fps = clamp(Math.round(settings.fps || project.fps || 30), 1, 120);
  const videoBitrateMbps =
    settings.videoBitrateMbps && settings.videoBitrateMbps > 0
      ? settings.videoBitrateMbps
      : resolveDefaultBitrateMbps(width, height, settings.quality);
  const videoBitrate = Math.round(videoBitrateMbps * 1_000_000);
  const audioBitrate = (settings.audioBitrateKbps ?? 192) * 1000;
  const sampleRate = settings.audioSampleRate ?? 48000;

  const rc = createExportRenderContext(
    project,
    width,
    height,
    settings.scalingMode ?? 'fit',
    settings.burnInCaptions ?? true
  );

  const canUseWebCodecs =
    typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoFrame' in window;

  if (canUseWebCodecs) {
    const videoCodecChoice = await selectVideoCodecForContainer(
      container,
      settings.codec,
      width,
      height,
      fps,
      videoBitrate
    );

    if (videoCodecChoice) {
      let measuredLufs: number | undefined;
      let mixedAudio: AudioBuffer | null = null;

      const includeAudio = settings.includeAudio !== false;
      if (includeAudio) {
        emitProgress({ phase: 'audio', progress: 0.05, message: 'Mixing offline stereo audio…' });
        const audioResult = await renderOfflineAudioMix(
          project,
          assets,
          rangeStart,
          rangeEnd,
          settings,
          signal
        );
        mixedAudio = audioResult.buffer;
        measuredLufs = audioResult.measuredLufs;
      }

      throwIfAborted(signal);

      const target = new BufferTarget();
      const formatObj =
        container === 'mov'
          ? new MovOutputFormat({ fastStart: 'in-memory' })
          : container === 'webm'
            ? new WebMOutputFormat()
            : new Mp4OutputFormat({ fastStart: 'in-memory' });

      const output = new Output({ format: formatObj, target });

      const videoSource = new CanvasSource(rc.outCanvas, {
        codec: videoCodecChoice.codec,
        quality: new Quality({
          bitrate: videoBitrate,
          bitrateMode: settings.bitrateMode ?? 'variable',
        }),
        keyFrameInterval: Math.max(0.5, settings.keyframeIntervalSec ?? 2),
        ...(videoCodecChoice.fullCodecString
          ? { fullCodecString: videoCodecChoice.fullCodecString }
          : {}),
      });
      output.addVideoTrack(videoSource, { frameRate: fps });

      let audioSource: AudioBufferSource | null = null;
      if (mixedAudio) {
        const audioCodec = await selectAudioCodecForContainer(container, sampleRate, audioBitrate);
        if (audioCodec) {
          audioSource = new AudioBufferSource({
            codec: audioCodec,
            quality: new Quality({ bitrate: audioBitrate }),
          });
          output.addAudioTrack(audioSource);
        }
      }

      const totalFrames = Math.max(1, Math.ceil(exportDuration * fps));
      const frameDuration = 1 / fps;

      try {
        await output.start();

        // Feed offline mixed audio buffer
        if (audioSource && mixedAudio) {
          throwIfAborted(signal);
          emitProgress({
            phase: 'audio',
            progress: 0.12,
            totalFrames,
            message:
              measuredLufs !== undefined
                ? `Encoding audio (${measuredLufs.toFixed(1)} LUFS)…`
                : 'Encoding audio track…',
          });
          await audioSource.add(mixedAudio);
          audioSource.close();
        }

        // Render & encode video frames with live telemetry
        const renderStartWall = performance.now();
        for (let i = 0; i < totalFrames; i++) {
          throwIfAborted(signal);
          const timelineTime = rangeStart + i / fps;
          renderExportFrame(rc, assets, timelineTime, fps, {
            burnInTimecode: settings.burnInTimecode,
            watermarkText: settings.watermarkText,
            watermarkOpacity: settings.watermarkOpacity,
          });

          await videoSource.add(i / fps, frameDuration);

          if (i % 4 === 0 || i === totalFrames - 1) {
            const elapsedSec = Math.max(0.01, (performance.now() - renderStartWall) / 1000);
            const curFps = (i + 1) / elapsedSec;
            const etaSeconds = Math.max(0, (totalFrames - i - 1) / Math.max(0.1, curFps));
            const pct = 0.14 + ((i + 1) / totalFrames) * 0.8;
            emitProgress({
              phase: 'rendering',
              progress: pct,
              currentFrame: i + 1,
              totalFrames,
              etaSeconds,
              message: `Rendering ${i + 1}/${totalFrames} (${curFps.toFixed(1)} fps)`,
            });
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        throwIfAborted(signal);
        emitProgress({
          phase: 'muxing',
          progress: 0.96,
          currentFrame: totalFrames,
          totalFrames,
          etaSeconds: 0,
          message: `Finalizing ${container.toUpperCase()} container…`,
        });

        videoSource.close();
        await output.finalize();

        if (!target.buffer) {
          throw new Error(`Failed to finalize ${container.toUpperCase()} output buffer`);
        }

        const mimeType =
          container === 'mov'
            ? 'video/quicktime'
            : container === 'webm'
              ? 'video/webm'
              : 'video/mp4';
        const ext = container === 'mov' ? '.mov' : container === 'webm' ? '.webm' : '.mp4';
        const lufsTag =
          measuredLufs !== undefined ? ` · ${measuredLufs.toFixed(1)} LUFS` : '';

        emitProgress({
          phase: 'done',
          progress: 1,
          currentFrame: totalFrames,
          totalFrames,
          etaSeconds: 0,
          message: `Export complete (${width}×${height} @ ${fps}fps${lufsTag})`,
        });

        return {
          blob: new Blob([target.buffer], { type: mimeType }),
          filename: `${cleanBase}${ext}`,
          mimeType,
          measuredLufs,
          srtBlob: optionalSrt?.blob,
          srtFilename: optionalSrt?.filename,
        };
      } catch (err) {
        await output.cancel().catch(() => {});
        if (err instanceof ExportCancelledError || signal?.aborted) {
          emitProgress({ phase: 'error', progress: 0, message: 'Export cancelled' });
          throw new ExportCancelledError();
        }
        // If WebCodecs encoding fails unexpectedly on this platform, fall through to MediaRecorder fallback
      }
    }
  }

  // ── 7. Fallback: Real-time Canvas captureStream + MediaRecorder ─────────────
  throwIfAborted(signal);
  const mimeCandidates =
    container === 'webm'
      ? ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      : ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType =
    mimeCandidates.find(
      (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
    ) || '';

  const stream = rc.outCanvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: videoBitrate,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  const totalFrames = Math.max(1, Math.ceil(exportDuration * fps));
  recorder.start();
  const startWall = performance.now();

  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (signal?.aborted) {
          reject(new ExportCancelledError());
          return;
        }
        const elapsed = (performance.now() - startWall) / 1000;
        if (elapsed >= exportDuration) {
          resolve();
          return;
        }
        const timelineTime = rangeStart + elapsed;
        renderExportFrame(rc, assets, timelineTime, fps, {
          burnInTimecode: settings.burnInTimecode,
          watermarkText: settings.watermarkText,
          watermarkOpacity: settings.watermarkOpacity,
        });
        const curFrame = Math.min(totalFrames, Math.max(1, Math.round(elapsed * fps)));
        emitProgress({
          phase: 'rendering',
          progress: elapsed / exportDuration,
          currentFrame: curFrame,
          totalFrames,
          etaSeconds: Math.max(0, exportDuration - elapsed),
          message: `Recording fallback ${curFrame}/${totalFrames}…`,
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  } catch (err) {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    throw err;
  }

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  const blob = await donePromise;
  const resolvedMime = mimeType || 'video/webm';
  const ext = resolvedMime.includes('mp4') ? '.mp4' : '.webm';

  emitProgress({
    phase: 'done',
    progress: 1,
    currentFrame: totalFrames,
    totalFrames,
    etaSeconds: 0,
    message: 'Export complete',
  });

  return {
    blob,
    filename: `${cleanBase}${ext}`,
    mimeType: resolvedMime,
    srtBlob: optionalSrt?.blob,
    srtFilename: optionalSrt?.filename,
  };
}

/** Alias for `exportTimelineVideo` to support both legacy and Wave 2 callers. */
export const exportProject = exportTimelineVideo;
