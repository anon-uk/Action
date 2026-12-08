import type { MediaAsset, MediaKind } from '../types/editor';
import { uid } from './timecode';

/**
 * Procedural animated scene renderer used both for built-in demo footage
 * (so a veteran FCP editor can test skimming, blading, transitions, color grading,
 * keyframes, and MP4 export immediately) AND for thumbnail generation.
 */
export function drawProceduralScene(
  ctx: CanvasRenderingContext2D,
  sceneId: string,
  t: number,
  w: number,
  h: number
): void {
  ctx.save();
  switch (sceneId) {
    case 'coastal-sunset': {
      // Golden hour Pacific coastline with moving ocean reflections & sun
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
      sky.addColorStop(0, '#13203B');
      sky.addColorStop(0.45, '#6C3B5B');
      sky.addColorStop(0.78, '#D96B43');
      sky.addColorStop(1, '#F6BD60');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h * 0.62);

      // Slow drifting sun
      const sunX = w * (0.64 - t * 0.008);
      const sunY = h * (0.48 + t * 0.004);
      const sunGlow = ctx.createRadialGradient(sunX, sunY, w * 0.02, sunX, sunY, w * 0.26);
      sunGlow.addColorStop(0, 'rgba(255, 245, 210, 0.95)');
      sunGlow.addColorStop(0.25, 'rgba(255, 190, 105, 0.55)');
      sunGlow.addColorStop(1, 'rgba(255, 120, 60, 0)');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(0, 0, w, h);

      // Distant coastal headland silhouette
      ctx.fillStyle = '#1B1C2E';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.62);
      ctx.lineTo(0, h * 0.48);
      ctx.quadraticCurveTo(w * 0.14, h * 0.42, w * 0.28, h * 0.54);
      ctx.quadraticCurveTo(w * 0.36, h * 0.58, w * 0.44, h * 0.62);
      ctx.closePath();
      ctx.fill();

      // Ocean
      const sea = ctx.createLinearGradient(0, h * 0.62, 0, h);
      sea.addColorStop(0, '#2B2B45');
      sea.addColorStop(0.4, '#1B2840');
      sea.addColorStop(1, '#0C1524');
      ctx.fillStyle = sea;
      ctx.fillRect(0, h * 0.62, w, h * 0.38);

      // Shimmering waves
      for (let i = 0; i < 24; i++) {
        const ratio = i / 24;
        const y = h * (0.63 + ratio * 0.35);
        const waveW = w * (0.08 + ratio * 0.22);
        const offset = Math.sin(t * 2.2 + i * 0.9) * w * 0.03;
        ctx.fillStyle = `rgba(255, 196, 118, ${0.42 - ratio * 0.26})`;
        ctx.fillRect(sunX - waveW / 2 + offset, y, waveW, Math.max(1.5, h * 0.004 * (1 + ratio)));
      }
      break;
    }

    case 'city-night-hyperlapse': {
      // Moody neon twilight skyline with moving traffic light trails
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#070B14');
      bg.addColorStop(0.55, '#101C33');
      bg.addColorStop(1, '#090D16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Skyline buildings
      const buildings = [
        [0.02, 0.42, 0.09],
        [0.12, 0.28, 0.1],
        [0.23, 0.35, 0.08],
        [0.33, 0.18, 0.11],
        [0.46, 0.32, 0.09],
        [0.57, 0.22, 0.12],
        [0.71, 0.36, 0.1],
        [0.83, 0.26, 0.14],
      ];
      buildings.forEach(([bx, by, bw], idx) => {
        const px = bx * w;
        const py = by * h;
        const pw = bw * w;
        const ph = h * 0.72 - py;
        ctx.fillStyle = idx % 2 === 0 ? '#111827' : '#162033';
        ctx.fillRect(px, py, pw, ph);

        // Lit office windows
        ctx.fillStyle = 'rgba(248, 210, 125, 0.55)';
        const cols = 4;
        const rows = 8;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const hash = Math.sin((idx + 1) * 19 + r * 7 + c * 13);
            if (hash > 0.1) {
              ctx.fillRect(
                px + pw * (0.14 + c * 0.2),
                py + ph * (0.08 + r * 0.11),
                pw * 0.12,
                ph * 0.045
              );
            }
          }
        }
      });

      // Highway deck
      ctx.fillStyle = '#0A0D14';
      ctx.fillRect(0, h * 0.72, w, h * 0.28);

      // Animated light streaks (red tail lights & warm headlights)
      for (let i = 0; i < 14; i++) {
        const speed = 0.28 + (i % 5) * 0.12;
        const dir = i % 2 === 0 ? 1 : -1;
        const raw = ((t * speed * dir + i * 0.23) % 1 + 1) % 1;
        const x = raw * (w * 1.3) - w * 0.15;
        const y = h * (0.76 + (i % 6) * 0.036);
        const len = w * (0.12 + (i % 3) * 0.07);
        const grad = ctx.createLinearGradient(x, y, x + len, y);
        if (dir > 0) {
          grad.addColorStop(0, 'rgba(255, 65, 85, 0)');
          grad.addColorStop(1, 'rgba(255, 75, 95, 0.92)');
        } else {
          grad.addColorStop(0, 'rgba(255, 240, 195, 0.92)');
          grad.addColorStop(1, 'rgba(130, 210, 255, 0)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, len, Math.max(2, h * 0.007));
      }
      break;
    }

    case 'forest-drone': {
      // Misty Pacific Northwest alpine ridge with slow drone push-in
      const scale = 1 + t * 0.025;
      ctx.translate(w / 2, h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#4B6578');
      sky.addColorStop(0.5, '#8FA8B5');
      sky.addColorStop(1, '#DCE5E8');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Layered misty mountain ridges
      const ridges = [
        { y: 0.44, amp: 0.11, color: '#39515E', freq: 2.1, phase: 0.4 },
        { y: 0.56, amp: 0.09, color: '#273E47', freq: 2.8, phase: 1.9 },
        { y: 0.68, amp: 0.08, color: '#182C32', freq: 3.4, phase: 3.1 },
        { y: 0.8, amp: 0.06, color: '#0E1E22', freq: 4.5, phase: 0.8 },
      ];
      ridges.forEach((r) => {
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(8, w / 60)) {
          const nx = x / w;
          const y =
            h * r.y -
            Math.sin(nx * Math.PI * r.freq + r.phase) * h * r.amp -
            Math.cos(nx * Math.PI * r.freq * 2.1) * h * r.amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      });

      // Drifting fog band
      const fogX = ((t * 18) % (w * 0.4)) - w * 0.2;
      const fog = ctx.createLinearGradient(fogX, h * 0.52, fogX, h * 0.78);
      fog.addColorStop(0, 'rgba(225, 238, 242, 0)');
      fog.addColorStop(0.5, 'rgba(225, 238, 242, 0.32)');
      fog.addColorStop(1, 'rgba(225, 238, 242, 0)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, h * 0.5, w, h * 0.32);
      break;
    }

    case 'studio-broll': {
      // Warm cinema camera lens / studio bokeh macro B-roll
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.05, w * 0.5, h * 0.5, w * 0.72);
      bg.addColorStop(0, '#2C221E');
      bg.addColorStop(0.55, '#171419');
      bg.addColorStop(1, '#09090C');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Floating warm bokeh orbs
      for (let i = 0; i < 16; i++) {
        const bx = w * (0.1 + ((i * 0.17 + Math.sin(t * 0.5 + i) * 0.04) % 0.85));
        const by = h * (0.15 + ((i * 0.23 + Math.cos(t * 0.4 + i * 1.4) * 0.05) % 0.72));
        const br = w * (0.025 + (i % 4) * 0.018);
        const orb = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        const warm = i % 3 === 0 ? '255, 185, 85' : i % 3 === 1 ? '90, 175, 255' : '255, 115, 95';
        orb.addColorStop(0, `rgba(${warm}, 0.55)`);
        orb.addColorStop(0.7, `rgba(${warm}, 0.16)`);
        orb.addColorStop(1, `rgba(${warm}, 0)`);
        ctx.fillStyle = orb;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotating cinema lens aperture ring graphic in center
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(t * 0.22);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = Math.max(1.5, w * 0.0025);
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.24, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 196, 61, 0.65)';
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.28, -0.4, 1.4);
      ctx.stroke();
      break;
    }

    case 'desert-road': {
      // Sun-drenched Mojave highway tracking shot
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.54);
      sky.addColorStop(0, '#1B4965');
      sky.addColorStop(0.65, '#62B6CB');
      sky.addColorStop(1, '#F3D5B5');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h * 0.54);

      // Desert floor
      const sand = ctx.createLinearGradient(0, h * 0.54, 0, h);
      sand.addColorStop(0, '#C68B59');
      sand.addColorStop(1, '#8C532B');
      ctx.fillStyle = sand;
      ctx.fillRect(0, h * 0.54, w, h * 0.46);

      // Red rock mesas
      ctx.fillStyle = '#9D4E35';
      ctx.beginPath();
      ctx.moveTo(w * 0.08, h * 0.54);
      ctx.lineTo(w * 0.14, h * 0.38);
      ctx.lineTo(w * 0.28, h * 0.38);
      ctx.lineTo(w * 0.34, h * 0.54);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#7F3D29';
      ctx.beginPath();
      ctx.moveTo(w * 0.68, h * 0.54);
      ctx.lineTo(w * 0.74, h * 0.42);
      ctx.lineTo(w * 0.88, h * 0.42);
      ctx.lineTo(w * 0.94, h * 0.54);
      ctx.closePath();
      ctx.fill();

      // Perspective asphalt road
      ctx.fillStyle = '#25262B';
      ctx.beginPath();
      ctx.moveTo(w * 0.485, h * 0.54);
      ctx.lineTo(w * 0.515, h * 0.54);
      ctx.lineTo(w * 0.76, h);
      ctx.lineTo(w * 0.24, h);
      ctx.closePath();
      ctx.fill();

      // Animated yellow center highway dashes
      ctx.fillStyle = '#F5C43D';
      for (let i = 0; i < 8; i++) {
        const p = ((t * 1.4 + i / 8) % 1);
        const p2 = Math.min(1, p + 0.06);
        const y1 = h * (0.54 + Math.pow(p, 2.1) * 0.46);
        const y2 = h * (0.54 + Math.pow(p2, 2.1) * 0.46);
        const dashW = Math.max(1.5, w * 0.004 * (0.5 + p * 3.5));
        ctx.fillRect(w * 0.5 - dashW / 2, y1, dashW, Math.max(2, y2 - y1));
      }
      break;
    }

    default: {
      ctx.fillStyle = '#18181B';
      ctx.fillRect(0, 0, w, h);
    }
  }
  ctx.restore();
}

