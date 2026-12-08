import type {
  ClipAudioSettings,
  FcpProject,
  Keyframe,
  KeyframeEasing,
  MediaAsset,
  TimelineClip,
} from '../types/editor';
import { clamp } from '../utils/timecode';

export interface MonitoringOptions {
  monitorDim?: boolean;
  monitorMono?: boolean;
}

interface ActiveVoice {
  clipId: string;
  source: AudioBufferSourceNode;
  // Channel routing matrix (stereo / mono / dual-mono-l / dual-mono-r)
  chSplitter: ChannelSplitterNode;
  chLL: GainNode;
  chLR: GainNode;
  chRL: GainNode;
  chRR: GainNode;
  chMerger: ChannelMergerNode;
  // Voice isolation stage
  voiceIsoHp: BiquadFilterNode;
  voiceIsoPresence: BiquadFilterNode;
  voiceIsoDeHiss: BiquadFilterNode;
  voiceIsoGate: DynamicsCompressorNode;
  // 3-band EQ + HPF
  hp: BiquadFilterNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  // Dynamics compressor + makeup
  comp: DynamicsCompressorNode;
  makeup: GainNode;
  // Output gain & panner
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

function applyEasing(t: number, easing?: KeyframeEasing): number {
  const c = clamp(t, 0, 1);
  switch (easing) {
    case 'ease-in':
      return c * c;
    case 'ease-out':
      return 1 - (1 - c) * (1 - c);
    case 'ease-in-out':
      return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
    default:
      return c;
  }
}

export function evaluateAudioKeyframes(
  keyframes: Keyframe[] | undefined,
  localTime: number,
  fallbackDb: number
): number {
  if (!keyframes || keyframes.length === 0) return fallbackDb;
  const sorted =
    keyframes.length === 1 ? keyframes : [...keyframes].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (localTime >= last.time) return last.value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const t = applyEasing((localTime - a.time) / span, a.easing);
      return a.value + (b.value - a.value) * t;
    }
  }
  return fallbackDb;
}

/**
 * WebAudio real-time timeline audio mixer with:
 * - Lane mute/solo routing
 * - Per-clip channel mode matrix (stereo / mono / dual-mono-L / dual-mono-R)
 * - Voice isolation (HPF + 2.8 kHz presence + HF rolloff + gentle dynamics gate)
 * - Per-clip 3-band EQ, High-Pass, Dynamics Compressor, Volume Keyframes, Auto-Ducking
 * - Master -1 dBTP Limiter & Stereo Peak-Hold Metering
 * - Non-destructive Live Monitoring Bus (Monitor Dim -20 dB & Mono Sum)
 */
