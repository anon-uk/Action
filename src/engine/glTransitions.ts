/**
 * Zero-dependency WebGL2 GLSL ES 3.00 transition shader library for Action.
 * 100% Chrome Extension MV3 CSP compliant (pure static GLSL strings, zero eval/new Function).
 *
 * Every transition body implements:
 *   vec4 transition(vec2 uv)
 * using built-in helpers:
 *   - getFromColor(vec2 uv)
 *   - getToColor(vec2 uv)
 *   - hash12(vec2 p)
 *   - noise2D(vec2 p)
 * and uniforms:
 *   - progress   (float, 0.0..1.0)
 *   - ratio      (float, width / height)
 *   - uDir       (vec2, normalized direction vector)
 *   - uBlur      (float, 0.0..1.0 softness / blur amount)
 *   - uIntensity (float, 0.0..2.0 effect intensity)
 *   - uColor     (vec3, RGB tint / dip color in 0.0..1.0)
 */

export const TRANSITION_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const GL_TRANSITION_SHADERS: Record<string, string> = {
  /**
   * Whisper: Soft ethereal feathered cross-blur + subtle air-drift + warm highlight bloom.
   * Uses a sin(progress * PI) bell curve for blur radius, gentle breath-scale drift,
   * and airy warm screen haze that peaks cleanly at midpoint.
   */
  whisper: `
vec4 sampleWhisperBlur(sampler2D tex, vec2 uv, float radius) {
  if (radius <= 0.0002) {
    return texture(tex, clamp(uv, 0.0, 1.0));
  }
  vec2 aspect = vec2(1.0 / max(ratio, 0.1), 1.0);
  vec4 acc = texture(tex, clamp(uv, 0.0, 1.0)) * 0.24;
  float total = 0.24;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * (PI * 0.25) + progress * 0.65;
    vec2 offset = vec2(cos(angle), sin(angle)) * radius * aspect;
    acc += texture(tex, clamp(uv + offset, 0.0, 1.0)) * 0.075;
    acc += texture(tex, clamp(uv + offset * 0.5, 0.0, 1.0)) * 0.02;
    total += 0.095;
  }
  return acc / total;
}

vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float p = smoothstep(0.0, 1.0, t);
  float bell = sin(t * PI);
  float bellSq = bell * bell;
  float strength = max(0.35, uIntensity);

  // Subtle ethereal air-drift + gentle breathing scale
  vec2 driftDir = length(uDir) > 0.01 ? normalize(uDir) : vec2(0.35, 0.25);
  vec2 centered = uv - 0.5;
  float fromScale = 1.0 - bell * 0.028 * strength;
  float toScale = 1.0 + (1.0 - p) * 0.024 * strength;
  vec2 fromUv = centered * fromScale + 0.5 - driftDir * (p * 0.018 * strength);
  vec2 toUv = centered * toScale + 0.5 + driftDir * ((1.0 - p) * 0.018 * strength);

  float blurRadius = bell * (0.012 + uBlur * 0.022) * strength;
  vec4 fromCol = sampleWhisperBlur(uFrom, fromUv, blurRadius);
  vec4 toCol = sampleWhisperBlur(uTo, toUv, blurRadius);

  // Feathered radial crossfade bias so center whispers in softly
  float radial = length(centered * vec2(ratio, 1.0));
  float featherP = clamp(p * 1.18 - radial * 0.14 * bell, 0.0, 1.0);
  vec4 mixed = mix(fromCol, toCol, smoothstep(0.0, 1.0, featherP));

  // Warm ethereal highlight bloom + airy screen haze
  float luma = dot(mixed.rgb, vec3(0.2126, 0.7152, 0.0722));
  float hiMask = smoothstep(0.45, 0.98, luma);
  vec3 warmTint = mix(vec3(1.0, 0.96, 0.90), uColor, 0.15);
  vec3 bloom = warmTint * (bellSq * (0.14 + hiMask * 0.28) * strength);
  vec3 screened = 1.0 - (1.0 - mixed.rgb) * (1.0 - clamp(bloom, 0.0, 0.65));

  return vec4(screened, mixed.a);
}
`,

  'cross-dissolve': `
vec4 transition(vec2 uv) {
  return mix(getFromColor(uv), getToColor(uv), clamp(progress, 0.0, 1.0));
}
`,

  'additive-dissolve': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 a = getFromColor(uv);
  vec4 b = getToColor(uv);
  float bell = sin(t * PI);
  float boost = 0.65 * max(0.3, uIntensity);
  vec3 addCol = a.rgb * (1.0 - t * 0.85) + b.rgb * (t * 0.85 + bell * boost);
  vec3 baseMix = mix(a.rgb, b.rgb, t);
  vec3 finalRgb = clamp(mix(baseMix, addCol, bell), 0.0, 1.0);
  return vec4(finalRgb, mix(a.a, b.a, t));
}
`,

  'luma-fade': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 fromCol = getFromColor(uv);
  vec4 toCol = getToColor(uv);
  float luma = dot(fromCol.rgb, vec3(0.2126, 0.7152, 0.0722));
  float softness = 0.08 + uBlur * 0.25;
  float edge = t * (1.0 + softness * 2.0) - softness;
  float mask = smoothstep(edge - softness, edge + softness, luma);
  return mix(toCol, fromCol, mask);
}
`,

  'blur-dissolve': `
vec4 sampleSoftBlur(sampler2D tex, vec2 uv, float r) {
  if (r <= 0.0002) return texture(tex, clamp(uv, 0.0, 1.0));
  vec2 aspect = vec2(1.0 / max(ratio, 0.1), 1.0);
  vec4 sum = texture(tex, clamp(uv, 0.0, 1.0)) * 0.20;
  float w = 0.20;
  for (int i = 0; i < 12; i++) {
    float ang = float(i) * (2.0 * PI / 12.0);
    vec2 dir = vec2(cos(ang), sin(ang)) * aspect;
    sum += texture(tex, clamp(uv + dir * r * 0.5, 0.0, 1.0)) * 0.04;
    sum += texture(tex, clamp(uv + dir * r, 0.0, 1.0)) * 0.0267;
    w += 0.0667;
  }
  return sum / w;
}

vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float r = bell * (0.018 + uBlur * 0.032) * max(0.3, uIntensity);
  vec4 a = sampleSoftBlur(uFrom, uv, r);
  vec4 b = sampleSoftBlur(uTo, uv, r);
  return mix(a, b, smoothstep(0.0, 1.0, t));
}
`,

  'dip-to-black': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 dipCol = vec4(0.0, 0.0, 0.0, 1.0);
  if (t < 0.5) {
    return mix(getFromColor(uv), dipCol, smoothstep(0.0, 0.5, t));
  }
  return mix(dipCol, getToColor(uv), smoothstep(0.5, 1.0, t));
}
`,

  'dip-to-white': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 dipCol = vec4(1.0, 1.0, 1.0, 1.0);
  if (t < 0.5) {
    return mix(getFromColor(uv), dipCol, smoothstep(0.0, 0.5, t));
  }
  return mix(dipCol, getToColor(uv), smoothstep(0.5, 1.0, t));
}
`,

  'flash-cut': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 base = t < 0.45 ? getFromColor(uv) : getToColor(uv);
  float peak = exp(-pow((t - 0.45) / 0.18, 2.0));
  float strength = max(0.4, uIntensity);
  vec3 flashTint = mix(vec3(1.0, 0.98, 0.94), uColor, 0.2);
  vec3 rgb = mix(base.rgb, flashTint, clamp(peak * 0.96 * strength, 0.0, 1.0));
  rgb += flashTint * (peak * peak * 0.25 * strength);
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}
`,

  'film-burn': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 fromCol = getFromColor(uv);
  vec4 toCol = getToColor(uv);
  float bell = sin(t * PI);
  float strength = max(0.4, uIntensity);

  // Layered organic light-leak noise sweeping across frame
  vec2 p = uv * vec2(ratio, 1.0);
  float n1 = noise2D(p * 3.2 + vec2(t * 2.4, -t * 1.1));
  float n2 = noise2D(p * 7.5 - vec2(t * 3.6, t * 2.0));
  float leak = smoothstep(0.22, 0.88, n1 * 0.65 + n2 * 0.35 + bell * 0.38 - abs(uv.x - t) * 0.45);

  vec3 burnOrange = vec3(1.0, 0.42, 0.08);
  vec3 burnGold = vec3(1.0, 0.88, 0.45);
  vec3 burnCore = vec3(1.0, 0.98, 0.90);
  vec3 leakColor = mix(burnOrange, burnGold, smoothstep(0.2, 0.7, leak));
  leakColor = mix(leakColor, burnCore, smoothstep(0.7, 1.0, leak));

  vec4 mixed = mix(fromCol, toCol, smoothstep(0.25, 0.75, t));
  float leakAmt = clamp(leak * bell * 1.15 * strength, 0.0, 1.0);
  // Screen-blend the fiery film burn over the crossfade
  vec3 rgb = 1.0 - (1.0 - mixed.rgb) * (1.0 - leakColor * leakAmt);
  rgb += burnCore * (pow(leakAmt, 3.0) * 0.35);
  return vec4(clamp(rgb, 0.0, 1.0), mixed.a);
}
`,

  'burn-through': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec4 fromCol = getFromColor(uv);
  vec4 toCol = getToColor(uv);

  vec2 p = uv * vec2(ratio, 1.0);
  float fbm = noise2D(p * 4.5) * 0.55 + noise2D(p * 11.0 + 3.1) * 0.30 + noise2D(p * 23.0 + 7.4) * 0.15;
  float threshold = t * 1.24 - 0.12;
  float edgeWidth = 0.07 + uBlur * 0.06;

  float reveal = smoothstep(threshold + edgeWidth, threshold - edgeWidth, fbm);
  float emberZone = smoothstep(threshold - edgeWidth * 1.4, threshold, fbm)
                  * (1.0 - smoothstep(threshold, threshold + edgeWidth * 1.4, fbm));
  float charZone = smoothstep(threshold - edgeWidth * 2.2, threshold - edgeWidth * 0.5, fbm) * (1.0 - reveal);

  vec3 col = mix(fromCol.rgb, toCol.rgb, reveal);
  col *= (1.0 - charZone * 0.65);
  vec3 emberCol = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.86, 0.35), emberZone);
  col += emberCol * emberZone * 1.45 * max(0.4, uIntensity);

  return vec4(clamp(col, 0.0, 1.0), mix(fromCol.a, toCol.a, reveal));
}
`,

  'bloom-dissolve': `