/**
 * Generates filmstrip thumbnails for a procedural video scene
 */
export function generateProceduralThumbnails(sceneId: string, duration: number, count = 6): string[] {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const thumbs: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? (i / (count - 1)) * duration : 0;
    ctx.clearRect(0, 0, 160, 90);
    drawProceduralScene(ctx, sceneId, t, 160, 90);
    thumbs.push(canvas.toDataURL('image/jpeg', 0.72));
  }
  return thumbs;
}

/**
 * Generates a real playable WAV Blob URL using harmonic ambient synthesis
 * so demo audio tracks actually play through WebAudio & drive live VU meters!
 */
export function generateSynthAudioWavUrl(
  durationSeconds: number,
  style: 'ambient-pad' | 'documentary-pulse'
): { url: string; waveform: number[] } {
  const sampleRate = 22050;
  const numSamples = Math.floor(durationSeconds * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const chords =
    style === 'ambient-pad'
      ? [
          [130.81, 196.0, 246.94, 329.63], // Cmaj7
          [110.0, 164.81, 220.0, 261.63], // Am7
          [87.31, 130.81, 174.61, 220.0], // Fmaj7
          [98.0, 146.83, 196.0, 246.94], // G6
        ]
      : [
          [146.83, 220.0, 293.66, 349.23], // Dm7
          [116.54, 174.61, 233.08, 293.66], // Bbmaj7
          [130.81, 196.0, 261.63, 329.63], // C
          [110.0, 164.81, 220.0, 277.18], // A7
        ];

  const waveformBins = 480;
  const binSize = Math.max(1, Math.floor(numSamples / waveformBins));
  const waveform: number[] = new Array(waveformBins).fill(0);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / 4) % chords.length;
    const freqs = chords[chordIdx];

    let sample = 0;
    for (let f = 0; f < freqs.length; f++) {
      sample += Math.sin(2 * Math.PI * freqs[f] * t) * (0.18 / (f * 0.4 + 1));
    }

    if (style === 'documentary-pulse') {
      const beat = (t * 2) % 1;
      const pulse = Math.exp(-beat * 6) * 0.25;
      sample += Math.sin(2 * Math.PI * (freqs[0] * 0.5) * t) * pulse;
    } else {
      sample *= 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.25 * t);
    }

    // Smooth fade in/out at clip edges
    const env = Math.min(1, t / 0.8, (durationSeconds - t) / 1.0);
    const val = Math.max(-0.95, Math.min(0.95, sample * env * 0.55));
    view.setInt16(44 + i * 2, Math.floor(val * 32767), true);

    const bin = Math.min(waveformBins - 1, Math.floor(i / binSize));
    waveform[bin] = Math.max(waveform[bin], Math.abs(val));
  }

  // Normalize waveform with realistic transient variation for crisp FCP visual detail
  const maxPeak = Math.max(0.1, ...waveform);
  const normWaveform = waveform.map((v, idx) => {
    const base = v / maxPeak;
    const micro = 0.78 + 0.22 * Math.abs(Math.sin(idx * 0.83) * Math.cos(idx * 0.29));
    return Math.min(1, base * micro);
  });

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return { url: URL.createObjectURL(blob), waveform: normWaveform };
}

