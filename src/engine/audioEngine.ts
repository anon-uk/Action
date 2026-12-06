import type { FcpProject, MediaAsset, TimelineClip } from '../types/editor';
import { clamp } from '../utils/timecode';

interface ActiveVoice {
  clipId: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

/**
 * WebAudio real-time timeline audio mixer.
 * Decodes WAV/MP3/video audio buffers and plays active clips in sync with
 * the timeline clock, applying volume (dB), pan, fade in/out, mute/solo,
 * and feeding real-time stereo L/R levels to the Viewer audio meters.
 */
class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingIds = new Set<string>();
  private activeVoices = new Map<string, ActiveVoice>();
  private dataL = new Uint8Array(128);
  private dataR = new Uint8Array(128);

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      const splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;

      this.masterGain.connect(this.ctx.destination);
      this.masterGain.connect(splitter);
      splitter.connect(this.analyserL, 0);
      splitter.connect(this.analyserR, 1);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public async preloadAsset(asset: MediaAsset): Promise<void> {
    if (!asset.srcUrl || !asset.hasAudio) return;
    if (this.bufferCache.has(asset.id) || this.loadingIds.has(asset.id)) return;
    this.loadingIds.add(asset.id);
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const resp = await fetch(asset.srcUrl);
      const ab = await resp.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab);
      this.bufferCache.set(asset.id, decoded);
    } catch {
      // Some video files have no audio track or unsupported codec
    } finally {
      this.loadingIds.delete(asset.id);
    }
  }

  public stopAll(): void {
    this.activeVoices.forEach((v) => {
      try {
        v.source.stop();
        v.source.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeVoices.clear();
  }

  private dbToGain(db: number): number {
    if (db <= -59) return 0;
    return Math.pow(10, db / 20);
  }

  private computeClipGain(clip: TimelineClip, localTime: number): number {
    if (clip.disabled || clip.audio.muted) return 0;
    let g = this.dbToGain(clip.audio.volumeDb);
    if (clip.audio.fadeIn > 0 && localTime < clip.audio.fadeIn) {
      g *= clamp(localTime / clip.audio.fadeIn, 0, 1);
    }
    const remaining = clip.duration - localTime;
    if (clip.audio.fadeOut > 0 && remaining < clip.audio.fadeOut) {
      g *= clamp(remaining / clip.audio.fadeOut, 0, 1);
    }
    return g;
  }

  public syncPlayback(
    project: FcpProject,
    assets: MediaAsset[],
    playhead: number,
    isPlaying: boolean,
    playbackRate: number,
    soloEnabled: boolean,
    selectedClipIds: string[]
  ): void {
    if (!isPlaying || playbackRate <= 0) {
      if (this.activeVoices.size > 0) this.stopAll();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const audibleClips = project.clips.filter((c) => {
      if (c.disabled || c.audio.muted) return false;
      if (soloEnabled && selectedClipIds.length > 0 && !selectedClipIds.includes(c.id)) {
        return false;
      }
      const asset = assetMap.get(c.assetId);
      if (!asset || !asset.hasAudio || !asset.srcUrl) return false;
      return playhead >= c.startTime && playhead < c.startTime + c.duration;
    });

    const activeIds = new Set(audibleClips.map((c) => c.id));

    // Stop voices no longer under playhead
    for (const [id, voice] of this.activeVoices.entries()) {
      if (!activeIds.has(id)) {
        try {
          voice.source.stop();
          voice.source.disconnect();
        } catch {
          // ignore
        }
        this.activeVoices.delete(id);
      }
    }

    // Start or update active voices
    for (const clip of audibleClips) {
      const asset = assetMap.get(clip.assetId);
      if (!asset) continue;
      const buf = this.bufferCache.get(asset.id);
      if (!buf) {
        this.preloadAsset(asset);
        continue;
      }

      const localTime = playhead - clip.startTime;
      const targetGain = this.computeClipGain(clip, localTime);
      const existing = this.activeVoices.get(clip.id);

      const clipRate = Math.max(0.25, Math.min(4, playbackRate * (clip.speed || 1)));
      if (existing) {
        existing.gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.03);
        existing.panner.pan.setTargetAtTime(clamp(clip.audio.pan / 100, -1, 1), ctx.currentTime, 0.03);
        existing.source.playbackRate.setTargetAtTime(clipRate, ctx.currentTime, 0.03);
      } else {
        const source = ctx.createBufferSource();
        source.buffer = buf;
        source.playbackRate.value = clipRate;

        const gain = ctx.createGain();
        gain.gain.value = targetGain;

        const panner = ctx.createStereoPanner();
        panner.pan.value = clamp(clip.audio.pan / 100, -1, 1);

        source.connect(gain);
        gain.connect(panner);
        panner.connect(this.masterGain);

        const offset = clamp(clip.sourceIn + localTime * (clip.speed || 1), 0, Math.max(0.01, buf.duration - 0.05));
        const remaining = Math.max(0.05, (clip.duration - localTime) * (clip.speed || 1));
        try {
          source.start(0, offset, remaining);
          this.activeVoices.set(clip.id, { clipId: clip.id, source, gain, panner });
        } catch {
          // ignore
        }
      }
    }
  }

  public getLevels(isPlaying: boolean): { left: number; right: number } {
    if (!isPlaying || !this.analyserL || !this.analyserR) {
      return { left: 0, right: 0 };
    }
    this.analyserL.getByteTimeDomainData(this.dataL);
    this.analyserR.getByteTimeDomainData(this.dataR);

    let peakL = 0;
    let peakR = 0;
    for (let i = 0; i < this.dataL.length; i++) {
      const vl = Math.abs((this.dataL[i] - 128) / 128);
      const vr = Math.abs((this.dataR[i] - 128) / 128);
      if (vl > peakL) peakL = vl;
      if (vr > peakR) peakR = vr;
    }
    return {
      left: clamp(peakL * 1.8, 0, 1),
      right: clamp(peakR * 1.8, 0, 1),
    };
  }
}

export const audioEngine = new TimelineAudioEngine();