class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  // Live monitoring output stage (after limiter & metering so program levels stay clean)
  private monSplitter: ChannelSplitterNode | null = null;
  private monLL: GainNode | null = null;
  private monLR: GainNode | null = null;
  private monRL: GainNode | null = null;
  private monRR: GainNode | null = null;
  private monMerger: ChannelMergerNode | null = null;
  private monDimGain: GainNode | null = null;
  private monitorDim = false;
  private monitorMono = false;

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

      // Metering tap directly off masterLimiter (unaffected by monitor dim/mono)
      const meterSplitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;

      // Live monitoring output stage: stereo/mono matrix -> monitor dim gain -> destination
      this.monSplitter = this.ctx.createChannelSplitter(2);
      this.monLL = this.ctx.createGain();
      this.monLR = this.ctx.createGain();
      this.monRL = this.ctx.createGain();
      this.monRR = this.ctx.createGain();
      this.monMerger = this.ctx.createChannelMerger(2);
      this.monDimGain = this.ctx.createGain();

      this.masterGain.connect(this.masterLimiter);

      // Program metering
      this.masterLimiter.connect(meterSplitter);
      meterSplitter.connect(this.analyserL, 0);
      meterSplitter.connect(this.analyserR, 1);

      // Live monitor output
      this.masterLimiter.connect(this.monSplitter);
      this.monSplitter.connect(this.monLL, 0);
      this.monSplitter.connect(this.monLR, 1);
      this.monSplitter.connect(this.monRL, 0);
      this.monSplitter.connect(this.monRR, 1);
      this.monLL.connect(this.monMerger, 0, 0);
      this.monLR.connect(this.monMerger, 0, 0);
      this.monRL.connect(this.monMerger, 0, 1);
      this.monRR.connect(this.monMerger, 0, 1);
      this.monMerger.connect(this.monDimGain);
      this.monDimGain.connect(this.ctx.destination);

      this.applyMonitoringParams(this.ctx.currentTime);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMonitoringOptions(opts: MonitoringOptions): void {
    if (opts.monitorDim !== undefined) this.monitorDim = opts.monitorDim;
    if (opts.monitorMono !== undefined) this.monitorMono = opts.monitorMono;
    if (this.ctx) {
      this.applyMonitoringParams(this.ctx.currentTime);
    }
  }

  private applyMonitoringParams(now: number): void {
    if (!this.monLL || !this.monLR || !this.monRL || !this.monRR || !this.monDimGain) return;
    if (this.monitorMono) {
      this.monLL.gain.setTargetAtTime(0.5, now, 0.015);
      this.monLR.gain.setTargetAtTime(0.5, now, 0.015);
      this.monRL.gain.setTargetAtTime(0.5, now, 0.015);
      this.monRR.gain.setTargetAtTime(0.5, now, 0.015);
    } else {
      this.monLL.gain.setTargetAtTime(1, now, 0.015);
      this.monLR.gain.setTargetAtTime(0, now, 0.015);
      this.monRL.gain.setTargetAtTime(0, now, 0.015);
      this.monRR.gain.setTargetAtTime(1, now, 0.015);
    }
    // Monitor Dim = -20 dB (0.1 linear) applied only to live monitoring output
    const dimLinear = this.monitorDim ? Math.pow(10, -20 / 20) : 1;
    this.monDimGain.gain.setTargetAtTime(dimLinear, now, 0.02);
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
        v.panner.disconnect();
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

  private computeClipGain(clip: TimelineClip, localTime: number, duckAttenuationDb = 0): number {
    if (clip.disabled || clip.audio.muted) return 0;
    const baseDb = evaluateAudioKeyframes(
      clip.audio.volumeKeyframes,
      localTime,
      clip.audio.volumeDb
    );
    let g = this.dbToGain(baseDb + duckAttenuationDb);
    if (clip.audio.fadeIn > 0 && localTime < clip.audio.fadeIn) {
      g *= clamp(localTime / clip.audio.fadeIn, 0, 1);
    }
    const remaining = clip.duration - localTime;
    if (clip.audio.fadeOut > 0 && remaining < clip.audio.fadeOut) {
      g *= clamp(remaining / clip.audio.fadeOut, 0, 1);
    }
    return g;
  }

  private applyChannelMode(voice: ActiveVoice, clip: TimelineClip, now: number): void {
    const mode = (clip.audio.channelMode || 'stereo') as string;
    let ll = 1;
    let lr = 0;
    let rl = 0;
    let rr = 1;

    if (mode === 'mono') {
      ll = 0.5;
      lr = 0.5;
      rl = 0.5;
      rr = 0.5;
    } else if (mode === 'dual-mono-l' || mode === 'dualMonoL') {
      ll = 1;
      lr = 0;
      rl = 1;
      rr = 0;
    } else if (mode === 'dual-mono-r' || mode === 'dualMonoR') {
      ll = 0;
      lr = 1;
      rl = 0;
      rr = 1;
    }

    voice.chLL.gain.setTargetAtTime(ll, now, 0.01);
    voice.chLR.gain.setTargetAtTime(lr, now, 0.01);
    voice.chRL.gain.setTargetAtTime(rl, now, 0.01);
    voice.chRR.gain.setTargetAtTime(rr, now, 0.01);
  }

  private applyDspParams(voice: ActiveVoice, clip: TimelineClip, now: number): void {
    this.applyChannelMode(voice, clip, now);

    // Voice Isolation: HPF (~90Hz) + speech presence boost (~2.8kHz) + gentle HF hiss reduction + dynamics
    const isoAmount = clamp((clip.audio.voiceIsolation ?? 0) / 100, 0, 1);
    const gateDb = clip.audio.noiseGateDb;
    if (isoAmount > 0.01) {
      voice.voiceIsoHp.frequency.setTargetAtTime(65 + isoAmount * 45, now, 0.02); // ~90-110 Hz
      voice.voiceIsoPresence.gain.setTargetAtTime(isoAmount * 5.0, now, 0.02); // up to +5 dB at 2.8 kHz
      voice.voiceIsoDeHiss.gain.setTargetAtTime(-isoAmount * 3.5, now, 0.02); // gentle high-shelf hiss reduction
      const gateThreshold =
        gateDb !== undefined ? clamp(gateDb, -60, -10) : -38 + isoAmount * 14;
      voice.voiceIsoGate.threshold.setTargetAtTime(gateThreshold, now, 0.02);
      voice.voiceIsoGate.ratio.setTargetAtTime(1.5 + isoAmount * 3.5, now, 0.02);
    } else {
      voice.voiceIsoHp.frequency.setTargetAtTime(10, now, 0.02);
      voice.voiceIsoPresence.gain.setTargetAtTime(0, now, 0.02);
      voice.voiceIsoDeHiss.gain.setTargetAtTime(0, now, 0.02);
      if (gateDb !== undefined && gateDb > -59) {
        voice.voiceIsoGate.threshold.setTargetAtTime(clamp(gateDb, -60, 0), now, 0.02);
        voice.voiceIsoGate.ratio.setTargetAtTime(2.5, now, 0.02);
      } else {
        voice.voiceIsoGate.threshold.setTargetAtTime(0, now, 0.02);
        voice.voiceIsoGate.ratio.setTargetAtTime(1, now, 0.02);
      }
    }

    // Per-clip 3-band EQ + High-Pass
    const eq = clip.audio.eq;
    const eqOn = Boolean(eq?.enabled);
    voice.hp.frequency.setTargetAtTime(
      eqOn && (eq?.highPassHz ?? 0) > 20 ? eq!.highPassHz : 10,
      now,
      0.02
    );
    voice.low.gain.setTargetAtTime(eqOn ? clamp(eq?.lowGainDb ?? 0, -12, 12) : 0, now, 0.02);
    voice.mid.gain.setTargetAtTime(eqOn ? clamp(eq?.midGainDb ?? 0, -12, 12) : 0, now, 0.02);
    voice.high.gain.setTargetAtTime(eqOn ? clamp(eq?.highGainDb ?? 0, -12, 12) : 0, now, 0.02);

    // Per-clip Dynamics Compressor + Makeup
    const comp = clip.audio.compressor;
    const compOn = Boolean(comp?.enabled);
    voice.comp.threshold.setTargetAtTime(
      compOn ? clamp(comp?.thresholdDb ?? -18, -40, 0) : 0,
      now,
      0.02
    );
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
    masterLimiterEnabled = true,
    monitorOpts?: MonitoringOptions
  ): void {
    if (monitorOpts) {
      if (monitorOpts.monitorDim !== undefined) this.monitorDim = monitorOpts.monitorDim;
      if (monitorOpts.monitorMono !== undefined) this.monitorMono = monitorOpts.monitorMono;
    }

    if (!isPlaying || playbackRate <= 0) {
      if (this.activeVoices.size > 0) this.stopAll();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.masterLimiter) return;

    // Live-toggle master -1 dBTP limiter & monitoring options
    this.masterLimiter.threshold.setTargetAtTime(
      masterLimiterEnabled ? -1 : 0,
      ctx.currentTime,
      0.02
    );
    this.masterLimiter.ratio.setTargetAtTime(
      masterLimiterEnabled ? 20 : 1,
      ctx.currentTime,
      0.02
    );
    this.applyMonitoringParams(ctx.currentTime);

    const lanes = project.lanes || {};
    const anyLaneSolo = Object.values(lanes).some((l) => Boolean(l?.solo));

    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const audibleClips = project.clips.filter((c) => {
      if (c.disabled || c.audio.muted) return false;
      // Respect per-lane mute & solo states
      const laneState = lanes[c.lane];
      if (laneState?.muted) return false;
      if (anyLaneSolo && !laneState?.solo) return false;

      if (soloEnabled && selectedClipIds.length > 0 && !selectedClipIds.includes(c.id)) {
        return false;
      }
      const asset = assetMap.get(c.assetId);
      if (!asset || !asset.hasAudio || !asset.srcUrl) return false;
      return playhead >= c.startTime && playhead < c.startTime + c.duration;
    });

    // Determine whether any dialogue-role clip is active for Auto-Ducking
    const hasActiveDialogue = audibleClips.some((c) => c.role === 'dialogue');

    const activeIds = new Set(audibleClips.map((c) => c.id));

    // Stop voices no longer under playhead
    for (const [id, voice] of this.activeVoices.entries()) {
      if (!activeIds.has(id)) {
        try {
          voice.source.stop();
          voice.source.disconnect();
          voice.panner.disconnect();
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

      // Auto-Ducking: smoothly attenuate music-role (or non-dialogue autoDuck) clips when dialogue is active
      const shouldDuck =
        Boolean(clip.audio.autoDuck) &&
        hasActiveDialogue &&
        clip.role !== 'dialogue' &&
        (clip.role === 'music' || clip.lane < 0 || clip.kind === 'audio');
      const customDuckDb = (clip.audio as ClipAudioSettings & { duckAmountDb?: number })
        .duckAmountDb;
      const duckAttenuationDb = shouldDuck
        ? -Math.abs(customDuckDb !== undefined ? customDuckDb : 12)
        : 0;

      const targetGain = this.computeClipGain(clip, localTime, duckAttenuationDb);
      const existing = this.activeVoices.get(clip.id);

      const clipRate = Math.max(0.25, Math.min(4, playbackRate * (clip.speed || 1)));
      if (existing) {
        const gainRamp = shouldDuck ? 0.08 : clip.audio.autoDuck ? 0.16 : 0.03;
        existing.gain.gain.setTargetAtTime(targetGain, ctx.currentTime, gainRamp);
        existing.panner.pan.setTargetAtTime(
          clamp(clip.audio.pan / 100, -1, 1),
          ctx.currentTime,
          0.03
        );
        existing.source.playbackRate.setTargetAtTime(clipRate, ctx.currentTime, 0.03);
        this.applyDspParams(existing, clip, ctx.currentTime);
      } else {
        const source = ctx.createBufferSource();
        source.buffer = buf;
        source.playbackRate.value = clipRate;

        // Channel routing matrix
        const chSplitter = ctx.createChannelSplitter(2);
        const chLL = ctx.createGain();
        const chLR = ctx.createGain();
        const chRL = ctx.createGain();
        const chRR = ctx.createGain();
        const chMerger = ctx.createChannelMerger(2);

        // Voice isolation stage
        const voiceIsoHp = ctx.createBiquadFilter();
        voiceIsoHp.type = 'highpass';
        voiceIsoHp.frequency.value = 10;

        const voiceIsoPresence = ctx.createBiquadFilter();
        voiceIsoPresence.type = 'peaking';
        voiceIsoPresence.frequency.value = 2800;
        voiceIsoPresence.Q.value = 1.2;
        voiceIsoPresence.gain.value = 0;

        const voiceIsoDeHiss = ctx.createBiquadFilter();
        voiceIsoDeHiss.type = 'highshelf';
        voiceIsoDeHiss.frequency.value = 9500;
        voiceIsoDeHiss.gain.value = 0;

        const voiceIsoGate = ctx.createDynamicsCompressor();
        voiceIsoGate.threshold.value = 0;
        voiceIsoGate.knee.value = 10;
        voiceIsoGate.ratio.value = 1;
        voiceIsoGate.attack.value = 0.008;
        voiceIsoGate.release.value = 0.14;

        // 3-band EQ + HPF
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

        // Dynamics compressor + makeup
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

        // Wire signal chain:
        // source -> channel matrix -> voice isolation -> EQ -> compressor -> makeup -> gain -> panner -> masterGain
        source.connect(chSplitter);
        chSplitter.connect(chLL, 0);
        chSplitter.connect(chLR, 1);
        chSplitter.connect(chRL, 0);
        chSplitter.connect(chRR, 1);
        chLL.connect(chMerger, 0, 0);
        chLR.connect(chMerger, 0, 0);
        chRL.connect(chMerger, 0, 1);
        chRR.connect(chMerger, 0, 1);

        chMerger.connect(voiceIsoHp);
        voiceIsoHp.connect(voiceIsoPresence);
        voiceIsoPresence.connect(voiceIsoDeHiss);
        voiceIsoDeHiss.connect(voiceIsoGate);
        voiceIsoGate.connect(hp);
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
          chSplitter,
          chLL,
          chLR,
          chRL,
          chRR,
          chMerger,
          voiceIsoHp,
          voiceIsoPresence,
          voiceIsoDeHiss,
          voiceIsoGate,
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

        const offset = clamp(
          clip.sourceIn + localTime * (clip.speed || 1),
          0,
          Math.max(0.01, buf.duration - 0.05)
        );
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