export const DEMO_ASSET_IDS = new Set([
  'asset_coastal_sunset',
  'asset_forest_drone',
  'asset_desert_road',
  'asset_city_night',
  'asset_studio_broll',
  'asset_score_ambient',
  'asset_score_pulse',
]);

export function isDemoAsset(asset: MediaAsset): boolean {
  return Boolean(asset.proceduralId) || DEMO_ASSET_IDS.has(asset.id);
}

export function createDemoAssets(eventId: string): MediaAsset[] {
  const synth1 = generateSynthAudioWavUrl(22, 'ambient-pad');
  const synth2 = generateSynthAudioWavUrl(16, 'documentary-pulse');

  const fakeWave = (seed: number, len = 360) =>
    Array.from({ length: len }, (_, i) => {
      const phrase = 0.45 + 0.55 * Math.abs(Math.sin(i * 0.045 + seed));
      const detail = Math.abs(Math.sin(i * 0.67 + seed * 3) * Math.cos(i * 0.23 + seed));
      const transient = (i % 19 === 0) ? 0.24 : 0;
      return Math.min(1, 0.08 + phrase * detail * 0.78 + transient);
    });

  return [
    {
      id: 'asset_coastal_sunset',
      eventId,
      name: 'A001_C014_CoastalSunset.mov',
      kind: 'video',
      duration: 8.0,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      rating: 'favorite',
      keywords: ['Coastline', 'Golden Hour'],
      proceduralId: 'coastal-sunset',
      thumbnails: generateProceduralThumbnails('coastal-sunset', 8.0, 6),
      waveform: fakeWave(1.2),
      notes: 'Sony FX6 24-70mm f/2.8 — Big Sur overlook',
      createdAt: Date.now() - 500000,
    },
    {
      id: 'asset_forest_drone',
      eventId,
      name: 'A002_C008_AlpineDrone.mov',
      kind: 'video',
      duration: 7.0,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: false,
      rating: 'favorite',
      keywords: ['Aerial', 'Nature'],
      proceduralId: 'forest-drone',
      thumbnails: generateProceduralThumbnails('forest-drone', 7.0, 6),
      waveform: [],
      notes: 'Mavic 3 Cine ProRes 422 HQ — misty ridge push',
      createdAt: Date.now() - 420000,
    },
    {
      id: 'asset_desert_road',
      eventId,
      name: 'A003_C021_MojaveHighway.mov',
      kind: 'video',
      duration: 6.5,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      rating: 'none',
      keywords: ['Travel', 'Golden Hour'],
      proceduralId: 'desert-road',
      thumbnails: generateProceduralThumbnails('desert-road', 6.5, 6),
      waveform: fakeWave(2.6),
      notes: 'Car mount gimbal tracking shot',
      createdAt: Date.now() - 360000,
    },
    {
      id: 'asset_city_night',
      eventId,
      name: 'B001_C004_DowntownHyperlapse.mov',
      kind: 'video',
      duration: 7.5,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      rating: 'none',
      keywords: ['City', 'Night'],
      proceduralId: 'city-night-hyperlapse',
      thumbnails: generateProceduralThumbnails('city-night-hyperlapse', 7.5, 6),
      waveform: fakeWave(4.1),
      notes: 'Long-exposure twilight timelapse',
      createdAt: Date.now() - 300000,
    },
    {
      id: 'asset_studio_broll',
      eventId,
      name: 'B002_C019_LensBokehMacro.mov',
      kind: 'video',
      duration: 6.0,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: false,
      rating: 'favorite',
      keywords: ['B-Roll', 'Studio'],
      proceduralId: 'studio-broll',
      thumbnails: generateProceduralThumbnails('studio-broll', 6.0, 6),
      waveform: [],
      notes: '85mm macro B-roll cutaway',
      createdAt: Date.now() - 240000,
    },
    {
      id: 'asset_score_ambient',
      eventId,
      name: 'Score_HorizonPad_48kHz.wav',
      kind: 'audio',
      duration: 22.0,
      width: 0,
      height: 0,
      fps: 30,
      hasAudio: true,
      rating: 'favorite',
      keywords: ['Music', 'Score'],
      srcUrl: synth1.url,
      thumbnails: [],
      waveform: synth1.waveform,
      notes: 'Original ambient cinema bed',
      createdAt: Date.now() - 180000,
    },
    {
      id: 'asset_score_pulse',
      eventId,
      name: 'Score_DocumentaryPulse_48kHz.wav',
      kind: 'audio',
      duration: 16.0,
      width: 0,
      height: 0,
      fps: 30,
      hasAudio: true,
      rating: 'none',
      keywords: ['Music', 'Score'],
      srcUrl: synth2.url,
      thumbnails: [],
      waveform: synth2.waveform,
      notes: 'Rhythmic underscore cue',
      createdAt: Date.now() - 120000,
    },
  ];
}

