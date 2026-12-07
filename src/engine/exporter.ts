import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { ExportSettings, FcpProject, MediaAsset } from '../types/editor';
import { renderTimelineFrame } from './renderer';
import { clamp } from '../utils/timecode';

export function getProjectDuration(project: FcpProject): number {
  let maxEnd = 0;
  for (const clip of project.clips) {
    const end = clip.startTime + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

/**
 * Offline-renders the entire timeline's audio mix (volume dB, pan, fades, speed)
 * into a stereo 48kHz AudioBuffer for muxing into MP4 exports!
 */
async function renderOfflineAudioMix(
  project: FcpProject,
  assets: MediaAsset[],
  duration: number
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  const sampleRate = 48000;
  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate));
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const audibleClips = project.clips.filter((c) => {
    if (c.disabled || c.audio.muted || c.audio.volumeDb <= -59) return false;
    const asset = assetMap.get(c.assetId);
    return Boolean(asset && asset.hasAudio && asset.srcUrl);
  });

  if (audibleClips.length === 0) return null;

  try {
    const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
    const masterLimiter = offline.createDynamicsCompressor();
    masterLimiter.threshold.value = -1;
    masterLimiter.knee.value = 0;
    masterLimiter.ratio.value = 20;
    masterLimiter.attack.value = 0.001;
    masterLimiter.release.value = 0.05;
    masterLimiter.connect(offline.destination);

    const decodedCache = new Map<string, AudioBuffer>();

    for (const clip of audibleClips) {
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

      let node: AudioNode = src;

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

      const gain = offline.createGain();
      const baseGain = Math.pow(10, clip.audio.volumeDb / 20);
      const start = Math.max(0, clip.startTime);
      const end = Math.min(duration, clip.startTime + clip.duration);

      if (clip.audio.fadeIn > 0.02) {
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(baseGain, Math.min(end, start + clip.audio.fadeIn));
      } else {
        gain.gain.setValueAtTime(baseGain, start);
      }

      if (clip.audio.fadeOut > 0.02) {
        const fadeStart = Math.max(start, end - clip.audio.fadeOut);
        gain.gain.setValueAtTime(baseGain, fadeStart);
        gain.gain.linearRampToValueAtTime(0.0001, end);
      }

      const panner = offline.createStereoPanner();
      panner.pan.value = clamp(clip.audio.pan / 100, -1, 1);

      node.connect(gain);
      gain.connect(panner);
      panner.connect(masterLimiter);

      const offset = clamp(clip.sourceIn, 0, Math.max(0.01, buf.duration - 0.05));
      const playDur = Math.max(0.05, end - start);
      src.start(start, offset, playDur * (clip.speed || 1));
    }

    return await offline.startRendering();
  } catch {
    return null;
  }
}

/**
 * Exports the edited Final Cut Pro timeline to a real downloadable MP4 or WebM file
 * WITH full mixed stereo audio when WebCodecs VideoEncoder + AudioEncoder are available.
 */
export async function exportTimelineVideo(
  project: FcpProject,
  assets: MediaAsset[],
  settings: ExportSettings,
  onProgress: (progress: number) => void
): Promise<{ blob: Blob; filename: string }> {
  const duration = Math.max(0.5, getProjectDuration(project));
  const { width, height, fps, format, quality } = settings;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create offscreen 2D context for export');

  const canUseWebCodecs =
    format === 'mp4' &&
    typeof window !== 'undefined' &&
    'VideoEncoder' in window &&
    'VideoFrame' in window;

  if (canUseWebCodecs) {
    try {
      // Pre-render stereo audio mixdown if AudioEncoder is supported
      const hasAudioEncoder = 'AudioEncoder' in window && 'AudioData' in window;
      const mixedAudio = hasAudioEncoder ? await renderOfflineAudioMix(project, assets, duration) : null;

      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width,
          height,
        },
        ...(mixedAudio
          ? {
              audio: {
                codec: 'aac',
                numberOfChannels: 2,
                sampleRate: mixedAudio.sampleRate,
              },
            }
          : {}),
        fastStart: 'in-memory',
      });

      const bitrate = quality === 'high' ? 8_000_000 : 3_500_000;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => {
          throw e;
        },
      });

      encoder.configure({
        codec: 'avc1.420028',
        width,
        height,
        bitrate,
        framerate: fps,
      });

      // Encode stereo AAC audio chunks if available
      if (mixedAudio && hasAudioEncoder) {
        try {
          const audioEncoder = new AudioEncoder({
            output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
            error: () => {},
          });
          audioEncoder.configure({
            codec: 'mp4a.40.2',
            numberOfChannels: 2,
            sampleRate: mixedAudio.sampleRate,
            bitrate: 192_000,
          });

          const chL = mixedAudio.getChannelData(0);
          const chR = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : chL;
          const chunkSize = 1024;
          for (let offset = 0; offset < mixedAudio.length; offset += chunkSize) {
            const frames = Math.min(chunkSize, mixedAudio.length - offset);
            const planar = new Float32Array(frames * 2);
            planar.set(chL.subarray(offset, offset + frames), 0);
            planar.set(chR.subarray(offset, offset + frames), frames);
            const audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: mixedAudio.sampleRate,
              numberOfFrames: frames,
              numberOfChannels: 2,
              timestamp: Math.round((offset / mixedAudio.sampleRate) * 1_000_000),
              data: planar,
            });
            audioEncoder.encode(audioData);
            audioData.close();
          }
          await audioEncoder.flush();
          audioEncoder.close();
        } catch {
          // Proceed with video-only if AAC encoding is unavailable
        }
      }

      const totalFrames = Math.ceil(duration * fps);
      for (let i = 0; i < totalFrames; i++) {
        const time = i / fps;
        renderTimelineFrame(ctx, project, assets, time, width, height, false);
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round((i * 1_000_000) / fps),
          duration: Math.round(1_000_000 / fps),
        });
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();

        if (i % 4 === 0) {
          onProgress(i / totalFrames);
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      await encoder.flush();
      muxer.finalize();
      onProgress(1);

      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const cleanName = settings.filename.replace(/\.(mp4|webm|mov)$/i, '') + '.mp4';
      return { blob, filename: cleanName };
    } catch {
      // Gracefully fall back to MediaRecorder if H.264 encoder is unavailable on this platform
    }
  }

  // Fallback: real-time Canvas captureStream + MediaRecorder
  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: quality === 'high' ? 6_000_000 : 2_500_000,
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

  recorder.start();
  const startWall = performance.now();

  await new Promise<void>((resolve) => {
    const tick = () => {
      const elapsed = (performance.now() - startWall) / 1000;
      if (elapsed >= duration) {
        onProgress(1);
        resolve();
        return;
      }
      renderTimelineFrame(ctx, project, assets, elapsed, width, height, false);
      onProgress(elapsed / duration);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  recorder.stop();
  const blob = await donePromise;
  const ext = mimeType.includes('mp4') ? '.mp4' : '.webm';
  const cleanName = settings.filename.replace(/\.(mp4|webm|mov)$/i, '') + ext;
  return { blob, filename: cleanName };
}
