export type ExportPresetId =
  | 'youtube-4k'
  | 'youtube-1080'
  | 'reels-vertical'
  | 'square-1x1'
  | 'master-archive'
  | 'web-proxy'
  | 'audio-wav'
  | 'audio-m4a'
  | 'still-png'
  | 'gif-loop'
  | 'custom';

export type ExportPresetCategory = 'video' | 'social' | 'master' | 'audio' | 'image';

export type ExportFormat = 'mp4' | 'webm' | 'wav' | 'm4a' | 'png' | 'jpeg' | 'webp' | 'gif';

export type ExportVideoCodec = 'h264' | 'vp9' | 'av1' | 'none';

export type ExportBitrateMode = 'variable' | 'constant';

export type ExportScalingMode = 'fit' | 'fill' | 'stretch';

export type ExportLoudnessTarget = 'none' | 'web-14' | 'ebu-23' | 'atsc-24';

export type ExportStillFormat = 'png' | 'jpeg' | 'webp' | 'none';

export interface ExportPreset {
  id: ExportPresetId;
  label: string;
  category: ExportPresetCategory;
  badge: string;
  description: string;
  format: ExportFormat;
  codec: ExportVideoCodec;
  width: number;
  height: number;
  fps: number;
  videoBitrateMbps: number;
  bitrateMode: ExportBitrateMode;
  keyframeIntervalSec: number;
  scalingMode: ExportScalingMode;
  includeAudio: boolean;
  audioSampleRate: 44100 | 48000;
  audioBitrateKbps: number;
  loudnessTarget: ExportLoudnessTarget;
  stillFormat: ExportStillFormat;
}

export interface WebCodecsSupport {
  h264: boolean;
  vp9: boolean;
  av1: boolean;
  aac: boolean;
  opus: boolean;
  hardwareAccel: boolean;
}

export interface EstimateFileSizeOptions {
  durationSec: number;
  format: ExportFormat;
  videoBitrateMbps?: number;
  includeAudio?: boolean;
  audioBitrateKbps?: number;
  audioSampleRate?: number;
  audioBitDepth?: 16 | 24;
  width?: number;
  height?: number;
  fps?: number;
}

export const LOUDNESS_TARGET_LUFS: Record<ExportLoudnessTarget, number | null> = {
  none: null,
  'web-14': -14,
  'ebu-23': -23,
  'atsc-24': -24,
};

export const EXPORT_PRESETS: ExportPreset[] = [
  {
    id: 'youtube-4k',
    label: 'YouTube 4K UHD',
    category: 'video',
    badge: '4K · MP4',
    description: 'Ultra HD 2160p H.264 master tuned for YouTube & Vimeo streaming.',
    format: 'mp4',
    codec: 'h264',
    width: 3840,
    height: 2160,
    fps: 30,
    videoBitrateMbps: 35,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 320,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'youtube-1080',
    label: 'YouTube 1080p HD',
    category: 'video',
    badge: '1080p · MP4',
    description: 'Crisp Full HD H.264 delivery with -14 LUFS streaming loudness.',
    format: 'mp4',
    codec: 'h264',
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitrateMbps: 12,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 192,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'reels-vertical',
    label: 'Reels / Shorts / TikTok',
    category: 'social',
    badge: '9:16 · 60fps',
    description: 'Vertical 1080×1920 social delivery with fill-crop framing.',
    format: 'mp4',
    codec: 'h264',
    width: 1080,
    height: 1920,
    fps: 60,
    videoBitrateMbps: 14,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fill',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 192,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'square-1x1',
    label: 'Square Social 1:1',
    category: 'social',
    badge: '1:1 · MP4',
    description: '1080×1080 square feed format for Instagram, LinkedIn, and X.',
    format: 'mp4',
    codec: 'h264',
    width: 1080,
    height: 1080,
    fps: 30,
    videoBitrateMbps: 10,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fill',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 192,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'master-archive',
    label: 'Master Archive',
    category: 'master',
    badge: 'Master · CBR',
    description: 'High-bitrate broadcast/archival H.264 master with EBU R128 loudness.',
    format: 'mp4',
    codec: 'h264',
    width: 1920,
    height: 1080,
    fps: 60,
    videoBitrateMbps: 50,
    bitrateMode: 'constant',
    keyframeIntervalSec: 1,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 320,
    loudnessTarget: 'ebu-23',
    stillFormat: 'none',
  },
  {
    id: 'web-proxy',
    label: 'Web Review Proxy',
    category: 'video',
    badge: '720p · Fast',
    description: 'Lightweight 720p H.264 review copy for fast client sharing.',
    format: 'mp4',
    codec: 'h264',
    width: 1280,
    height: 720,
    fps: 30,
    videoBitrateMbps: 5,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 128,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'audio-wav',
    label: 'Audio Master (WAV)',
    category: 'audio',
    badge: 'PCM · 48kHz',
    description: 'Uncompressed stereo 48 kHz PCM WAV audio mixdown.',
    format: 'wav',
    codec: 'none',
    width: 0,
    height: 0,
    fps: 0,
    videoBitrateMbps: 0,
    bitrateMode: 'constant',
    keyframeIntervalSec: 0,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 1536,
    loudnessTarget: 'ebu-23',
    stillFormat: 'none',
  },
  {
    id: 'audio-m4a',
    label: 'Podcast / Audio (M4A)',
    category: 'audio',
    badge: 'AAC · 256k',
    description: 'Compact AAC stereo audio in an M4A container normalized to -14 LUFS.',
    format: 'm4a',
    codec: 'none',
    width: 0,
    height: 0,
    fps: 0,
    videoBitrateMbps: 0,
    bitrateMode: 'variable',
    keyframeIntervalSec: 0,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 256,
    loudnessTarget: 'web-14',
    stillFormat: 'none',
  },
  {
    id: 'still-png',
    label: 'Current Frame (PNG)',
    category: 'image',
    badge: 'Still · PNG',
    description: 'Lossless PNG snapshot of the current playhead frame.',
    format: 'png',
    codec: 'none',
    width: 1920,
    height: 1080,
    fps: 0,
    videoBitrateMbps: 0,
    bitrateMode: 'variable',
    keyframeIntervalSec: 0,
    scalingMode: 'fit',
    includeAudio: false,
    audioSampleRate: 48000,
    audioBitrateKbps: 0,
    loudnessTarget: 'none',
    stillFormat: 'png',
  },
  {
    id: 'gif-loop',
    label: 'Animated GIF Loop',
    category: 'image',
    badge: 'GIF · 15fps',
    description: '256-color looping GIF89a animation optimized for web embeds.',
    format: 'gif',
    codec: 'none',
    width: 640,
    height: 360,
    fps: 15,
    videoBitrateMbps: 0,
    bitrateMode: 'variable',
    keyframeIntervalSec: 0,
    scalingMode: 'fit',
    includeAudio: false,
    audioSampleRate: 48000,
    audioBitrateKbps: 0,
    loudnessTarget: 'none',
    stillFormat: 'none',
  },
  {
    id: 'custom',
    label: 'Custom Settings',
    category: 'video',
    badge: 'Custom',
    description: 'Full manual control over container, codec, resolution, bitrate, and audio.',
    format: 'mp4',
    codec: 'h264',
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitrateMbps: 16,
    bitrateMode: 'variable',
    keyframeIntervalSec: 2,
    scalingMode: 'fit',
    includeAudio: true,
    audioSampleRate: 48000,
    audioBitrateKbps: 192,
    loudnessTarget: 'none',
    stillFormat: 'none',
  },
];