import { tryDecodeAnimatedImage } from '../engine/animatedImageCache';
import { saveMediaBlob } from '../engine/mediaStore';

/**
 * Imports a real local video, animated GIF, audio, or image File into a MediaAsset
 * with real filmstrip thumbnails, extracted audio waveform, and IndexedDB persistence.
 */
export async function importLocalFile(file: File, eventId: string): Promise<MediaAsset> {
  const id = uid('asset');
  const url = URL.createObjectURL(file);
  const mime = file.type || '';
  const name = file.name;
  // Persist original blob in IndexedDB so local media survives page reloads
  void saveMediaBlob(id, file, { name, type: mime });
  let kind: MediaKind = 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|oga|opus|aac|flac|weba|aiff?)$/i.test(name)) {
    kind = 'audio';
  } else if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp|svg|ico)$/i.test(name)) {
    kind = 'image';
  }

  if (kind === 'image') {
    // Check if animated GIF / WebP via ImageDecoder
    const anim = await tryDecodeAnimatedImage(id, file);
    if (anim) {
      const thumbs: string[] = [];
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d');
      const sampleCount = Math.min(6, anim.frames.length);
      for (let i = 0; i < sampleCount; i++) {
        const frame = anim.frames[Math.floor((i / sampleCount) * anim.frames.length)];
        if (ctx) {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, 160, 90);
          const ratio = Math.min(160 / frame.bitmap.width, 90 / frame.bitmap.height);
          const dw = frame.bitmap.width * ratio;
          const dh = frame.bitmap.height * ratio;
          ctx.drawImage(frame.bitmap, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
          thumbs.push(canvas.toDataURL('image/jpeg', 0.74));
        }
      }
      return {
        id,
        eventId,
        name,
        kind: 'image',
        duration: Math.max(2.0, anim.totalDuration),
        width: anim.width,
        height: anim.height,
        fps: 30,
        hasAudio: false,
        rating: 'none',
        keywords: ['Imported', 'GIF'],
        srcUrl: url,
        thumbnails: thumbs,
        waveform: [],
        persisted: true,
        createdAt: Date.now(),
      };
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 160, 90);
      const ratio = Math.min(160 / img.width, 90 / img.height);
      const dw = img.width * ratio;
      const dh = img.height * ratio;
      ctx.drawImage(img, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
    }
    const thumb = canvas.toDataURL('image/jpeg', 0.78);
    return {
      id,
      eventId,
      name,
      kind: 'image',
      duration: 5.0,
      width: img.naturalWidth || 1920,
      height: img.naturalHeight || 1080,
      fps: 30,
      hasAudio: false,
      rating: 'none',
      keywords: ['Imported', 'Image'],
      srcUrl: url,
      thumbnails: [thumb, thumb, thumb, thumb],
      waveform: [],
      persisted: true,
      createdAt: Date.now(),
    };
  }

  if (kind === 'audio') {
    const audioEl = document.createElement('audio');
    audioEl.src = url;
    audioEl.preload = 'metadata';
    const duration = await new Promise<number>((resolve) => {
      audioEl.onloadedmetadata = () =>
        resolve(Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 10);
      audioEl.onerror = () => resolve(10);
    });

    // Decode waveform peaks via AudioContext if possible
    let waveform: number[] = Array.from({ length: 80 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.45)) * 0.65);
    try {
      const ab = await file.arrayBuffer();
      const actx = new AudioContext();
      const decoded = await actx.decodeAudioData(ab);
      const ch = decoded.getChannelData(0);
      const bins = 480;
      const step = Math.max(1, Math.floor(ch.length / bins));
      const peaks: number[] = [];
      for (let b = 0; b < bins; b++) {
        let max = 0;
        for (let i = 0; i < step; i += 8) {
          const v = Math.abs(ch[b * step + i] || 0);
          if (v > max) max = v;
        }
        peaks.push(max);
      }
      const norm = Math.max(0.05, ...peaks);
      waveform = peaks.map((p) => Math.min(1, p / norm));
      await actx.close();
    } catch {
      // Fallback waveform already populated
    }

    return {
      id,
      eventId,
      name,
      kind: 'audio',
      duration,
      width: 0,
      height: 0,
      fps: 30,
      hasAudio: true,
      rating: 'none',
      keywords: ['Imported', 'Audio'],
      srcUrl: url,
      thumbnails: [],
      waveform,
      persisted: true,
      createdAt: Date.now(),
    };
  }

  // Video file
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const meta = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
    video.onloadedmetadata = () => {
      resolve({
        duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
      });
    };
    video.onerror = () => resolve({ duration: 5, width: 1920, height: 1080 });
  });

  // Extract 6 filmstrip thumbnails
  const thumbs: string[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d');
  const thumbCount = 6;
  for (let i = 0; i < thumbCount; i++) {
    const targetTime = Math.min(meta.duration - 0.05, (i / thumbCount) * meta.duration);
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        if (ctx) {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, 160, 90);
          const ratio = Math.min(160 / (video.videoWidth || 160), 90 / (video.videoHeight || 90));
          const dw = (video.videoWidth || 160) * ratio;
          const dh = (video.videoHeight || 90) * ratio;
          ctx.drawImage(video, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
          thumbs.push(canvas.toDataURL('image/jpeg', 0.7));
        }
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      try {
        video.currentTime = Math.max(0, targetTime);
      } catch {
        resolve();
      }
      setTimeout(resolve, 600);
    });
  }

  return {
    id,
    eventId,
    name,
    kind: 'video',
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    fps: 30,
    hasAudio: true,
    rating: 'none',
    keywords: ['Imported'],
    srcUrl: url,
    thumbnails: thumbs,
    waveform: Array.from({ length: 64 }, (_, i) => 0.2 + Math.abs(Math.sin(i * 0.5)) * 0.6),
    persisted: true,
    createdAt: Date.now(),
  };
}