vec4 sampleBloom(sampler2D tex, vec2 uv, float radius) {
  vec4 base = texture(tex, clamp(uv, 0.0, 1.0));
  if (radius <= 0.0002) return base;
  vec2 aspect = vec2(1.0 / max(ratio, 0.1), 1.0);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * (PI * 0.25);
    vec2 off = vec2(cos(a), sin(a)) * radius * aspect;
    vec3 s = texture(tex, clamp(uv + off, 0.0, 1.0)).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    glow += s * smoothstep(0.42, 1.0, l);
  }
  glow /= 8.0;
  return vec4(base.rgb + glow * 0.85, base.a);
}

vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float radius = bell * (0.018 + uBlur * 0.025) * max(0.35, uIntensity);
  vec4 a = sampleBloom(uFrom, uv, radius);
  vec4 b = sampleBloom(uTo, uv, radius);
  vec4 mixed = mix(a, b, smoothstep(0.0, 1.0, t));
  float luma = dot(mixed.rgb, vec3(0.2126, 0.7152, 0.0722));
  mixed.rgb += mixed.rgb * smoothstep(0.5, 1.0, luma) * bell * 0.35 * max(0.35, uIntensity);
  return vec4(clamp(mixed.rgb, 0.0, 1.0), mixed.a);
}
`,

  'whip-pan': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  // Fast S-curve whip acceleration
  float p = t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
  float velocity = 12.0 * t * (1.0 - t); // peaks sharply at t = 0.5
  vec2 dir = length(uDir) > 0.01 ? normalize(uDir) : vec2(1.0, 0.0);
  float blurAmt = velocity * (0.018 + uBlur * 0.018) * max(0.4, uIntensity);

  vec4 accum = vec4(0.0);
  const int SAMPLES = 9;
  for (int i = 0; i < SAMPLES; i++) {
    float k = (float(i) / float(SAMPLES - 1) - 0.5) * blurAmt;
    vec2 sampleUv = uv + dir * (p + k);
    vec2 wrapped = fract(sampleUv);
    // Determine whether this sample belongs to 'from' or 'to'
    float sel = step(1.0, sampleUv.x * dir.x + sampleUv.y * dir.y + (dir.x < 0.0 ? 1.0 : 0.0) + (dir.y < 0.0 ? 1.0 : 0.0));
    vec4 col = mix(getFromColor(wrapped), getToColor(wrapped), clamp(sel, 0.0, 1.0));
    accum += col;
  }
  return accum / float(SAMPLES);
}
`,

  'whip-spin': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float spinAmt = (t < 0.5 ? t * t * 2.0 : (1.0 - t) * (1.0 - t) * -2.0) * PI * 1.15 * max(0.4, uIntensity);
  vec2 aspect = vec2(ratio, 1.0);
  vec2 centered = (uv - 0.5) * aspect;

  vec4 accum = vec4(0.0);
  const int SAMPLES = 7;
  for (int i = 0; i < SAMPLES; i++) {
    float k = (float(i) / float(SAMPLES - 1) - 0.5) * bell * (0.28 + uBlur * 0.25);
    float ang = spinAmt + k;
    float c = cos(ang);
    float s = sin(ang);
    vec2 rot = mat2(c, -s, s, c) * centered;
    vec2 sampleUv = rot / aspect + 0.5;
    // Mirror-repeat edges so spin never shows harsh black corners
    vec2 mirrored = abs(mod(sampleUv - 1.0, 2.0) - 1.0);
    vec4 col = t < 0.5 ? getFromColor(mirrored) : getToColor(mirrored);
    accum += col;
  }
  return accum / float(SAMPLES);
}
`,

  push: `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float p = smoothstep(0.0, 1.0, t);
  vec2 dir = length(uDir) > 0.01 ? normalize(uDir) : vec2(1.0, 0.0);
  vec2 offset = dir * p;
  vec2 fromUv = uv + offset;
  vec2 toUv = uv + offset - dir;

  bool inFrom = fromUv.x >= 0.0 && fromUv.x <= 1.0 && fromUv.y >= 0.0 && fromUv.y <= 1.0;
  if (inFrom) {
    vec4 c = getFromColor(fromUv);
    // Subtle contact shadow near the incoming edge
    float edgeDist = min(min(fromUv.x, 1.0 - fromUv.x), min(fromUv.y, 1.0 - fromUv.y));
    float shadow = 1.0 - smoothstep(0.04, 0.0, edgeDist) * 0.18 * sin(t * PI);
    return vec4(c.rgb * shadow, c.a);
  }
  return getToColor(toUv);
}
`,

  'slide-left': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float p = smoothstep(0.0, 1.0, t);
  float split = 1.0 - p;
  if (uv.x >= split) {
    vec2 toUv = vec2(uv.x - split, uv.y);
    return getToColor(toUv);
  }
  vec4 fromCol = getFromColor(uv + vec2(p * 0.15, 0.0));
  float dim = 1.0 - p * 0.25;
  return vec4(fromCol.rgb * dim, fromCol.a);
}
`,

  zoom: `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float strength = max(0.4, uIntensity);
  vec2 centered = uv - 0.5;

  float fromScale = 1.0 / (1.0 + t * 1.45 * strength);
  float toScale = 1.0 + (1.0 - t) * 0.45 * strength;
  vec2 fromUv = centered * fromScale + 0.5;
  vec2 toUv = centered * toScale + 0.5;

  // Radial motion blur along zoom vector
  vec4 fromAcc = vec4(0.0);
  vec4 toAcc = vec4(0.0);
  float radialBlur = bell * (0.03 + uBlur * 0.04);
  for (int i = 0; i < 5; i++) {
    float k = (float(i) / 4.0 - 0.5) * radialBlur;
    fromAcc += getFromColor(fromUv - centered * k);
    toAcc += getToColor(toUv + centered * k);
  }
  return mix(fromAcc * 0.2, toAcc * 0.2, smoothstep(0.25, 0.78, t));
}
`,

  'zoom-out': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float strength = max(0.4, uIntensity);
  vec2 centered = uv - 0.5;

  float fromScale = 1.0 + t * 1.35 * strength;
  float toScale = 1.0 / (1.0 + (1.0 - t) * 0.45 * strength);
  vec2 fromUv = centered * fromScale + 0.5;
  vec2 toUv = centered * toScale + 0.5;

  float radialBlur = bell * (0.025 + uBlur * 0.035);
  vec4 fromAcc = vec4(0.0);
  vec4 toAcc = vec4(0.0);
  for (int i = 0; i < 5; i++) {
    float k = (float(i) / 4.0 - 0.5) * radialBlur;
    fromAcc += getFromColor(fromUv + centered * k);
    toAcc += getToColor(toUv - centered * k);
  }
  return mix(fromAcc * 0.2, toAcc * 0.2, smoothstep(0.22, 0.76, t));
}
`,

  'wipe-right': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float feather = max(0.002, uBlur * 0.14);
  float edge = t * (1.0 + feather * 2.0) - feather;
  float mask = smoothstep(edge - feather, edge + feather, uv.x);
  return mix(getToColor(uv), getFromColor(uv), mask);
}
`,

  'iris-circle': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  vec2 aspect = vec2(ratio, 1.0);
  float dist = length((uv - 0.5) * aspect);
  float maxRadius = length(vec2(0.5 * ratio, 0.5));
  float feather = max(0.006, uBlur * 0.12) * maxRadius;
  float radius = t * (maxRadius + feather * 2.0) - feather;
  float mask = smoothstep(radius - feather, radius + feather, dist);
  return mix(getToColor(uv), getFromColor(uv), mask);
}
`,

  'clock-wipe': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  // Start at 12 o'clock (top center) and sweep clockwise
  vec2 d = vec2(uv.x - 0.5, 0.5 - uv.y);
  // Top in WebGL UV is y = 1.0, so 12 o'clock is (0, +0.5) -> d.y = -0.5
  vec2 topDown = vec2(uv.x - 0.5, (1.0 - uv.y) - 0.5);
  float angle = atan(topDown.x, -topDown.y); // -PI..PI, 0 at 12 o'clock, increases clockwise
  float normAngle = fract(angle / (2.0 * PI));
  float feather = max(0.004, uBlur * 0.08);
  float sweep = t * (1.0 + feather * 2.0) - feather;
  float mask = smoothstep(sweep - feather, sweep + feather, normAngle);
  // Suppress unused variable warning by folding d into clean calculation
  float centerFix = step(0.0001, length(d));
  return mix(getToColor(uv), getFromColor(uv), mask * centerFix);
}
`,

  'glitch-cut': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float bell = sin(t * PI);
  float strength = max(0.4, uIntensity);

  float band = floor(uv.y * 28.0);
  float seed = floor(t * 24.0);
  float rnd = hash12(vec2(band, seed));
  float shift = (rnd - 0.5) * 0.16 * bell * strength * step(0.35, hash12(vec2(band + 13.7, seed)));
  float rgbSplit = 0.018 * bell * strength;

  vec2 uvR = vec2(uv.x + shift + rgbSplit, uv.y);
  vec2 uvG = vec2(uv.x + shift, uv.y);
  vec2 uvB = vec2(uv.x + shift - rgbSplit, uv.y);

  float cutMask = step(hash12(vec2(band * 1.3, seed + 5.0)), t);
  float useTo = mix(step(0.5, t), cutMask, bell);

  vec4 fromCol = vec4(
    getFromColor(uvR).r,
    getFromColor(uvG).g,
    getFromColor(uvB).b,
    getFromColor(uvG).a
  );
  vec4 toCol = vec4(
    getToColor(uvR).r,
    getToColor(uvG).g,
    getToColor(uvB).b,
    getToColor(uvG).a
  );

  vec4 col = mix(fromCol, toCol, useTo);
  // Subtle digital scanline flash
  float scan = 1.0 + (hash12(vec2(uv.y * 120.0, seed)) - 0.5) * 0.12 * bell;
  return vec4(clamp(col.rgb * scan, 0.0, 1.0), col.a);
}
`,

  morph: `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float strength = 0.12 * max(0.35, uIntensity);
  vec4 ca = getFromColor(uv);
  vec4 cb = getToColor(uv);

  vec2 oa = (((ca.rg + ca.b) * 0.5) * 2.0 - 1.0);
  vec2 ob = (((cb.rg + cb.b) * 0.5) * 2.0 - 1.0);
  vec2 oc = mix(oa, ob, 0.5) * strength;

  float w0 = t;
  float w1 = 1.0 - t;
  return mix(getFromColor(uv + oc * w0), getToColor(uv - oc * w1), smoothstep(0.0, 1.0, t));
}
`,

  'cross-warp': `
