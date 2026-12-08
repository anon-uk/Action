/**
 * Pure-TypeScript, zero-dependency 256-color GIF89a LZW encoder.
 * Uses a uniform 6×7×6 RGB cube (252 colors) + 4 intermediate grayscale levels
 * for fast, deterministic palette quantization and Netscape 2.0 infinite looping.
 */

const R_LEVELS = 6;
const G_LEVELS = 7;
const B_LEVELS = 6;
const EXTRA_GRAYS = [36, 109, 146, 219] as const;

function buildUniformPalette(): Uint8Array {
  const palette = new Uint8Array(256 * 3);
  let idx = 0;

  for (let r = 0; r < R_LEVELS; r++) {
    const rv = Math.round((r * 255) / (R_LEVELS - 1));
    for (let g = 0; g < G_LEVELS; g++) {
      const gv = Math.round((g * 255) / (G_LEVELS - 1));
      for (let b = 0; b < B_LEVELS; b++) {
        const bv = Math.round((b * 255) / (B_LEVELS - 1));
        palette[idx++] = rv;
        palette[idx++] = gv;
        palette[idx++] = bv;
      }
    }
  }

  for (let i = 0; i < EXTRA_GRAYS.length; i++) {
    const v = EXTRA_GRAYS[i];
    palette[idx++] = v;
    palette[idx++] = v;
    palette[idx++] = v;
  }

  return palette;
}

const GLOBAL_PALETTE = buildUniformPalette();

function quantizeFrame(frame: ImageData, width: number, height: number): Uint8Array {
  const indices = new Uint8Array(width * height);
  const src = frame.data;
  const srcW = frame.width;
  const srcH = frame.height;
  const sameSize = srcW === width && srcH === height;

  for (let y = 0; y < height; y++) {
    const sy = sameSize ? y : Math.min(srcH - 1, Math.floor((y * srcH) / height));
    for (let x = 0; x < width; x++) {
      const sx = sameSize ? x : Math.min(srcW - 1, Math.floor((x * srcW) / width));
      const p = (sy * srcW + sx) * 4;
      const r = src[p];
      const g = src[p + 1];
      const b = src[p + 2];

      const ri = Math.round((r * (R_LEVELS - 1)) / 255);
      const gi = Math.round((g * (G_LEVELS - 1)) / 255);
      const bi = Math.round((b * (B_LEVELS - 1)) / 255);
      let bestIdx = (ri * G_LEVELS + gi) * B_LEVELS + bi;

      // For near-neutral pixels, check if one of the 4 extra grayscale slots is closer
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      if (maxC - minC < 18) {
        const cr = GLOBAL_PALETTE[bestIdx * 3];
        const cg = GLOBAL_PALETTE[bestIdx * 3 + 1];
        const cb = GLOBAL_PALETTE[bestIdx * 3 + 2];
        let bestDist = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);

        for (let k = 0; k < EXTRA_GRAYS.length; k++) {
          const gv = EXTRA_GRAYS[k];
          const dist = (r - gv) * (r - gv) + (g - gv) * (g - gv) + (b - gv) * (b - gv);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = 252 + k;
          }
        }
      }

      indices[y * width + x] = bestIdx;
    }
  }

  return indices;
}

/**
 * Encodes 8-bit indexed pixel data into GIF LZW sub-blocks (min code size = 8).
 */
function lzwEncode(indices: Uint8Array, out: number[]): void {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1; // 257

  out.push(minCodeSize);

  const subBlock: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const flushSubBlock = (): void => {
    if (subBlock.length === 0) return;
    out.push(subBlock.length);
    for (let i = 0; i < subBlock.length; i++) {
      out.push(subBlock[i]);
    }
    subBlock.length = 0;
  };

  const emitCode = (code: number, size: number): void => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      subBlock.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
      if (subBlock.length === 255) {
        flushSubBlock();
      }
    }
  };

  // Flat hash-free dictionary using Map keyed by (prefix << 8) | suffix
  const dict = new Map<number, number>();
  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];

    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const existing = dict.get(key);

      if (existing !== undefined) {
        prefix = existing;
      } else {
        emitCode(prefix, codeSize);

        if (nextCode < 4096) {
          dict.set(key, nextCode);
          if (nextCode === 1 << codeSize && codeSize < 12) {
            codeSize++;
          }
          nextCode++;
        } else {
          emitCode(clearCode, codeSize);
          dict.clear();
          nextCode = eoiCode + 1;
          codeSize = minCodeSize + 1;
        }

        prefix = k;
      }
    }

    emitCode(prefix, codeSize);
  }

  emitCode(eoiCode, codeSize);

  if (bitCount > 0) {
    subBlock.push(bitBuf & 0xff);
  }
  flushSubBlock();
  out.push(0x00); // Block terminator
}

function pushU16LE(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff);
}

/**
 * Encodes an array of RGBA `ImageData` frames into a looping 256-color GIF89a Blob.
 * @param frames Ordered sequence of video frames
 * @param width Output GIF width in pixels
 * @param height Output GIF height in pixels
 * @param delayCs Delay per frame in centiseconds (1/100 s, e.g. `7` ≈ 15 fps)
 */
export function encodeFramesToGif(
  frames: ImageData[],
  width: number,
  height: number,
  delayCs: number,
): Blob {
  const safeW = Math.max(1, Math.min(65535, Math.round(width)));
  const safeH = Math.max(1, Math.min(65535, Math.round(height)));
  const safeDelay = Math.max(1, Math.min(65535, Math.round(delayCs)));

  const out: number[] = [];

  // GIF89a Header
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

  // Logical Screen Descriptor (Global Color Table = 256 entries -> packed 0xF7)
  pushU16LE(out, safeW);
  pushU16LE(out, safeH);
  out.push(0xf7, 0x00, 0x00);

  // Global Color Table (768 bytes)
  for (let i = 0; i < GLOBAL_PALETTE.length; i++) {
    out.push(GLOBAL_PALETTE[i]);
  }

  // Netscape 2.0 Application Extension for infinite looping
  out.push(
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, // "NETSCAPE2.0"
    0x03, 0x01, 0x00, 0x00, 0x00,
  );

  for (let f = 0; f < frames.length; f++) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x04);
    pushU16LE(out, safeDelay);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    pushU16LE(out, 0);
    pushU16LE(out, 0);
    pushU16LE(out, safeW);
    pushU16LE(out, safeH);
    out.push(0x00); // No local color table, non-interlaced

    const indexed = quantizeFrame(frames[f], safeW, safeH);
    lzwEncode(indexed, out);
  }

  // GIF Trailer
  out.push(0x3b);

  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}