export function getExportPreset(id: ExportPresetId): ExportPreset {
  return EXPORT_PRESETS.find((preset) => preset.id === id) ?? EXPORT_PRESETS[1];
}

interface AvcLevelSpec {
  hex: string;
  maxFs: number;
  maxMbps: number;
}

// ITU-T H.264 Table A-1 level limits (up to Level 5.2)
const AVC_LEVELS: readonly AvcLevelSpec[] = [
  { hex: '1e', maxFs: 1620, maxMbps: 40500 },      // Level 3.0 (SD 480p30)
  { hex: '1f', maxFs: 3600, maxMbps: 108000 },     // Level 3.1 (720p30)
  { hex: '20', maxFs: 5120, maxMbps: 216000 },     // Level 3.2 (720p60)
  { hex: '28', maxFs: 8192, maxMbps: 245760 },     // Level 4.0 (1080p30)
  { hex: '2a', maxFs: 8704, maxMbps: 522240 },     // Level 4.2 (1080p60)
  { hex: '32', maxFs: 22080, maxMbps: 589824 },    // Level 5.0
  { hex: '33', maxFs: 36864, maxMbps: 983040 },    // Level 5.1 (4K30)
  { hex: '34', maxFs: 36864, maxMbps: 2073600 },   // Level 5.2 (4K60)
];

const AVC_PROFILE_PREFIX: Record<'high' | 'main' | 'baseline', string> = {
  baseline: '4200',
  main: '4d00',
  high: '6400',
};

/**
 * Computes a valid RFC 6381 / WebCodecs AVC codec string (e.g. `avc1.640034` for 4K60,
 * `avc1.640033` for 4K30, `avc1.64002a` for 1080p60, `avc1.640028` for 1080p30,
 * `avc1.4d001f` for 720p30) up to AVC Level 5.2.
 */
export function getAvcCodecString(
  profile: 'high' | 'main' | 'baseline',
  width: number,
  height: number,
  fps: number,
): string {
  const safeW = Math.max(16, Math.round(width));
  const safeH = Math.max(16, Math.round(height));
  const safeFps = Math.max(1, fps);

  const macroblocksPerFrame = Math.ceil(safeW / 16) * Math.ceil(safeH / 16);
  const macroblocksPerSecond = macroblocksPerFrame * safeFps;

  let levelHex = '34';
  for (const level of AVC_LEVELS) {
    if (macroblocksPerFrame <= level.maxFs && macroblocksPerSecond <= level.maxMbps) {
      levelHex = level.hex;
      break;
    }
  }

  return `avc1.${AVC_PROFILE_PREFIX[profile]}${levelHex}`;
}

