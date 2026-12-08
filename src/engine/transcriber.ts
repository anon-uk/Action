import type { CaptionCue, FcpProject, MediaAsset, WhisperModelTier } from '../types/editor';
import { clamp, uid } from '../utils/timecode';

export interface TranscribeProgress {
  stage: 'preparing' | 'loading-model' | 'transcribing' | 'done';
  progress: number; // 0..1
  message: string;
}

export interface WhisperLanguageOption {
  code: string;
  label: string;
}

export const WHISPER_LANGUAGES: WhisperLanguageOption[] = [
  { code: 'auto', label: 'Auto-Detect (Multilingual)' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ar', label: 'Arabic' },
  { code: 'ru', label: 'Russian' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'tr', label: 'Turkish' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'sv', label: 'Swedish' },
  { code: 'id', label: 'Indonesian' },
];

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
}>;

const ENGLISH_MODEL_IDS: Record<WhisperModelTier, string> = {
  tiny: 'onnx-community/whisper-tiny.en',
  base: 'onnx-community/whisper-base.en',
  small: 'onnx-community/whisper-small.en',
};

const MULTILINGUAL_MODEL_IDS: Record<WhisperModelTier, string> = {
  tiny: 'onnx-community/whisper-tiny',
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
};

const pipelineCache = new Map<string, Promise<AsrPipeline>>();

/**
 * Resolves the appropriate ONNX Whisper model ID for the requested tier and language.
 * Uses fast `.en` models for explicit English, and automatically switches to the
 * multilingual equivalent for `'auto'` or any non-English language.
 */
export function resolveWhisperModel(
  modelTier: WhisperModelTier,
  language = 'auto'
): { modelId: string; isMultilingual: boolean; normalizedLanguage: string } {
  const normalizedLanguage = (language || 'auto').trim().toLowerCase();
  const isEnglishOnly = normalizedLanguage === 'en' || normalizedLanguage === 'english';

  if (isEnglishOnly) {
    return {
      modelId: ENGLISH_MODEL_IDS[modelTier] || ENGLISH_MODEL_IDS.base,
      isMultilingual: false,
      normalizedLanguage: 'en',
    };
  }

  return {
    modelId: MULTILINGUAL_MODEL_IDS[modelTier] || MULTILINGUAL_MODEL_IDS.base,
    isMultilingual: true,
    normalizedLanguage: normalizedLanguage || 'auto',
  };
}

/**
 * Renders the selected clip(s) or full project audio mixdown to 16 kHz mono Float32Array
 * for local on-device Whisper speech recognition, respecting lane mute/solo states.
 */
async function render16kMonoAudio(
  project: FcpProject,
  assets: MediaAsset[],
  clipIds?: string[]
): Promise<{ samples: Float32Array; startOffset: number; duration: number } | null> {
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const lanes = project.lanes || {};
  const anyLaneSolo = Object.values(lanes).some((l) => Boolean(l?.solo));

  const targetClips = project.clips.filter((c) => {
    if (c.disabled || c.audio.muted || c.audio.volumeDb <= -59) return false;
    const laneState = lanes[c.lane];
    if (laneState?.muted) return false;
    if (anyLaneSolo && !laneState?.solo) return false;
    if (clipIds && clipIds.length > 0 && !clipIds.includes(c.id)) return false;
    const asset = assetMap.get(c.assetId);
    return Boolean(asset && asset.hasAudio && asset.srcUrl);
  });

  if (targetClips.length === 0) return null;

  const startOffset =
    clipIds && clipIds.length > 0
      ? Math.min(...targetClips.map((c) => c.startTime))
      : 0;
  const endTime = Math.max(...targetClips.map((c) => c.startTime + c.duration));
  const duration = Math.max(0.5, endTime - startOffset);
  const sampleRate = 16000;
  const totalFrames = Math.ceil(duration * sampleRate);

  const offline = new OfflineAudioContext(1, totalFrames, sampleRate);
  const decodedCache = new Map<string, AudioBuffer>();

  for (const clip of targetClips) {
    const asset = assetMap.get(clip.assetId)!;
    let buf = decodedCache.get(asset.id);
    if (!buf && asset.srcUrl) {
      try {
        const resp = await fetch(asset.srcUrl);
        const ab = await resp.arrayBuffer();
        buf = await offline.decodeAudioData(ab);
        decodedCache.set(asset.id, buf);
      } catch {
        continue;
      }
    }
    if (!buf) continue;

    const src = offline.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = clamp(clip.speed || 1, 0.25, 4);

    const gain = offline.createGain();
    gain.gain.value = Math.pow(10, clip.audio.volumeDb / 20);
    src.connect(gain);
    gain.connect(offline.destination);

    const localStart = Math.max(0, clip.startTime - startOffset);
    const offset = clamp(clip.sourceIn, 0, Math.max(0.01, buf.duration - 0.05));
    const playDur = Math.max(0.05, clip.duration * (clip.speed || 1));
    src.start(localStart, offset, playDur);
  }

  const rendered = await offline.startRendering();
  const samples = new Float32Array(rendered.getChannelData(0));
  return { samples, startOffset, duration };
}

