interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export interface LoudnessNormalizationResult {
  measuredLufs: number;
  gainDb: number;
}

const ABSOLUTE_GATE_LUFS = -70.0;
const RELATIVE_GATE_OFFSET_LU = -10.0;
const MAX_GAIN_DB = 24;
const LIMITER_CEILING_LINEAR = Math.pow(10, -1.0 / 20); // -1.0 dBTP (~0.89125)
const LIMITER_KNEE_START = Math.pow(10, -3.0 / 20); // -3.0 dBFS soft knee onset (~0.70795)

/**
 * Computes ITU-R BS.1770-4 Stage 1 K-weighting pre-filter (high-shelf ~+4 dB @ ~1500–1682 Hz)
 * for any sample rate via bilinear transform.
 */
function createStage1HighShelfCoeffs(sampleRate: number): BiquadCoefficients {
  const f0 = 1681.974450955533;
  const gainDb = 3.999843853973347;
  const q = 0.7071752369554196;

  const k = Math.tan((Math.PI * f0) / sampleRate);
  const vh = Math.pow(10, gainDb / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const k2 = k * k;
  const a0 = 1 + k / q + k2;

  return {
    b0: (vh + (vb * k) / q + k2) / a0,
    b1: (2 * (k2 - vh)) / a0,
    b2: (vh - (vb * k) / q + k2) / a0,
    a1: (2 * (k2 - 1)) / a0,
    a2: (1 - k / q + k2) / a0,
  };
}

/**
 * Computes ITU-R BS.1770-4 Stage 2 K-weighting RLB high-pass filter (~38 Hz)
 * for any sample rate via bilinear transform.
 */
function createStage2HighPassCoeffs(sampleRate: number): BiquadCoefficients {
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;

  const k = Math.tan((Math.PI * f0) / sampleRate);
  const k2 = k * k;
  const a0 = 1 + k / q + k2;

  return {
    b0: 1 / a0,
    b1: -2 / a0,
    b2: 1 / a0,
    a1: (2 * (k2 - 1)) / a0,
    a2: (1 - k / q + k2) / a0,
  };
}

/**
 * Applies a Direct Form II Transposed biquad filter to a sample buffer.
 */
function applyBiquad(input: Float32Array, coeffs: BiquadCoefficients): Float32Array {
  const output = new Float32Array(input.length);
  const { b0, b1, b2, a1, a2 } = coeffs;
  let z1 = 0;
  let z2 = 0;

  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    output[i] = y;
  }

  return output;
}

function getChannelWeight(channelIndex: number, totalChannels: number): number {
  if (totalChannels <= 2) return 1.0;
  // Standard 5.1 layout: L, R, C, LFE, Ls, Rs
  if (totalChannels >= 6) {
    if (channelIndex === 3) return 0.0; // LFE excluded per BS.1770-4
    if (channelIndex === 4 || channelIndex === 5) return 1.4125375446227544; // +1.5 dB surround
  }
  return 1.0;
}

/**
 * Measures ITU-R BS.1770-4 / EBU R128 K-weighted integrated loudness in LUFS.
 * Uses 400 ms gating blocks with 100 ms hop (75% overlap), -70 LUFS absolute gate,
 * and -10 LU relative gate. Returns `-Infinity` for digital silence.
 */
export function measureIntegratedLufs(buffer: AudioBuffer): number {
  const numChannels = buffer.numberOfChannels;
  const totalSamples = buffer.length;
  const sampleRate = buffer.sampleRate;

  if (numChannels === 0 || totalSamples === 0 || sampleRate <= 0) {
    return -Infinity;
  }

  const stage1 = createStage1HighShelfCoeffs(sampleRate);
  const stage2 = createStage2HighPassCoeffs(sampleRate);

  const weightedChannels: { data: Float32Array; weight: number }[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const weight = getChannelWeight(ch, numChannels);
    if (weight <= 0) continue;
    const raw = buffer.getChannelData(ch);
    const s1 = applyBiquad(raw, stage1);
    const s2 = applyBiquad(s1, stage2);
    weightedChannels.push({ data: s2, weight });
  }

  if (weightedChannels.length === 0) {
    return -Infinity;
  }

  const blockSamples = Math.max(1, Math.round(0.4 * sampleRate));
  const hopSamples = Math.max(1, Math.round(0.1 * sampleRate));

  const blockPowers: number[] = [];

  if (totalSamples < blockSamples) {
    // Short clip fallback (< 400 ms): measure over available samples
    let power = 0;
    for (const { data, weight } of weightedChannels) {
      let sumSq = 0;
      for (let i = 0; i < totalSamples; i++) {
        const s = data[i];
        sumSq += s * s;
      }
      power += weight * (sumSq / totalSamples);
    }
    if (power > 0) {
      const lufs = -0.691 + 10 * Math.log10(power);
      return lufs > ABSOLUTE_GATE_LUFS ? lufs : -Infinity;
    }
    return -Infinity;
  }

  for (let start = 0; start + blockSamples <= totalSamples; start += hopSamples) {
    const end = start + blockSamples;
    let power = 0;
    for (const { data, weight } of weightedChannels) {
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = data[i];
        sumSq += s * s;
      }
      power += weight * (sumSq / blockSamples);
    }
    blockPowers.push(power);
  }

  // Stage A: Absolute gate (-70 LUFS)
  const absGated: number[] = [];
  let absSum = 0;
  for (let i = 0; i < blockPowers.length; i++) {
    const p = blockPowers[i];
    if (p > 0) {
      const lufs = -0.691 + 10 * Math.log10(p);
      if (lufs > ABSOLUTE_GATE_LUFS) {
        absGated.push(p);
        absSum += p;
      }
    }
  }

  if (absGated.length === 0) {
    return -Infinity;
  }

  // Stage B: Relative gate (-10 LU below ungated absolute-passed average)
  const absMeanPower = absSum / absGated.length;
  const relativeThresholdLufs = -0.691 + 10 * Math.log10(absMeanPower) + RELATIVE_GATE_OFFSET_LU;

  let relSum = 0;
  let relCount = 0;
  for (let i = 0; i < absGated.length; i++) {
    const p = absGated[i];
    const lufs = -0.691 + 10 * Math.log10(p);
    if (lufs > relativeThresholdLufs) {
      relSum += p;
      relCount++;
    }
  }

  if (relCount === 0) {
    return -Infinity;
  }

  const finalPower = relSum / relCount;
  return finalPower > 0 ? -0.691 + 10 * Math.log10(finalPower) : -Infinity;
}