vec4 transition(vec2 uv) {
  float t = clamp(progress, 0.0, 1.0);
  float x = smoothstep(0.0, 1.0, (t * 2.0 + uv.x - 1.0));
  vec2 fromUv = (uv - 0.5) * (1.0 - x) + 0.5;
  vec2 toUv = (uv - 0.5) * x + 0.5;
  return mix(getFromColor(fromUv), getToColor(toUv), x);
}
`,
};

export const GL_TRANSITION_LIST: readonly string[] = Object.keys(GL_TRANSITION_SHADERS);

export function hasGlTransition(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(GL_TRANSITION_SHADERS, type);
}

/**
 * Wraps a GLSL ES 3.00 transition body in a full fragment shader with
 * getFromColor / getToColor samplers and standard transition uniforms.
 */
export function buildTransitionFragmentShader(type: string): string {
  const body = GL_TRANSITION_SHADERS[type] ?? GL_TRANSITION_SHADERS['cross-dissolve'];
  return `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float progress;
uniform float ratio;
uniform vec2 uDir;
uniform float uBlur;
uniform float uIntensity;
uniform vec3 uColor;

const float PI = 3.14159265359;

vec4 getFromColor(vec2 uv) {
  return texture(uFrom, clamp(uv, 0.0, 1.0));
}

vec4 getToColor(vec2 uv) {
  return texture(uTo, clamp(uv, 0.0, 1.0));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
${body}
void main() {
  fragColor = transition(vUv);
}
`;
}