async function getWhisperPipeline(
  modelId: string,
  label: string,
  onProgress: (p: TranscribeProgress) => void
): Promise<AsrPipeline> {
  const existing = pipelineCache.get(modelId);
  if (existing) return existing;

  const promise = (async () => {
    const transformers = await import('@huggingface/transformers');
    if (transformers.env) {
      transformers.env.allowLocalModels = false;
      transformers.env.useBrowserCache = true;
    }

    const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

    const loadWithDevice = async (device: 'webgpu' | 'wasm') => {
      const pipe = await transformers.pipeline('automatic-speech-recognition', modelId, {
        device,
        dtype: device === 'webgpu' ? 'fp16' : 'q8',
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            onProgress({
              stage: 'loading-model',
              progress: clamp(info.progress / 100, 0, 1),
              message: `Loading Whisper ${label} on-device (${Math.round(info.progress)}%)…`,
            });
          }
        },
      });
      return pipe as unknown as AsrPipeline;
    };

    try {
      return await loadWithDevice(hasWebGpu ? 'webgpu' : 'wasm');
    } catch {
      return await loadWithDevice('wasm');
    }
  })().catch((err) => {
    pipelineCache.delete(modelId);
    throw err;
  });

  pipelineCache.set(modelId, promise);
  return promise;
}

/**
 * 100% On-Device / Local Whisper AI Auto-Caption generator with multilingual support.
 * Automatically selects multilingual models when `language` is `'auto'` or non-English.
 */
export async function transcribeTimelineToCaptions(
  project: FcpProject,
  assets: MediaAsset[],
  onProgress: (p: TranscribeProgress) => void,
  clipIds?: string[],
  modelTier: WhisperModelTier = 'base',
  language = 'auto'
): Promise<CaptionCue[]> {
  onProgress({
    stage: 'preparing',
    progress: 0.08,
    message: 'Mixing audio track to 16 kHz mono…',
  });

  const audio = await render16kMonoAudio(project, assets, clipIds);
  if (!audio) {
    throw new Error(
      'No audible speech track found. Import an audio or video clip with speech onto the timeline first.'
    );
  }

  const { modelId, isMultilingual, normalizedLanguage } = resolveWhisperModel(modelTier, language);
  const modelLabel = `${modelTier.toUpperCase()}${isMultilingual ? ' Multilingual' : '.en'}`;

  onProgress({
    stage: 'loading-model',
    progress: 0.15,
    message: `Initializing Whisper ${modelLabel} on-device…`,
  });

  const asr = await getWhisperPipeline(modelId, modelLabel, onProgress);

  onProgress({
    stage: 'transcribing',
    progress: 0.65,
    message:
      isMultilingual && normalizedLanguage !== 'auto'
        ? `Transcribing speech (${normalizedLanguage.toUpperCase()}) on-device…`
        : 'Transcribing speech on-device…',
  });

  const pipelineOptions: Record<string, unknown> = {
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  };

  if (isMultilingual) {
    pipelineOptions.task = 'transcribe';
    if (normalizedLanguage && normalizedLanguage !== 'auto') {
      pipelineOptions.language = normalizedLanguage;
    }
  }

  const result = await asr(audio.samples, pipelineOptions);

  const cues: CaptionCue[] = [];
  if (Array.isArray(result.chunks) && result.chunks.length > 0) {
    for (const chunk of result.chunks) {
      const text = (chunk.text || '').trim();
      if (!text) continue;
      const rawStart = chunk.timestamp?.[0] ?? 0;
      const rawEnd = chunk.timestamp?.[1] ?? rawStart + 2.5;
      const startTime = Number((audio.startOffset + rawStart).toFixed(2));
      const endTime = Number(Math.max(startTime + 0.35, audio.startOffset + rawEnd).toFixed(2));
      cues.push({
        id: uid('cap'),
        startTime,
        endTime,
        text,
      });
    }
  } else if (result.text && result.text.trim()) {
    cues.push({
      id: uid('cap'),
      startTime: Number(audio.startOffset.toFixed(2)),
      endTime: Number((audio.startOffset + audio.duration).toFixed(2)),
      text: result.text.trim(),
    });
  }

  onProgress({
    stage: 'done',
    progress: 1,
    message: `Generated ${cues.length} caption${cues.length === 1 ? '' : 's'} on-device.`,
  });

  return cues;
}