/**
 * Smooth C1-continuous soft-knee brickwall limiter ceiling at -1.0 dBTP.
 */
function applySoftKneeCeiling(sample: number): number {
  const absVal = Math.abs(sample);
  if (absVal <= LIMITER_KNEE_START) {
    return sample;
  }
  const headroom = LIMITER_CEILING_LINEAR - LIMITER_KNEE_START;
  const limited =
    LIMITER_KNEE_START + headroom * Math.tanh((absVal - LIMITER_KNEE_START) / headroom);
  const clamped = Math.min(LIMITER_CEILING_LINEAR, limited);
  return sample < 0 ? -clamped : clamped;
}

/**
 * Normalizes an AudioBuffer in-place to `targetLufs` (gain clamped to ±24 dB).
 * When `applyLimiter` is true, applies a soft-knee `-1.0 dBTP` brickwall ceiling.
 */
export function normalizeAudioBufferLufs(
  buffer: AudioBuffer,
  targetLufs: number,
  applyLimiter: boolean,
): LoudnessNormalizationResult {
  const measuredLufs = measureIntegratedLufs(buffer);
  if (!Number.isFinite(measuredLufs)) {
    return { measuredLufs: -Infinity, gainDb: 0 };
  }

  const rawGainDb = targetLufs - measuredLufs;
  const gainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, rawGainDb));
  const gainLinear = Math.pow(10, gainDb / 20);

  const numChannels = buffer.numberOfChannels;
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    if (applyLimiter) {
      for (let i = 0; i < data.length; i++) {
        data[i] = applySoftKneeCeiling(data[i] * gainLinear);
      }
    } else {
      for (let i = 0; i < data.length; i++) {
        const s = data[i] * gainLinear;
        data[i] = s > 1 ? 1 : s < -1 ? -1 : s;
      }
    }
  }

  return { measuredLufs, gainDb };
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Encodes an AudioBuffer into a valid RIFF/WAVE PCM stereo Blob (16-bit or 24-bit little-endian).
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer, bitDepth: 16 | 24 = 16): Blob {
  const numChannels = 2;
  const sampleRate = Math.round(buffer.sampleRate);
  const numFrames = buffer.length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = numFrames * blockAlign;

  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  // RIFF chunk descriptor
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data sub-chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  const left = buffer.numberOfChannels > 0 ? buffer.getChannelData(0) : new Float32Array(numFrames);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;

  let offset = 44;
  if (bitDepth === 24) {
    for (let i = 0; i < numFrames; i++) {
      const lClamped = Math.max(-1, Math.min(1, left[i]));
      const rClamped = Math.max(-1, Math.min(1, right[i]));

      const lInt = lClamped < 0 ? Math.round(lClamped * 0x800000) : Math.round(lClamped * 0x7fffff);
      const rInt = rClamped < 0 ? Math.round(rClamped * 0x800000) : Math.round(rClamped * 0x7fffff);

      view.setUint8(offset, lInt & 0xff);
      view.setUint8(offset + 1, (lInt >> 8) & 0xff);
      view.setUint8(offset + 2, (lInt >> 16) & 0xff);
      offset += 3;

      view.setUint8(offset, rInt & 0xff);
      view.setUint8(offset + 1, (rInt >> 8) & 0xff);
      view.setUint8(offset + 2, (rInt >> 16) & 0xff);
      offset += 3;
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      const lClamped = Math.max(-1, Math.min(1, left[i]));
      const rClamped = Math.max(-1, Math.min(1, right[i]));

      const lInt = lClamped < 0 ? Math.round(lClamped * 0x8000) : Math.round(lClamped * 0x7fff);
      const rInt = rClamped < 0 ? Math.round(rClamped * 0x8000) : Math.round(rClamped * 0x7fff);

      view.setInt16(offset, lInt, true);
      view.setInt16(offset + 2, rInt, true);
      offset += 4;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
