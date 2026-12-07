import type { FcpProject, MediaAsset, TimelineClip } from '../types/editor';
import { clamp } from '../utils/timecode';

interface ActiveVoice {
  clipId: string;
  source: AudioBufferSourceNode;
  hp: BiquadFilterNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  makeup: GainNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

export interface StereoMeterLevels {
  left: number;
  right: number;
  peakHoldL: number;
  peakHoldR: number;
  clippedL: boolean;
  clippedR: boolean;
}

/**
 * WebAudio real-time timeline audio mixer with per-clip 3-band EQ, High-Pass,
 * Dynamics Compressor, Master -1 dBTP Limiter, and Stereo Peak-Hold Metering.
 */
class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingIds = new Set<string>();
  private activeVoices = new Map<string, ActiveVoice>();
  private dataL = new Uint8Array(128);
  private dataR = new Uint8Array(128);
  private peakHoldL = 0;
  private peakHoldR = 0;
  private peakHoldTsL = 0;
  private peakHoldTsR = 0;
  private clippedL = false;
  private clippedR = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1;
      this.masterLimiter.knee.value = 0;
      this.masterLimiter.ratio.value = 20;
      this.masterLimiter.attack.value = 0.001;
      this.masterLimiter.release.value = 0.05;

      const splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;

      this.masterGain.connect(this.masterLimiter);
      this.masterLimiter.connect(this.ctx.destination);
      this.masterLimiter.connect(splitter);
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

  public resetClipIndicators(): void {
    this.clippedL = false;
    this.clippedR = false;
    this.peakHoldL = 0;
    this.peakHoldR = 0;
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

  private applyDspParams(voice: ActiveVoice, clip: TimelineClip, now: number): void {
    const eq = clip.audio.eq;
    const eqOn = Boolean(eq?.enabled);
    voice.hp.frequency.setTargetAtTime(eqOn && (eq?.highPassHz ?? 0) > 20 ? eq!.highPassHz : 10, now, 0.02);
    voice.low.gain.setTargetAtTime(eqOn ? clamp(eq?.lowGainDb ?? 0, -12, 12) : 0, now, 0.02);
    voice.mid.gain.setTargetAtTime(eqOn ? clamp(eq?.midGainDb ?? 0, -12, 12) : 0, now, 0.02);
    voice.high.gain.setTargetAtTime(eqOn ? clamp(eq?.highGainDb ?? 0, -12, 12) : 0, now, 0.02);

    const comp = clip.audio.compressor;
    const compOn = Boolean(comp?.enabled);
    voice.comp.threshold.setTargetAtTime(compOn ? clamp(comp?.thresholdDb ?? -18, -40, 0) : 0, now, 0.02);
    voice.comp.ratio.setTargetAtTime(compOn ? clamp(comp?.ratio ?? 3, 1, 12) : 1, now, 0.02);
    voice.makeup.gain.setTargetAtTime(
      compOn ? Math.pow(10, clamp(comp?.makeupDb ?? 0, 0, 18) / 20) : 1,
      now,
      0.02
    );
  }

  public syncPlayback(
    project: FcpProject,
    assets: MediaAsset[],
    playhead: number,
    isPlaying: boolean,
    playbackRate: number,
    soloEnabled: boolean,
    selectedClipIds: string[],
    masterLimiterEnabled = true
  ): void {
    if (!isPlaying || playbackRate <= 0) {
      if (this.activeVoices.size > 0) this.stopAll();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.masterLimiter) return;

    // Live-toggle master -1 dBTP limiter
    this.masterLimiter.threshold.setTargetAtTime(masterLimiterEnabled ? -1 : 0, ctx.currentTime, 0.02);
    this.masterLimiter.ratio.setTargetAtTime(masterLimiterEnabled ? 20 : 1, ctx.currentTime, 0.02);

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
        this.applyDspParams(existing, clip, ctx.currentTime);
      } else {
        const source = ctx.createBufferSource();
        source.buffer = buf;
        source.playbackRate.value = clipRate;

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 10;

        const low = ctx.createBiquadFilter();
        low.type = 'lowshelf';
        low.frequency.value = 100;

        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1000;
        mid.Q.value = 1.0;

        const high = ctx.createBiquadFilter();
        high.type = 'highshelf';
        high.frequency.value = 8000;

        const comp = ctx.createDynamicsCompressor();
        comp.knee.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;

        const makeup = ctx.createGain();
        makeup.gain.value = 1;

        const gain = ctx.createGain();
        gain.gain.value = targetGain;

        const panner = ctx.createStereoPanner();
        panner.pan.value = clamp(clip.audio.pan / 100, -1, 1);

        source.connect(hp);
        hp.connect(low);
        low.connect(mid);
        mid.connect(high);
        high.connect(comp);
        comp.connect(makeup);
        makeup.connect(gain);
        gain.connect(panner);
        panner.connect(this.masterGain);

        const voice: ActiveVoice = {
          clipId: clip.id,
          source,
          hp,
          low,
          mid,
          high,
          comp,
          makeup,
          gain,
          panner,
        };
        this.applyDspParams(voice, clip, ctx.currentTime);

        const offset = clamp(clip.sourceIn + localTime * (clip.speed || 1), 0, Math.max(0.01, buf.duration - 0.05));
        const remaining = Math.max(0.05, (clip.duration - localTime) * (clip.speed || 1));
        try {
          source.start(0, offset, remaining);
          this.activeVoices.set(clip.id, voice);
        } catch {
          // ignore
        }
      }
    }
  }

  public getLevels(isPlaying: boolean): StereoMeterLevels {
    const now = performance.now();
    if (!isPlaying || !this.analyserL || !this.analyserR) {
      this.peakHoldL = Math.max(0, this.peakHoldL - 0.03);
      this.peakHoldR = Math.max(0, this.peakHoldR - 0.03);
      return {
        left: 0,
        right: 0,
        peakHoldL: this.peakHoldL,
        peakHoldR: this.peakHoldR,
        clippedL: this.clippedL,
        clippedR: this.clippedR,
      };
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

    const left = clamp(peakL * 1.8, 0, 1);
    const right = clamp(peakR * 1.8, 0, 1);

    if (left >= this.peakHoldL) {
      this.peakHoldL = left;
      this.peakHoldTsL = now;
    } else if (now - this.peakHoldTsL > 1200) {
      this.peakHoldL = Math.max(left, this.peakHoldL - 0.015);
    }

    if (right >= this.peakHoldR) {
      this.peakHoldR = right;
      this.peakHoldTsR = now;
    } else if (now - this.peakHoldTsR > 1200) {
      this.peakHoldR = Math.max(right, this.peakHoldR - 0.015);
    }

    if (peakL >= 0.96) this.clippedL = true;
    if (peakR >= 0.96) this.clippedR = true;

    return {
      left,
      right,
      peakHoldL: this.peakHoldL,
      peakHoldR: this.peakHoldR,
      clippedL: this.clippedL,
      clippedR: this.clippedR,
    };
  }
}

export const audioEngine = new TimelineAudioEngine();
