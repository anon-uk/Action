import type { ColorCurves, CubeLutData } from '../types/editor';
import { clamp } from '../utils/timecode';

/**
 * Parses a standard Adobe / DaVinci Resolve .cube 3D LUT file into a compact
 * structure ready for fast trilinear interpolation on canvas ImageData.
 */
export function parseCubeLut(text: string, fallbackName = 'Custom LUT'): CubeLutData | null {
  const lines = text.split(/\r?\n/);
  let title = fallbackName.replace(/\.cube$/i, '');
  let size = 0;
  const triplets: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.toUpperCase().startsWith('TITLE')) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m && m[1]) title = m[1].trim();
      continue;
    }
    if (line.toUpperCase().startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = parseInt(parts[1] || '0', 10);
      continue;
    }
    if (
      line.toUpperCase().startsWith('DOMAIN_MIN') ||
      line.toUpperCase().startsWith('DOMAIN_MAX') ||
      line.toUpperCase().startsWith('LUT_1D_SIZE')
    ) {
      continue;
    }
    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= 3 && Number.isFinite(nums[0]) && Number.isFinite(nums[1]) && Number.isFinite(nums[2])) {
      triplets.push(clamp(nums[0], 0, 1), clamp(nums[1], 0, 1), clamp(nums[2], 0, 1));
    }
  }

  if (size < 2 || triplets.length < size * size * size * 3) {
    return null;
  }

  return {
    name: title,
    size,
    data: triplets.slice(0, size * size * size * 3),
    intensity: 100,
  };
}

/**
 * Evaluates a monotone piecewise cubic Hermite spline (or linear fallback)
 * from sorted normalized control points [[x, y], ...] into a 256-entry LUT.
 */
export function buildCurveTable(points: [number, number][] | undefined): Uint8Array | null {
  if (!points || points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a[0] - b[0]);

  // Check if identity curve (no-op optimization)
  const isIdentity = sorted.every(([x, y]) => Math.abs(x - y) < 0.005);
  if (isIdentity) return null;

  const n = sorted.length;
  const xs = sorted.map((p) => clamp(p[0], 0, 1));
  const ys = sorted.map((p) => clamp(p[1], 0, 1));

  // Fritsch-Carlson monotone cubic tangents
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(0.0001, xs[i + 1] - xs[i]);
    slopes.push((ys[i + 1] - ys[i]) / dx);
  }
  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) * 0.5;
    }
  }

  const table = new Uint8Array(256);
  for (let idx = 0; idx < 256; idx++) {
    const x = idx / 255;
    if (x <= xs[0]) {
      table[idx] = Math.round(clamp(ys[0], 0, 1) * 255);
      continue;
    }
    if (x >= xs[n - 1]) {
      table[idx] = Math.round(clamp(ys[n - 1], 0, 1) * 255);
      continue;
    }
    let seg = 0;
    for (let i = 0; i < n - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        seg = i;
        break;
      }
    }
    const h = Math.max(0.0001, xs[seg + 1] - xs[seg]);
    const t = (x - xs[seg]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * ys[seg] + h10 * h * tangents[seg] + h01 * ys[seg + 1] + h11 * h * tangents[seg + 1];
    table[idx] = Math.round(clamp(y, 0, 1) * 255);
  }
  return table;
}

export function hasActiveCurvesOrLut(curves?: ColorCurves, lut?: CubeLutData | null): boolean {
  if (lut && lut.size >= 2 && lut.intensity > 0) return true;
  if (!curves) return false;
  return Boolean(
    buildCurveTable(curves.luma) ||
      buildCurveTable(curves.r) ||
      buildCurveTable(curves.g) ||
      buildCurveTable(curves.b)
  );
}

/**
 * Applies RGB/Luma Curves and/or 3D .cube LUT directly to Canvas2D ImageData.
 */
export function applyCurvesAndLutToImageData(
  imageData: ImageData,
  curves?: ColorCurves,
  lut?: CubeLutData | null
): void {
  const lumaT = buildCurveTable(curves?.luma);
  const rT = buildCurveTable(curves?.r);
  const gT = buildCurveTable(curves?.g);
  const bT = buildCurveTable(curves?.b);
  const hasLut = Boolean(lut && lut.size >= 2 && lut.intensity > 0);
  if (!lumaT && !rT && !gT && !bT && !hasLut) return;

  const px = imageData.data;
  const lutSize = lut?.size ?? 0;
  const lutMax = lutSize - 1;
  const lutData = lut?.data;
  const lutAmt = hasLut ? clamp((lut?.intensity ?? 100) / 100, 0, 1) : 0;

  for (let i = 0; i < px.length; i += 4) {
    let r = px[i];
    let g = px[i + 1];
    let b = px[i + 2];

    // 1. Luma master curve
    if (lumaT) {
      r = lumaT[r];
      g = lumaT[g];
      b = lumaT[b];
    }
    // 2. Per-channel RGB curves
    if (rT) r = rT[r];
    if (gT) g = gT[g];
    if (bT) b = bT[b];

    // 3. 3D .cube LUT (nearest-trilinear fast lookup)
    if (hasLut && lutData) {
      const rf = (r / 255) * lutMax;
      const gf = (g / 255) * lutMax;
      const bf = (b / 255) * lutMax;

      const r0 = Math.floor(rf);
      const g0 = Math.floor(gf);
      const b0 = Math.floor(bf);
      const r1 = Math.min(lutMax, r0 + 1);
      const g1 = Math.min(lutMax, g0 + 1);
      const b1 = Math.min(lutMax, b0 + 1);

      const dr = rf - r0;
      const dg = gf - g0;
      const db = bf - b0;

      const idx000 = (b0 * lutSize * lutSize + g0 * lutSize + r0) * 3;
      const idx100 = (b0 * lutSize * lutSize + g0 * lutSize + r1) * 3;
      const idx010 = (b0 * lutSize * lutSize + g1 * lutSize + r0) * 3;
      const idx001 = (b1 * lutSize * lutSize + g0 * lutSize + r0) * 3;

      const lr =
        (lutData[idx000] * (1 - dr) + lutData[idx100] * dr) * (1 - dg) * (1 - db) +
        lutData[idx010] * dg * (1 - db) +
        lutData[idx001] * db;
      const lg =
        (lutData[idx000 + 1] * (1 - dr) + lutData[idx100 + 1] * dr) * (1 - dg) * (1 - db) +
        lutData[idx010 + 1] * dg * (1 - db) +
        lutData[idx001 + 1] * db;
      const lb =
        (lutData[idx000 + 2] * (1 - dr) + lutData[idx100 + 2] * dr) * (1 - dg) * (1 - db) +
        lutData[idx010 + 2] * dg * (1 - db) +
        lutData[idx001 + 2] * db;

      r = Math.round(r * (1 - lutAmt) + clamp(lr, 0, 1) * 255 * lutAmt);
      g = Math.round(g * (1 - lutAmt) + clamp(lg, 0, 1) * 255 * lutAmt);
      b = Math.round(b * (1 - lutAmt) + clamp(lb, 0, 1) * 255 * lutAmt);
    }

    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
}
