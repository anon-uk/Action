/**
 * Zero-dependency WebGL2 Color Grading, FX, Keying, Masking & Transition Compositor for Action.
 * 100% Chrome Extension MV3 CSP compliant (no eval, no new Function, no dynamic codegen).
 * Gracefully returns null / false if WebGL2 is unavailable or context is lost so Canvas2D fallback works seamlessly.
 */

import {
  TRANSITION_VERTEX_SHADER,
  buildTransitionFragmentShader,
  hasGlTransition,
} from './glTransitions';

export type GlImageSource =
  | HTMLVideoElement
  | HTMLCanvasElement
  | HTMLImageElement
  | ImageBitmap
  | OffscreenCanvas
  | ImageData;

export interface GlColorWheel {
  x: number; // -1..1
  y: number; // -1..1
  luma: number; // -1..1
}

export interface GlColorGradeInput {
  enabled?: boolean;
  exposure?: number; // -100..100
  contrast?: number; // -100..100
  saturation?: number; // -100..100
  temperature?: number; // -100..100
  global?: GlColorWheel;
  shadows?: GlColorWheel;
  midtones?: GlColorWheel;
  highlights?: GlColorWheel;
}

export interface GlCurvesTables {
  luma?: Uint8Array | null;
  r?: Uint8Array | null;
  g?: Uint8Array | null;
  b?: Uint8Array | null;
}

export interface GlCubeLut {
  size: number;
  data: number[] | Float32Array;
  /** 0..100 (matches CubeLutData.intensity) */
  intensity: number;
}

export interface GlChromaKeyParams {
  enabled?: boolean;
  /** Hex string (e.g. '#00ff00') or normalized RGB tuple [0..1, 0..1, 0..1] */
  color?: string | [number, number, number];
  /** 0..1 (or 0..100 if > 1) */
  tolerance?: number;
  /** 0..1 (or 0..100 if > 1) */
  softness?: number;
  /** 0..1 (or 0..100 if > 1) */
  spillSuppression?: number;
}

export interface GlLumaKeyParams {
  enabled?: boolean;
  /** 0..1 (or 0..100 if > 1) */
  threshold?: number;
  /** 0..1 (or 0..100 if > 1) */
  softness?: number;
  invert?: boolean;
}

export interface GlShapeMaskParams {
  enabled?: boolean;
  shape?: 'rectangle' | 'ellipse';
  /** Normalized center X (0..1, default 0.5) */
  x?: number;
  /** Normalized center Y in top-down canvas coordinates (0..1, default 0.5) */
  y?: number;
  /** Normalized width (0..1, default 0.6) */
  width?: number;
  /** Normalized height (0..1, default 0.6) */
  height?: number;
  /** Normalized edge feather (0..1, default 0.05) */
  feather?: number;
  /** Rotation in degrees (default 0) */
  rotation?: number;
  invert?: boolean;
}

export interface GlEffectParam {
  type: string;
  enabled?: boolean;
  /** 0..100 (matches ClipEffect.intensity) */
  intensity?: number;
  /** Optional effect-specific tuning parameters */
  params?: Record<string, number | string | boolean>;
}

export interface GlBroadcastSafeParams {
  enabled?: boolean;
  showZebra?: boolean;
  /** Luminance threshold in 0..1 for zebra overlay (default 0.9216 = 235/255) */
  zebraThreshold?: number;
}

export interface GlGradeParams {
  color?: GlColorGradeInput | null;
  curvesTables?: GlCurvesTables | null;
  lut?: GlCubeLut | null;
  chromaKey?: GlChromaKeyParams | null;
  lumaKey?: GlLumaKeyParams | null;
  shapeMask?: GlShapeMaskParams | null;
  effects?: GlEffectParam[];
  /** Current timeline/clip time in seconds (for animated grain, VHS, glitch, wave, zebra) */
  time?: number;
  broadcastSafe?: boolean | GlBroadcastSafeParams | null;
}

export interface GlTransitionOptions {
  dir?: [number, number];
  blur?: number;
  intensity?: number;
  color?: [number, number, number] | string;
}

interface CachedProgram {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

interface PingPongFbo {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

const UBER_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform sampler2D uCurves; // 256x1 RGBA8: r=R, g=G, b=B, a=Luma
uniform sampler3D uLut3D;

uniform vec2 uResolution;
uniform float uTime;

// Color Grade (Exposure / Contrast / Saturation / Temperature + 3-way Lift/Gamma/Gain + Global)
uniform int uColorEnabled;
uniform float uExposure;     // -1..1
uniform float uContrast;     // -1..1
uniform float uSaturation;   // -1..1
uniform float uTemperature;  // -1..1
uniform vec3 uGlobalRgb;     // tint offset
uniform float uGlobalLuma;
uniform vec3 uLiftRgb;       // shadows
uniform float uLiftLuma;
uniform vec3 uGammaRgb;      // midtones
uniform float uGammaLuma;
uniform vec3 uGainRgb;       // highlights
uniform float uGainLuma;

// Curves & 3D LUT
uniform int uHasCurves;
uniform float uLutSize;
uniform float uLutIntensity;

// Chroma Key & Luma Key
uniform int uChromaKeyEnabled;
uniform vec3 uChromaKeyColor;
uniform float uChromaTolerance;
uniform float uChromaSoftness;
uniform float uChromaSpill;

uniform int uLumaKeyEnabled;
uniform float uLumaThreshold;
uniform float uLumaSoftness;
uniform int uLumaInvert;

// Shape Mask
uniform int uMaskEnabled;
uniform int uMaskShape;      // 0 = rectangle, 1 = ellipse
uniform vec4 uMaskRect;      // centerX, centerY (top-down), halfW, halfH
uniform float uMaskFeather;
uniform float uMaskRotation; // radians
uniform int uMaskInvert;

// GPU Effects intensities (0.0 = off, >0.0 = active 0..1)
uniform float uFxVignette;
uniform float uFxFilmGrain;
uniform float uFxChromatic;
uniform float uFxVhsCrt;
uniform float uFxGlitchRgb;
uniform float uFxLensDistortion;
uniform float uFxDuotone;
uniform vec3 uDuotoneDark;
uniform vec3 uDuotoneLight;
uniform float uFxColorIsolation;
uniform float uColorIsoHue;       // 0..1
uniform float uColorIsoWidth;     // 0..0.5
uniform float uFxHalftone;
uniform float uFxPixelate;
uniform float uFxWaveWarp;
uniform float uFxSharpen;
uniform float uFxGlowHalation;
uniform float uFxGaussianBlur;
uniform float uFxBlackAndWhite;
uniform float uFxSepia;
uniform float uFxLetterbox;
uniform float uFxMirrorFlip;      // 0 = off; mode in uMirrorMode
uniform int uMirrorMode;          // 1 = mirrorX, 2 = flipX, 3 = flipY, 4 = quadMirror

// Broadcast Safe + Zebra
uniform int uBroadcastSafe;
uniform int uBroadcastZebra;
uniform float uZebraThreshold;

const float PI = 3.14159265359;
const vec3 LUMA_REC709 = vec3(0.2126, 0.7152, 0.0722);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 rgb2ycbcr(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = (c.b - y) * 0.564 + 0.5;
  float cr = (c.r - y) * 0.713 + 0.5;
  return vec3(y, cb, cr);
}

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec4 sampleSource(vec2 uv) {
  return texture(uSource, clamp(uv, 0.0, 1.0));
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));