async function isVideoConfigSupported(config: VideoEncoderConfig): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const result = await VideoEncoder.isConfigSupported(config);
    return Boolean(result?.supported);
  } catch {
    return false;
  }
}

async function isAudioConfigSupported(config: AudioEncoderConfig): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const result = await AudioEncoder.isConfigSupported(config);
    return Boolean(result?.supported);
  } catch {
    return false;
  }
}

/**
 * Probes browser WebCodecs video & audio encoder support for a target resolution and frame rate.
 */
export async function probeWebCodecsSupport(
  width: number,
  height: number,
  fps: number,
): Promise<WebCodecsSupport> {
  const safeW = Math.max(16, Math.round(width / 2) * 2);
  const safeH = Math.max(16, Math.round(height / 2) * 2);
  const safeFps = Math.max(1, Math.round(fps));
  const bitrate = safeW * safeH > 1920 * 1080 ? 25_000_000 : 8_000_000;

  const h264High = getAvcCodecString('high', safeW, safeH, safeFps);
  const h264Main = getAvcCodecString('main', safeW, safeH, safeFps);
  const vp9Codec = safeW * safeH > 1920 * 1080 ? 'vp09.00.51.08' : 'vp09.00.41.08';
  const av1Codec = safeW * safeH > 1920 * 1080 ? 'av01.0.12M.08' : 'av01.0.08M.08';

  const [h264HighOk, h264MainOk, vp9Ok, av1Ok, hwH264Ok, hwVp9Ok, aacOk, opusOk] =
    await Promise.all([
      isVideoConfigSupported({
        codec: h264High,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
      }),
      isVideoConfigSupported({
        codec: h264Main,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
      }),
      isVideoConfigSupported({
        codec: vp9Codec,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
      }),
      isVideoConfigSupported({
        codec: av1Codec,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
      }),
      isVideoConfigSupported({
        codec: h264High,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
        hardwareAcceleration: 'prefer-hardware',
      }),
      isVideoConfigSupported({
        codec: vp9Codec,
        width: safeW,
        height: safeH,
        framerate: safeFps,
        bitrate,
        hardwareAcceleration: 'prefer-hardware',
      }),
      isAudioConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 192_000,
      }),
      isAudioConfigSupported({
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 192_000,
      }),
    ]);

  return {
    h264: h264HighOk || h264MainOk,
    vp9: vp9Ok,
    av1: av1Ok,
    aac: aacOk,
    opus: opusOk,
    hardwareAccel: hwH264Ok || hwVp9Ok,
  };
}

function formatHumanBytes(bytes: number): string {
  const safeBytes = Math.max(0, bytes);
  if (safeBytes < 1024) {
    return `~${Math.round(safeBytes)} B`;
  }
  const kb = safeBytes / 1024;
  if (kb < 1024) {
    return `~${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `~${mb.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  return `~${gb.toFixed(2)} GB`;
}

/**
 * Estimates the output file size for video, audio, still image, or GIF exports.
 * Returns a human-readable string such as `~24.8 MB`.
 */
export function estimateExportFileSize(opts: EstimateFileSizeOptions): string {
  const durationSec = Math.max(0, opts.durationSec);
  const width = Math.max(1, opts.width ?? 1920);
  const height = Math.max(1, opts.height ?? 1080);
  const fps = Math.max(1, opts.fps ?? 30);

  if (opts.format === 'png') {
    return formatHumanBytes(width * height * 1.2);
  }
  if (opts.format === 'jpeg') {
    return formatHumanBytes(width * height * 0.25);
  }
  if (opts.format === 'webp') {
    return formatHumanBytes(width * height * 0.18);
  }
  if (opts.format === 'gif') {
    const frames = Math.max(1, Math.round(durationSec * fps));
    return formatHumanBytes(frames * width * height * 0.22 + 800);
  }
  if (opts.format === 'wav') {
    const sampleRate = opts.audioSampleRate ?? 48000;
    const bytesPerSample = (opts.audioBitDepth ?? 16) / 8;
    const channels = 2;
    return formatHumanBytes(durationSec * sampleRate * channels * bytesPerSample + 44);
  }
  if (opts.format === 'm4a') {
    const audioBps = (opts.audioBitrateKbps ?? 256) * 1000;
    return formatHumanBytes((durationSec * audioBps) / 8 * 1.02);
  }

  // Video containers (mp4 / webm)
  const videoBps = Math.max(0, opts.videoBitrateMbps ?? 12) * 1_000_000;
  const audioBps = opts.includeAudio !== false ? Math.max(0, opts.audioBitrateKbps ?? 192) * 1000 : 0;
  const totalBytes = ((durationSec * (videoBps + audioBps)) / 8) * 1.03;
  return formatHumanBytes(totalBytes);
}