  // 1. Mirror / Flip
  if (uFxMirrorFlip > 0.001) {
    if (uMirrorMode == 1) {
      uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x;
    } else if (uMirrorMode == 2) {
      uv.x = 1.0 - uv.x;
    } else if (uMirrorMode == 3) {
      uv.y = 1.0 - uv.y;
    } else {
      uv = abs(uv - 0.5) * 2.0;
      uv = 1.0 - uv * 0.5;
    }
  }

  // 2. Brown-Conrady Radial Lens Distortion
  float lensOutside = 0.0;
  if (abs(uFxLensDistortion) > 0.001) {
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    float r2 = dot(p, p);
    float k1 = uFxLensDistortion * 0.45;
    float k2 = uFxLensDistortion * 0.18;
    vec2 warped = p * (1.0 + k1 * r2 + k2 * r2 * r2);
    uv = warped / vec2(aspect, 1.0) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      lensOutside = 1.0;
    }
  }

  // 3. VHS / CRT subtle barrel warp + horizontal line jitter
  float vhsScan = 1.0;
  if (uFxVhsCrt > 0.001) {
    vec2 crt = uv * 2.0 - 1.0;
    crt *= 1.0 + dot(crt, crt) * 0.055 * uFxVhsCrt;
    uv = crt * 0.5 + 0.5;
    float lineIdx = floor(uv.y * 240.0);
    float jitterSeed = floor(uTime * 30.0);
    float bandNoise = hash12(vec2(lineIdx, jitterSeed));
    float tear = step(0.96 - uFxVhsCrt * 0.06, bandNoise) * (bandNoise - 0.5) * 0.04 * uFxVhsCrt;
    float wobble = sin(uv.y * 45.0 + uTime * 9.0) * 0.0015 * uFxVhsCrt;
    uv.x += tear + wobble;
    vhsScan = 1.0 - (0.5 + 0.5 * sin(uv.y * uResolution.y * PI * 0.75)) * 0.24 * uFxVhsCrt;
  }

  // 4. Wave Warp
  if (uFxWaveWarp > 0.001) {
    float amp = 0.028 * uFxWaveWarp;
    uv.x += sin(uv.y * 18.0 + uTime * 4.2) * amp;
    uv.y += cos(uv.x * 14.0 + uTime * 3.1) * amp * 0.55;
  }

  // 5. Pixelate
  if (uFxPixelate > 0.001) {
    float cellPx = mix(2.0, 44.0, uFxPixelate);
    vec2 grid = max(vec2(1.0), floor(uResolution / cellPx));
    uv = (floor(uv * grid) + 0.5) / grid;
  }

  // 6. Glitch RGB block displacement
  float glitchShiftR = 0.0;
  float glitchShiftB = 0.0;
  if (uFxGlitchRgb > 0.001) {
    float tStep = floor(uTime * 18.0);
    float blockY = floor(uv.y * 24.0);
    float trigger = step(0.65 - uFxGlitchRgb * 0.35, hash12(vec2(blockY, tStep)));
    float disp = (hash12(vec2(blockY + 7.1, tStep)) - 0.5) * 0.09 * uFxGlitchRgb * trigger;
    uv.x += disp;
    glitchShiftR = (0.006 + 0.016 * trigger) * uFxGlitchRgb;
    glitchShiftB = -(0.006 + 0.014 * trigger) * uFxGlitchRgb;
  }

  // 7. Base Sampling (with Chromatic / VHS chroma bleed / Glitch RGB split / Blur / Sharpen / Halation)
  vec4 baseSample = sampleSource(uv);
  vec3 col = baseSample.rgb;
  float alpha = baseSample.a;

  if (uFxGaussianBlur > 0.001) {
    float r = uFxGaussianBlur * 7.0;
    vec3 blurAcc = col * 0.227027;
    vec2 off1 = vec2(1.3846153846) * texel * r;
    vec2 off2 = vec2(3.2307692308) * texel * r;
    blurAcc += (sampleSource(uv + vec2(off1.x, 0.0)).rgb + sampleSource(uv - vec2(off1.x, 0.0)).rgb) * 0.158108;
    blurAcc += (sampleSource(uv + vec2(0.0, off1.y)).rgb + sampleSource(uv - vec2(0.0, off1.y)).rgb) * 0.158108;
    blurAcc += (sampleSource(uv + vec2(off2.x, off2.y)).rgb + sampleSource(uv - vec2(off2.x, off2.y)).rgb) * 0.035135;
    blurAcc += (sampleSource(uv + vec2(off2.x, -off2.y)).rgb + sampleSource(uv - vec2(off2.x, -off2.y)).rgb) * 0.035135;
    col = blurAcc;
  }

  if (uFxChromatic > 0.001 || uFxVhsCrt > 0.001 || uFxGlitchRgb > 0.001) {
    vec2 radial = (uv - 0.5) * uFxChromatic * 0.022;
    float vhsChroma = uFxVhsCrt * 0.006;
    vec2 rOff = radial + vec2(vhsChroma + glitchShiftR, 0.0);
    vec2 bOff = -radial + vec2(-vhsChroma + glitchShiftB, 0.0);
    col.r = sampleSource(uv + rOff).r;
    col.b = sampleSource(uv + bOff).b;
  }

  if (uFxSharpen > 0.001) {
    vec3 blurN = (
      sampleSource(uv + vec2(texel.x, 0.0)).rgb +
      sampleSource(uv - vec2(texel.x, 0.0)).rgb +
      sampleSource(uv + vec2(0.0, texel.y)).rgb +
      sampleSource(uv - vec2(0.0, texel.y)).rgb
    ) * 0.25;
    col = clamp(col + (col - blurN) * (uFxSharpen * 2.2), 0.0, 1.0);
  }

  if (uFxGlowHalation > 0.001) {
    vec3 glow = vec3(0.0);
    float rad = (3.0 + uFxGlowHalation * 11.0);
    for (int i = 0; i < 8; i++) {
      float ang = float(i) * (PI * 0.25);
      vec2 off = vec2(cos(ang), sin(ang)) * texel * rad;
      vec3 s = sampleSource(uv + off).rgb;
      float l = dot(s, LUMA_REC709);
      glow += s * smoothstep(0.55, 1.0, l);
    }
    glow /= 8.0;
    vec3 halationTint = vec3(1.0, 0.78, 0.62);
    col = clamp(col + glow * halationTint * (uFxGlowHalation * 1.1), 0.0, 1.0);
  }

  // 8. Chroma Key (YCbCr distance + luminance-preserving spill suppression) — run on ungraded source color
  if (uChromaKeyEnabled == 1) {
    vec3 pxYcc = rgb2ycbcr(col);
    vec3 keyYcc = rgb2ycbcr(uChromaKeyColor);
    float chromaDist = distance(pxYcc.yz, keyYcc.yz);
    float edge0 = max(0.001, uChromaTolerance * 0.5);
    float edge1 = edge0 + max(0.005, uChromaSoftness * 0.35);
    float keyAlpha = smoothstep(edge0, edge1, chromaDist);
    alpha *= keyAlpha;

    // Luminance-preserving spill suppression near key chroma
    if (uChromaSpill > 0.001) {
      float spillZone = 1.0 - smoothstep(edge0, edge1 + 0.16, chromaDist);
      float origLuma = dot(col, LUMA_REC709);
      vec3 neutral = vec3(origLuma);
      col = mix(col, neutral, spillZone * uChromaSpill * 0.85);
    }
  }

  // 9. Luma Key
  if (uLumaKeyEnabled == 1) {
    float luma = dot(col, LUMA_REC709);
    float soft = max(0.004, uLumaSoftness * 0.4);
    float mask = smoothstep(uLumaThreshold - soft, uLumaThreshold + soft, luma);
    if (uLumaInvert == 1) {
      mask = 1.0 - mask;
    }
    alpha *= mask;
  }

  // 10. True 3-Way Color Grade (Exposure, Temperature, Lift / Gamma / Gain, Contrast, Saturation)
  if (uColorEnabled == 1) {
    // Photographic Exposure (stops)
    col *= exp2(uExposure * 2.0);

    // Color Temperature (warm/cool white balance)
    if (abs(uTemperature) > 0.001) {
      vec3 tempMul = vec3(
        1.0 + uTemperature * 0.24,
        1.0 + uTemperature * 0.04,
        1.0 - uTemperature * 0.24
      );
      float preLuma = dot(col, LUMA_REC709);
      col *= tempMul;
      float postLuma = max(0.0001, dot(col, LUMA_REC709));
      col *= mix(1.0, preLuma / postLuma, 0.55);
    }

    // Shadows (Lift) — weighted toward dark tones
    vec3 liftOffset = uLiftRgb * 0.32 + vec3(uLiftLuma * 0.28);
    col = col + liftOffset * (1.0 - clamp(col, 0.0, 1.0));

    // Midtones (Gamma) — power curve
    vec3 gammaExp = clamp(vec3(1.0) + uGammaRgb * 0.45 + vec3(uGammaLuma * 0.55), vec3(0.25), vec3(3.0));
    col = pow(max(col, vec3(0.0001)), 1.0 / gammaExp);

    // Highlights (Gain) + Global Master
    vec3 gainMul = max(vec3(0.05), vec3(1.0) + uGainRgb * 0.45 + vec3(uGainLuma * 0.45) + uGlobalRgb * 0.35 + vec3(uGlobalLuma * 0.35));
    col *= gainMul;

    // Contrast around 0.5 pivot
    float contrastFactor = max(0.05, 1.0 + uContrast * 0.95);
    col = (col - 0.5) * contrastFactor + 0.5;

    // Saturation (Rec.709 luminance)
    float luma = dot(col, LUMA_REC709);
    float satFactor = max(0.0, 1.0 + uSaturation);
    col = mix(vec3(luma), col, satFactor);

    col = clamp(col, 0.0, 1.0);
  }

  // 11. 256x1 RGBA8 RGB + Luma Curves Lookup (Luma master first, then R/G/B — matches lutParser.ts)
  if (uHasCurves == 1) {
    float lr = texture(uCurves, vec2((col.r * 255.0 + 0.5) / 256.0, 0.5)).a;
    float lg = texture(uCurves, vec2((col.g * 255.0 + 0.5) / 256.0, 0.5)).a;
    float lb = texture(uCurves, vec2((col.b * 255.0 + 0.5) / 256.0, 0.5)).a;
    col.r = texture(uCurves, vec2((lr * 255.0 + 0.5) / 256.0, 0.5)).r;
    col.g = texture(uCurves, vec2((lg * 255.0 + 0.5) / 256.0, 0.5)).g;
    col.b = texture(uCurves, vec2((lb * 255.0 + 0.5) / 256.0, 0.5)).b;
  }

  // 12. True Hardware TEXTURE_3D .cube LUT with half-texel inset trilinear sampling
  if (uLutSize >= 2.0 && uLutIntensity > 0.001) {
    float scale = (uLutSize - 1.0) / uLutSize;
    float offset = 0.5 / uLutSize;
    vec3 lutCoord = clamp(col, 0.0, 1.0) * scale + offset;
    vec3 lutCol = texture(uLut3D, lutCoord).rgb;
    col = mix(col, lutCol, uLutIntensity);
  }

  // 13. Post-Grade Stylized GPU Effects
  if (uFxBlackAndWhite > 0.001) {
    float bw = dot(col, LUMA_REC709);
    bw = clamp((bw - 0.5) * (1.0 + uFxBlackAndWhite * 0.18) + 0.5, 0.0, 1.0);
    col = mix(col, vec3(bw), uFxBlackAndWhite);
  }

  if (uFxSepia > 0.001) {
    vec3 sep = vec3(
      dot(col, vec3(0.393, 0.769, 0.189)),
      dot(col, vec3(0.349, 0.686, 0.168)),
      dot(col, vec3(0.272, 0.534, 0.131))
    );
    col = mix(col, clamp(sep, 0.0, 1.0), uFxSepia);
  }

  if (uFxDuotone > 0.001) {
    float l = dot(col, LUMA_REC709);
    vec3 duo = mix(uDuotoneDark, uDuotoneLight, smoothstep(0.05, 0.95, l));
    col = mix(col, duo, uFxDuotone);
  }

  if (uFxColorIsolation > 0.001) {
    vec3 hsv = rgb2hsv(col);
    float dh = abs(hsv.x - uColorIsoHue);
    dh = min(dh, 1.0 - dh);
    float keep = 1.0 - smoothstep(uColorIsoWidth * 0.5, uColorIsoWidth, dh);
    keep *= smoothstep(0.08, 0.22, hsv.y);
    vec3 gray = vec3(dot(col, LUMA_REC709));
    col = mix(col, mix(gray, col, keep), uFxColorIsolation);
  }

  if (uFxHalftone > 0.001) {
    float dotScale = mix(140.0, 48.0, uFxHalftone);
    float ang = 0.52359877; // 30 deg screen angle
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 p = mat2(ca, -sa, sa, ca) * (uv * vec2(aspect, 1.0) * dotScale);
    vec2 cell = fract(p) - 0.5;
    float luma = dot(col, LUMA_REC709);
    float radius = sqrt(clamp(1.0 - luma, 0.0, 1.0)) * 0.52;
    float dotMask = smoothstep(radius + 0.06, radius - 0.06, length(cell));
    vec3 ht = mix(col * 1.08, col * 0.12, dotMask);
    col = mix(col, clamp(ht, 0.0, 1.0), uFxHalftone);
  }

  if (uFxVhsCrt > 0.001) {
    col *= vhsScan;
    float vhsNoise = (hash12(gl_FragCoord.xy + fract(uTime) * 317.0) - 0.5) * 0.09 * uFxVhsCrt;
    col = clamp(col + vhsNoise, 0.0, 1.0);
  }

  if (uFxFilmGrain > 0.001) {
    float seed = floor(uTime * 24.0);
    float n = hash12(gl_FragCoord.xy + vec2(seed * 17.13, seed * 31.71)) - 0.5;
    float luma = dot(col, LUMA_REC709);
    // Midtone-weighted organic film grain
    float weight = 1.0 - abs(luma - 0.5) * 1.1;
    col = clamp(col + n * uFxFilmGrain * 0.26 * max(0.35, weight), 0.0, 1.0);
  }

  if (uFxVignette > 0.001) {
    vec2 vigUv = (vUv - 0.5) * vec2(aspect, 1.0);
    float dist = length(vigUv) / max(0.5, length(vec2(0.5 * aspect, 0.5)));
    float vig = smoothstep(0.42, 1.12, dist);
    col *= 1.0 - vig * uFxVignette * 0.85;
  }

  // Lens distortion out-of-bounds black border
  if (lensOutside > 0.5) {
    col = vec3(0.0);
  }

  // Letterbox bars (cinema widescreen)
  if (uFxLetterbox > 0.001) {
    float bar = 0.125 * uFxLetterbox;
    if (vUv.y < bar || vUv.y > 1.0 - bar) {
      col = vec3(0.0);
    }
  }

  // 14. Broadcast Safe (Rec.709 16..235 legal range + optional animated diagonal zebra stripes)
  if (uBroadcastSafe == 1) {
    float luma = dot(col, LUMA_REC709);
    float overBright = step(uZebraThreshold, luma) + step(0.995, max(col.r, max(col.g, col.b)));
    float underBlack = step(luma, 0.0627);
    col = clamp(col, vec3(16.0 / 255.0), vec3(235.0 / 255.0));
    if (uBroadcastZebra == 1 && (overBright > 0.5 || underBlack > 0.5)) {
      float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) * 0.0625 - uTime * 2.5));
      vec3 zebraCol = overBright > 0.5 ? vec3(1.0, 0.22, 0.22) : vec3(0.22, 0.55, 1.0);
      col = mix(col, zebraCol, stripe * 0.72);
    }
  }

  // 15. Shape Mask (Rectangle / Ellipse + Feather + Invert)
  if (uMaskEnabled == 1) {
    // Convert WebGL bottom-up vUv to top-down coordinates matching Canvas2D UI
    vec2 topDown = vec2(vUv.x, 1.0 - vUv.y);
    vec2 p = topDown - uMaskRect.xy;
    float c = cos(-uMaskRotation);
    float s = sin(-uMaskRotation);
    p = mat2(c, -s, s, c) * p;
    vec2 halfSize = max(vec2(0.001), uMaskRect.zw);
    float feather = max(0.001, uMaskFeather);
    float maskVal = 1.0;
    if (uMaskShape == 1) {
      // Ellipse
      float d = length(p / halfSize) - 1.0;
      maskVal = 1.0 - smoothstep(-feather, feather, d);
    } else {
      // Rectangle (signed distance)
      vec2 q = abs(p) - halfSize;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      maskVal = 1.0 - smoothstep(-feather, feather, d);
    }
    if (uMaskInvert == 1) {
      maskVal = 1.0 - maskVal;
    }
    alpha *= maskVal;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
}
`;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function normalizeUnit(v: number | undefined, fallback: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return v > 1 ? clamp01(v / 100) : clamp01(v);
}

function parseColorRgb(
  color: string | [number, number, number] | undefined,
  fallback: [number, number, number]
): [number, number, number] {
  if (!color) return fallback;
  if (Array.isArray(color)) {
    const scale = color[0] > 1 || color[1] > 1 || color[2] > 1 ? 1 / 255 : 1;
    return [clamp01(color[0] * scale), clamp01(color[1] * scale), clamp01(color[2] * scale)];
  }
  const hex = color.trim().replace(/^#/, '');
  if (hex.length === 3) {
    const r = parseInt(hex[0] + hex[0], 16) / 255;
    const g = parseInt(hex[1] + hex[1], 16) / 255;
    const b = parseInt(hex[2] + hex[2], 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (hex.length >= 6) {
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return fallback;
}

/**
 * Converts a 2D Color Wheel offset (x, y in -1..1) into a balanced RGB chromatic vector
 * (zero-sum across R/G/B so wheel hue shifts don't artificially crush or blow out luma).
 */
function wheelToRgb(wheel: GlColorWheel | undefined): [number, number, number, number] {
  if (!wheel) return [0, 0, 0, 0];
  const x = Number.isFinite(wheel.x) ? Math.max(-1, Math.min(1, wheel.x)) : 0;
  const y = Number.isFinite(wheel.y) ? Math.max(-1, Math.min(1, wheel.y)) : 0;
  const luma = Number.isFinite(wheel.luma) ? Math.max(-1, Math.min(1, wheel.luma)) : 0;
  if (Math.abs(x) < 0.001 && Math.abs(y) < 0.001) {
    return [0, 0, 0, luma];
  }
  // Standard color wheel: +x = Red/Warm, -x = Cyan, +y = Yellow/Green-ish, -y = Blue/Magenta
  const r = x * 0.85 - y * 0.25;
  const g = -x * 0.35 + y * 0.78;
  const b = -x * 0.50 - y * 0.53;
  return [r, g, b, luma];
}

export class WebGL2Compositor {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private unavailable = false;
  private contextLost = false;
  private width = 0;
  private height = 0;

  private quadVao: WebGLVertexArrayObject | null = null;
  private quadVbo: WebGLBuffer | null = null;

  private programCache = new Map<string, CachedProgram>();

  // Reusable textures
  private sourceTex: WebGLTexture | null = null;
  private fromTex: WebGLTexture | null = null;
  private toTex: WebGLTexture | null = null;
  private curvesTex: WebGLTexture | null = null;
  private lut3dTex: WebGLTexture | null = null;

  // Dynamic ping-pong FBO pool sized to (width, height)
  private fboPool: [PingPongFbo, PingPongFbo] | null = null;
  private fboWidth = 0;
  private fboHeight = 0;

  // Upload deduplication caches
  private lastCurvesKey: {
    luma?: Uint8Array | null;
    r?: Uint8Array | null;
    g?: Uint8Array | null;
    b?: Uint8Array | null;
  } | null = null;
  private curvesPixels = new Uint8Array(256 * 4);
  private lastLutRef: (number[] | Float32Array) | null = null;
  private lastLutSize = 0;

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.clearHandlesOnly();
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.clearHandlesOnly();
    if (this.gl) {
      this.initStaticResources(this.gl);
    }
  };

  /**
   * Returns true if WebGL2 is initialized (or can be initialized) and not currently context-lost.
   */
  public isAvailable(): boolean {
    if (this.unavailable || this.contextLost) return false;
    if (this.gl) return true;
    return this.ensureContext(2, 2) !== null;
  }

  /**
   * Returns the internal offscreen WebGL2 canvas (if initialized).
   */
  public getCanvas(): HTMLCanvasElement | null {
    return this.canvas;
  }

  /**
   * Releases all GPU resources and detaches event listeners.
   */
  public dispose(): void {
    const gl = this.gl;
    if (gl && !this.contextLost) {
      for (const entry of this.programCache.values()) {
        gl.deleteProgram(entry.program);
      }
      if (this.quadVbo) gl.deleteBuffer(this.quadVbo);
      if (this.quadVao) gl.deleteVertexArray(this.quadVao);
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.fromTex) gl.deleteTexture(this.fromTex);
      if (this.toTex) gl.deleteTexture(this.toTex);
      if (this.curvesTex) gl.deleteTexture(this.curvesTex);
      if (this.lut3dTex) gl.deleteTexture(this.lut3dTex);
      if (this.fboPool) {
        for (const item of this.fboPool) {
          gl.deleteFramebuffer(item.fbo);
          gl.deleteTexture(item.tex);
        }
      }
    }
    this.clearHandlesOnly();
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    this.canvas = null;
    this.gl = null;
    this.width = 0;
    this.height = 0;
  }

  private clearHandlesOnly(): void {
    this.programCache.clear();
    this.quadVao = null;
    this.quadVbo = null;
    this.sourceTex = null;
    this.fromTex = null;
    this.toTex = null;
    this.curvesTex = null;
    this.lut3dTex = null;
    this.fboPool = null;
    this.fboWidth = 0;
    this.fboHeight = 0;
    this.lastCurvesKey = null;
    this.lastLutRef = null;
    this.lastLutSize = 0;
  }

  private ensureContext(w: number, h: number): WebGL2RenderingContext | null {
    if (this.unavailable || this.contextLost) return null;
    if (typeof document === 'undefined') {
      this.unavailable = true;
      return null;
    }

    const targetW = Math.max(1, Math.round(w));
    const targetH = Math.max(1, Math.round(h));

    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    }

    if (!this.gl) {
      const ctx = this.canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      if (!ctx) {
        this.unavailable = true;
        return null;
      }
      this.gl = ctx;
      this.initStaticResources(ctx);
    }

    if (this.width !== targetW || this.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.width = targetW;
      this.height = targetH;
    }

    if (!this.quadVao) {
      this.initStaticResources(this.gl);
    }

    return this.gl;
  }

  private initStaticResources(gl: WebGL2RenderingContext): void {
    // Fullscreen quad VAO
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) return;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.quadVao = vao;
    this.quadVbo = vbo;

    // Reusable 2D textures
    this.sourceTex = this.createTexture2D(gl);
    this.fromTex = this.createTexture2D(gl);
    this.toTex = this.createTexture2D(gl);
    this.curvesTex = this.createTexture2D(gl);

    // Initialize default identity 256x1 curves texture
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      this.curvesPixels[o] = i;
      this.curvesPixels[o + 1] = i;
      this.curvesPixels[o + 2] = i;
      this.curvesPixels[o + 3] = i;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.curvesPixels);

    // Initialize minimal 2x2x2 identity 3D LUT texture so sampler3D is always valid
    this.lut3dTex = gl.createTexture();
    if (this.lut3dTex) {
      gl.bindTexture(gl.TEXTURE_3D, this.lut3dTex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const idLut = new Uint8Array([
        0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 255, 0,
        0, 0, 255, 255, 0, 255, 0, 255, 255, 255, 255, 255,
      ]);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 2, 2, 2, 0, gl.RGB, gl.UNSIGNED_BYTE, idLut);
      gl.bindTexture(gl.TEXTURE_3D, null);
    }

    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private createTexture2D(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /**
   * Ensures the dynamic ping-pong FBO pool is allocated and sized to (w, h).
   * Useful for multi-pass pipelines while reusing GPU memory across frames.
   */
  public ensureFboPool(w: number, h: number): [PingPongFbo, PingPongFbo] | null {
    const gl = this.ensureContext(w, h);
    if (!gl) return null;

    const targetW = Math.max(1, Math.round(w));
    const targetH = Math.max(1, Math.round(h));

    if (this.fboPool && this.fboWidth === targetW && this.fboHeight === targetH) {
      return this.fboPool;
    }

    if (!this.fboPool) {
      const a = this.createFboEntry(gl, targetW, targetH);
      const b = this.createFboEntry(gl, targetW, targetH);
      if (!a || !b) return null;
      this.fboPool = [a, b];
    } else {
      for (const entry of this.fboPool) {
        gl.bindTexture(gl.TEXTURE_2D, entry.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetW, targetH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    this.fboWidth = targetW;
    this.fboHeight = targetH;
    return this.fboPool;
  }

  private createFboEntry(gl: WebGL2RenderingContext, w: number, h: number): PingPongFbo | null {
    const fbo = gl.createFramebuffer();
    const tex = this.createTexture2D(gl);
    if (!fbo || !tex) return null;

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { fbo, tex };
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('[WebGL2Compositor] Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private getOrCompileProgram(
    gl: WebGL2RenderingContext,
    key: string,
    vertexSrc: string,
    fragmentSrc: string
  ): CachedProgram | null {
    const cached = this.programCache.get(key);
    if (cached) return cached;

    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[WebGL2Compositor] Program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }

    const entry: CachedProgram = { program, uniforms: new Map() };
    this.programCache.set(key, entry);
    return entry;
  }

  private getUniform(gl: WebGL2RenderingContext, prog: CachedProgram, name: string): WebGLUniformLocation | null {
    if (prog.uniforms.has(name)) {
      return prog.uniforms.get(name) ?? null;
    }
    const loc = gl.getUniformLocation(prog.program, name);
    prog.uniforms.set(name, loc);
    return loc;
  }

  private uploadSourceTexture(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    unit: number,
    source: GlImageSource
  ): boolean {
    try {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      return true;
    } catch {
      return false;
    }
  }

  private uploadCurvesIfNeeded(gl: WebGL2RenderingContext, curves: GlCurvesTables | null | undefined): boolean {
    if (!curves || (!curves.luma && !curves.r && !curves.g && !curves.b)) {
      return false;
    }
    if (!this.curvesTex) return false;

    const same =
      this.lastCurvesKey &&
      this.lastCurvesKey.luma === curves.luma &&
      this.lastCurvesKey.r === curves.r &&
      this.lastCurvesKey.g === curves.g &&
      this.lastCurvesKey.b === curves.b;

    if (!same) {
      const rT = curves.r;
      const gT = curves.g;
      const bT = curves.b;
      const lT = curves.luma;
      for (let i = 0; i < 256; i++) {
        const o = i * 4;
        this.curvesPixels[o] = rT ? rT[i] : i;
        this.curvesPixels[o + 1] = gT ? gT[i] : i;
        this.curvesPixels[o + 2] = bT ? bT[i] : i;
        this.curvesPixels[o + 3] = lT ? lT[i] : i;
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.curvesPixels);
      this.lastCurvesKey = { luma: curves.luma, r: curves.r, g: curves.g, b: curves.b };
    } else {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
    }

    return true;
  }

  private uploadLut3dIfNeeded(gl: WebGL2RenderingContext, lut: GlCubeLut | null | undefined): {
    size: number;
    intensity: number;
  } {
    if (!lut || lut.size < 2 || !lut.data || lut.data.length < lut.size * lut.size * lut.size * 3) {
      return { size: 0, intensity: 0 };
    }
    const intensity = clamp01(lut.intensity / 100);
    if (intensity <= 0.001 || !this.lut3dTex) {
      return { size: 0, intensity: 0 };
    }

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lut3dTex);

    if (this.lastLutRef !== lut.data || this.lastLutSize !== lut.size) {
      const n = lut.size;
      const totalTriplets = n * n * n * 3;
      const bytes = new Uint8Array(totalTriplets);
      const src = lut.data;
      for (let i = 0; i < totalTriplets; i++) {
        const v = src[i];
        bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes);
      this.lastLutRef = lut.data;
      this.lastLutSize = n;
    }

    return { size: lut.size, intensity };
  }

  /**
   * Single-pass GPU Color Grade, 256x1 Curves, Hardware 3D .cube LUT,
   * Chroma/Luma Key, Shape Mask, and FX Uber-Shader.
   * Returns the offscreen WebGL2 canvas ready for `ctx2d.drawImage(canvas, 0, 0)`,
   * or `null` if WebGL2 is unavailable (so caller can seamlessly fall back to Canvas2D).
   */
  public renderGradedClip(
    source: GlImageSource,
    w: number,
    h: number,
    params: GlGradeParams
  ): HTMLCanvasElement | null {
    if (w <= 0 || h <= 0) return null;
    const gl = this.ensureContext(w, h);
    if (!gl || !this.canvas || !this.quadVao || !this.sourceTex) return null;

    const prog = this.getOrCompileProgram(gl, 'grade-uber', TRANSITION_VERTEX_SHADER, UBER_FRAGMENT_SHADER);
    if (!prog) return null;

    if (!this.uploadSourceTexture(gl, this.sourceTex, 0, source)) {
      return null;
    }

    const hasCurves = this.uploadCurvesIfNeeded(gl, params.curvesTables);
    if (!hasCurves && this.curvesTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
    }

    const lutState = this.uploadLut3dIfNeeded(gl, params.lut);
    if (lutState.size === 0 && this.lut3dTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.lut3dTex);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(prog.program);
    gl.uniform1i(this.getUniform(gl, prog, 'uSource'), 0);
    gl.uniform1i(this.getUniform(gl, prog, 'uCurves'), 1);
    gl.uniform1i(this.getUniform(gl, prog, 'uLut3D'), 2);
    gl.uniform2f(this.getUniform(gl, prog, 'uResolution'), this.width, this.height);
    gl.uniform1f(this.getUniform(gl, prog, 'uTime'), params.time ?? 0);

    // Color grade uniforms
    const c = params.color;
    const colorEnabled = Boolean(c && (c.enabled ?? true));
    gl.uniform1i(this.getUniform(gl, prog, 'uColorEnabled'), colorEnabled ? 1 : 0);
    if (colorEnabled && c) {
      gl.uniform1f(this.getUniform(gl, prog, 'uExposure'), (c.exposure ?? 0) / 100);
      gl.uniform1f(this.getUniform(gl, prog, 'uContrast'), (c.contrast ?? 0) / 100);
      gl.uniform1f(this.getUniform(gl, prog, 'uSaturation'), (c.saturation ?? 0) / 100);
      gl.uniform1f(this.getUniform(gl, prog, 'uTemperature'), (c.temperature ?? 0) / 100);

      const [gr, gg, gb, gluma] = wheelToRgb(c.global);
      const [lr, lg, lb, lluma] = wheelToRgb(c.shadows);
      const [mr, mg, mb, mluma] = wheelToRgb(c.midtones);
      const [hr, hg, hb, hluma] = wheelToRgb(c.highlights);

      gl.uniform3f(this.getUniform(gl, prog, 'uGlobalRgb'), gr, gg, gb);
      gl.uniform1f(this.getUniform(gl, prog, 'uGlobalLuma'), gluma);
      gl.uniform3f(this.getUniform(gl, prog, 'uLiftRgb'), lr, lg, lb);
      gl.uniform1f(this.getUniform(gl, prog, 'uLiftLuma'), lluma);
      gl.uniform3f(this.getUniform(gl, prog, 'uGammaRgb'), mr, mg, mb);
      gl.uniform1f(this.getUniform(gl, prog, 'uGammaLuma'), mluma);
      gl.uniform3f(this.getUniform(gl, prog, 'uGainRgb'), hr, hg, hb);
      gl.uniform1f(this.getUniform(gl, prog, 'uGainLuma'), hluma);
    }

    // Curves & 3D LUT uniforms
    gl.uniform1i(this.getUniform(gl, prog, 'uHasCurves'), hasCurves ? 1 : 0);
    gl.uniform1f(this.getUniform(gl, prog, 'uLutSize'), lutState.size);
    gl.uniform1f(this.getUniform(gl, prog, 'uLutIntensity'), lutState.intensity);

    // Chroma Key
    const ck = params.chromaKey;
    const ckEnabled = Boolean(ck && (ck.enabled ?? true));
    gl.uniform1i(this.getUniform(gl, prog, 'uChromaKeyEnabled'), ckEnabled ? 1 : 0);
    if (ckEnabled && ck) {
      const [kr, kg, kb] = parseColorRgb(ck.color, [0.0, 1.0, 0.0]);
      gl.uniform3f(this.getUniform(gl, prog, 'uChromaKeyColor'), kr, kg, kb);
      gl.uniform1f(this.getUniform(gl, prog, 'uChromaTolerance'), normalizeUnit(ck.tolerance, 0.35));
      gl.uniform1f(this.getUniform(gl, prog, 'uChromaSoftness'), normalizeUnit(ck.softness, 0.15));
      gl.uniform1f(this.getUniform(gl, prog, 'uChromaSpill'), normalizeUnit(ck.spillSuppression, 0.6));
    }

    // Luma Key
    const lk = params.lumaKey;
    const lkEnabled = Boolean(lk && (lk.enabled ?? true));
    gl.uniform1i(this.getUniform(gl, prog, 'uLumaKeyEnabled'), lkEnabled ? 1 : 0);
    if (lkEnabled && lk) {
      gl.uniform1f(this.getUniform(gl, prog, 'uLumaThreshold'), normalizeUnit(lk.threshold, 0.18));
      gl.uniform1f(this.getUniform(gl, prog, 'uLumaSoftness'), normalizeUnit(lk.softness, 0.12));
      gl.uniform1i(this.getUniform(gl, prog, 'uLumaInvert'), lk.invert ? 1 : 0);
    }

    // Shape Mask
    const mask = params.shapeMask;
    const maskEnabled = Boolean(mask && (mask.enabled ?? true));
    gl.uniform1i(this.getUniform(gl, prog, 'uMaskEnabled'), maskEnabled ? 1 : 0);
    if (maskEnabled && mask) {
      gl.uniform1i(this.getUniform(gl, prog, 'uMaskShape'), mask.shape === 'ellipse' ? 1 : 0);
      gl.uniform4f(
        this.getUniform(gl, prog, 'uMaskRect'),
        mask.x ?? 0.5,
        mask.y ?? 0.5,
        Math.max(0.01, (mask.width ?? 0.6) * 0.5),
        Math.max(0.01, (mask.height ?? 0.6) * 0.5)
      );
      gl.uniform1f(this.getUniform(gl, prog, 'uMaskFeather'), clamp01(mask.feather ?? 0.05));
      gl.uniform1f(this.getUniform(gl, prog, 'uMaskRotation'), ((mask.rotation ?? 0) * Math.PI) / 180);
      gl.uniform1i(this.getUniform(gl, prog, 'uMaskInvert'), mask.invert ? 1 : 0);
    }

    // Aggregate GPU Effects
    let fxVignette = 0;
    let fxFilmGrain = 0;
    let fxChromatic = 0;
    let fxVhsCrt = 0;
    let fxGlitchRgb = 0;
    let fxLensDistortion = 0;
    let fxDuotone = 0;
    let duotoneDark: [number, number, number] = [0.08, 0.11, 0.28];
    let duotoneLight: [number, number, number] = [1.0, 0.72, 0.42];
    let fxColorIsolation = 0;
    let colorIsoHue = 0.0; // Red default
    let colorIsoWidth = 0.12;
    let fxHalftone = 0;
    let fxPixelate = 0;
    let fxWaveWarp = 0;
    let fxSharpen = 0;
    let fxGlowHalation = 0;
    let fxGaussianBlur = 0;
    let fxBlackAndWhite = 0;
    let fxSepia = 0;
    let fxLetterbox = 0;
    let fxMirrorFlip = 0;
    let mirrorMode = 1;
    let broadcastSafe = false;
    let broadcastZebra = false;
    let zebraThreshold = 235 / 255;

    if (typeof params.broadcastSafe === 'boolean') {
      broadcastSafe = params.broadcastSafe;
    } else if (params.broadcastSafe && typeof params.broadcastSafe === 'object') {
      broadcastSafe = params.broadcastSafe.enabled ?? true;
      broadcastZebra = Boolean(params.broadcastSafe.showZebra);
      if (params.broadcastSafe.zebraThreshold !== undefined) {
        zebraThreshold = clamp01(params.broadcastSafe.zebraThreshold);
      }
    }

    if (params.effects && params.effects.length > 0) {
      for (const fx of params.effects) {
        if (fx.enabled === false) continue;
        const rawInt = fx.intensity ?? 50;
        const amt = clamp01(rawInt / 100);
        if (amt <= 0.0005 && fx.type !== 'broadcast-safe' && fx.type !== 'mirror-flip') continue;

        switch (fx.type) {
          case 'vignette':
            fxVignette = Math.max(fxVignette, amt);
            break;
          case 'film-grain':
            fxFilmGrain = Math.max(fxFilmGrain, amt);
            break;
          case 'chromatic':
            fxChromatic = Math.max(fxChromatic, amt);
            break;
          case 'vhs-crt':
            fxVhsCrt = Math.max(fxVhsCrt, amt);
            break;
          case 'glitch-rgb':
            fxGlitchRgb = Math.max(fxGlitchRgb, amt);
            break;
          case 'lens-distortion': {
            // Map 0..100 slider centered at 50 if signed param not given, or direct barrel distortion
            const signed = typeof fx.params?.k1 === 'number' ? fx.params.k1 : amt;
            fxLensDistortion = signed;
            break;
          }
          case 'duotone':
            fxDuotone = Math.max(fxDuotone, amt);
            if (typeof fx.params?.darkColor === 'string') {
              duotoneDark = parseColorRgb(fx.params.darkColor, duotoneDark);
            }
            if (typeof fx.params?.lightColor === 'string') {
              duotoneLight = parseColorRgb(fx.params.lightColor, duotoneLight);
            }
            break;
          case 'color-isolation':
            fxColorIsolation = Math.max(fxColorIsolation, amt);
            if (typeof fx.params?.hue === 'number') {
              colorIsoHue = ((fx.params.hue % 360) + 360) % 360 / 360;
            }
            if (typeof fx.params?.width === 'number') {
              colorIsoWidth = clamp01(fx.params.width);
            }
            break;
          case 'halftone':
            fxHalftone = Math.max(fxHalftone, amt);
            break;
          case 'pixelate':
            fxPixelate = Math.max(fxPixelate, amt);
            break;
          case 'wave-warp':
            fxWaveWarp = Math.max(fxWaveWarp, amt);
            break;
          case 'sharpen':
            fxSharpen = Math.max(fxSharpen, amt);
            break;
          case 'glow-halation':
            fxGlowHalation = Math.max(fxGlowHalation, amt);
            break;
          case 'gaussian-blur':
            fxGaussianBlur = Math.max(fxGaussianBlur, amt);
            break;
          case 'black-and-white':
            fxBlackAndWhite = Math.max(fxBlackAndWhite, amt);
            break;
          case 'sepia':
            fxSepia = Math.max(fxSepia, amt);
            break;
          case 'letterbox':
            fxLetterbox = Math.max(fxLetterbox, amt);
            break;
          case 'mirror-flip':
            fxMirrorFlip = Math.max(fxMirrorFlip, Math.max(0.01, amt));
            if (typeof fx.params?.mode === 'number') {
              mirrorMode = Math.round(fx.params.mode);
            } else if (fx.params?.vertical === true) {
              mirrorMode = 3;
            } else if (fx.params?.horizontal === true) {
              mirrorMode = 2;
            } else {
              mirrorMode = rawInt < 34 ? 1 : rawInt < 67 ? 2 : rawInt < 90 ? 3 : 4;
            }
            break;
          case 'broadcast-safe':
            broadcastSafe = true;
            if (fx.params?.showZebra === true || rawInt > 50) {
              broadcastZebra = true;
            }
            break;
          default:
            break;
        }
      }
    }

    gl.uniform1f(this.getUniform(gl, prog, 'uFxVignette'), fxVignette);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxFilmGrain'), fxFilmGrain);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxChromatic'), fxChromatic);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxVhsCrt'), fxVhsCrt);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxGlitchRgb'), fxGlitchRgb);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxLensDistortion'), fxLensDistortion);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxDuotone'), fxDuotone);
    gl.uniform3f(this.getUniform(gl, prog, 'uDuotoneDark'), duotoneDark[0], duotoneDark[1], duotoneDark[2]);
    gl.uniform3f(this.getUniform(gl, prog, 'uDuotoneLight'), duotoneLight[0], duotoneLight[1], duotoneLight[2]);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxColorIsolation'), fxColorIsolation);
    gl.uniform1f(this.getUniform(gl, prog, 'uColorIsoHue'), colorIsoHue);
    gl.uniform1f(this.getUniform(gl, prog, 'uColorIsoWidth'), colorIsoWidth);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxHalftone'), fxHalftone);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxPixelate'), fxPixelate);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxWaveWarp'), fxWaveWarp);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxSharpen'), fxSharpen);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxGlowHalation'), fxGlowHalation);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxGaussianBlur'), fxGaussianBlur);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxBlackAndWhite'), fxBlackAndWhite);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxSepia'), fxSepia);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxLetterbox'), fxLetterbox);
    gl.uniform1f(this.getUniform(gl, prog, 'uFxMirrorFlip'), fxMirrorFlip);
    gl.uniform1i(this.getUniform(gl, prog, 'uMirrorMode'), mirrorMode);
    gl.uniform1i(this.getUniform(gl, prog, 'uBroadcastSafe'), broadcastSafe ? 1 : 0);
    gl.uniform1i(this.getUniform(gl, prog, 'uBroadcastZebra'), broadcastZebra ? 1 : 0);
    gl.uniform1f(this.getUniform(gl, prog, 'uZebraThreshold'), zebraThreshold);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    return this.canvas;
  }

  /**
   * Renders a GPU-accelerated GLSL ES 3.00 transition between `fromSource` and `toSource`
   * using zero-CPU-copy `texImage2D` uploads and cached compiled shader programs.
   * Returns the WebGL2 canvas ready for `ctx2d.drawImage(webglCanvas, 0, 0)`, or `null` on fallback.
   */
  public renderTransition(
    fromSource: GlImageSource,
    toSource: GlImageSource,
    w: number,
    h: number,
    type: string,
    progress: number,
    opts?: GlTransitionOptions
  ): HTMLCanvasElement | null {
    if (w <= 0 || h <= 0) return null;
    const gl = this.ensureContext(w, h);
    if (!gl || !this.canvas || !this.quadVao || !this.fromTex || !this.toTex) return null;

    const resolvedType = hasGlTransition(type) ? type : 'cross-dissolve';
    const cacheKey = `transition:${resolvedType}`;
    const prog = this.getOrCompileProgram(
      gl,
      cacheKey,
      TRANSITION_VERTEX_SHADER,
      buildTransitionFragmentShader(resolvedType)
    );
    if (!prog) return null;

    if (!this.uploadSourceTexture(gl, this.fromTex, 0, fromSource)) return null;
    if (!this.uploadSourceTexture(gl, this.toTex, 1, toSource)) return null;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(prog.program);
    gl.uniform1i(this.getUniform(gl, prog, 'uFrom'), 0);
    gl.uniform1i(this.getUniform(gl, prog, 'uTo'), 1);
    gl.uniform1f(this.getUniform(gl, prog, 'progress'), clamp01(progress));
    gl.uniform1f(this.getUniform(gl, prog, 'ratio'), this.width / Math.max(1, this.height));

    const dir = opts?.dir ?? [1, 0];
    gl.uniform2f(this.getUniform(gl, prog, 'uDir'), dir[0], dir[1]);
    gl.uniform1f(this.getUniform(gl, prog, 'uBlur'), clamp01(opts?.blur ?? 0.35));
    gl.uniform1f(this.getUniform(gl, prog, 'uIntensity'), opts?.intensity ?? 1.0);

    const [cr, cg, cb] = parseColorRgb(opts?.color, [1.0, 0.96, 0.9]);
    gl.uniform3f(this.getUniform(gl, prog, 'uColor'), cr, cg, cb);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    return this.canvas;
  }
}

export const webglCompositor = new WebGL2Compositor();
