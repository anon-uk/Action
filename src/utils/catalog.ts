import type {
  ClipColorGrade,
  EffectType,
  GeneratorSettings,
  KeyframeEasing,
  ParamControlDef,
  TitleSettings,
  TransitionType,
} from '../types/editor';
import { createDefaultColorGrade } from '../types/editor';

export type EffectCategory =
  | 'Color'
  | 'Blur & Focus'
  | 'Stylize'
  | 'Keying'
  | 'Distort'
  | 'Broadcast';

export type TransitionCategory =
  | 'Dissolve'
  | 'Light & Film'
  | 'Movement'
  | 'Geometric'
  | 'Stylized';

export type TitleCategory =
  | 'Lower Thirds'
  | 'Openers'
  | 'Social & Captions'
  | 'Credits & Callouts';

export type GeneratorCategory =
  | 'Solids'
  | 'Gradients'
  | 'Broadcast'
  | 'Patterns'
  | 'Elements';

export const EFFECT_CATEGORIES: readonly EffectCategory[] = [
  'Color',
  'Blur & Focus',
  'Stylize',
  'Keying',
  'Distort',
  'Broadcast',
] as const;

export const TRANSITION_CATEGORIES: readonly TransitionCategory[] = [
  'Dissolve',
  'Light & Film',
  'Movement',
  'Geometric',
  'Stylized',
] as const;

export const TITLE_CATEGORIES: readonly TitleCategory[] = [
  'Openers',
  'Lower Thirds',
  'Social & Captions',
  'Credits & Callouts',
] as const;

export const GENERATOR_CATEGORIES: readonly GeneratorCategory[] = [
  'Solids',
  'Gradients',
  'Broadcast',
  'Patterns',
  'Elements',
] as const;

export interface EffectCatalogItem {
  type: EffectType;
  name: string;
  category: EffectCategory;
  defaultIntensity: number;
  description: string;
  controls: ParamControlDef[];
  defaultParams: Record<string, number | string | boolean>;
  accent?: string;
}

export interface TransitionCatalogItem {
  type: TransitionType;
  name: string;
  category: TransitionCategory;
  defaultDuration: number;
  defaultEasing: KeyframeEasing;
  defaultDirection?: 'left' | 'right' | 'up' | 'down';
  params: Record<string, number | string | boolean>;
  controls?: ParamControlDef[];
  accent: string;
  description: string;
  featured?: boolean;
}

export interface TitlePresetItem {
  id: string;
  name: string;
  category: TitleCategory;
  description: string;
  accent: string;
  defaults: TitleSettings;
}

export interface GeneratorPresetItem {
  id: string;
  name: string;
  category: GeneratorCategory;
  description: string;
  accent: string;
  defaults: GeneratorSettings;
}

const SYSTEM_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif';
const EDITORIAL_SERIF = '"Georgia", "Times New Roman", serif';
const CODE_MONO = '"SF Mono", "JetBrains Mono", "Fira Code", monospace';

export const EFFECTS_CATALOG: EffectCatalogItem[] = [
  // --- Blur & Focus ---
  {
    type: 'gaussian-blur',
    name: 'Gaussian Blur',
    category: 'Blur & Focus',
    defaultIntensity: 35,
    description: 'Smooth optical lens blur',
    accent: '#60A5FA',
    defaultParams: { radius: 35 },
    controls: [
      { key: 'radius', label: 'Radius', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 35 },
    ],
  },
  {
    type: 'glow-halation',
    name: 'Glow & Halation',
    category: 'Blur & Focus',
    defaultIntensity: 48,
    description: '35mm warm highlight bloom & film halation',
    accent: '#F59E0B',
    defaultParams: { threshold: 55, warmth: 65 },
    controls: [
      { key: 'threshold', label: 'Threshold', type: 'slider', min: 10, max: 95, step: 1, unit: '%', defaultValue: 55 },
      { key: 'warmth', label: 'Halation Warmth', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 65 },
    ],
  },
  {
    type: 'directional-blur',
    name: 'Directional Blur',
    category: 'Blur & Focus',
    defaultIntensity: 40,
    description: 'Linear motion-streak directional blur',
    accent: '#38BDF8',
    defaultParams: { angle: 0, distance: 40 },
    controls: [
      { key: 'angle', label: 'Angle', type: 'slider', min: 0, max: 360, step: 1, unit: '°', defaultValue: 0 },
      { key: 'distance', label: 'Distance', type: 'slider', min: 0, max: 100, step: 1, unit: 'px', defaultValue: 40 },
    ],
  },
  {
    type: 'radial-blur',
    name: 'Radial Blur',
    category: 'Blur & Focus',
    defaultIntensity: 42,
    description: 'Zoom or spin radial focal motion blur',
    accent: '#818CF8',
    defaultParams: { centerX: 50, centerY: 50, mode: 'zoom' },
    controls: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        defaultValue: 'zoom',
        options: [
          { value: 'zoom', label: 'Zoom Burst' },
          { value: 'spin', label: 'Circular Spin' },
        ],
      },
      { key: 'centerX', label: 'Center X', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 50 },
      { key: 'centerY', label: 'Center Y', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 50 },
    ],
  },
  {
    type: 'tilt-shift',
    name: 'Tilt-Shift Focus',
    category: 'Blur & Focus',
    defaultIntensity: 55,
    description: 'Miniature shallow depth-of-field focus band',
    accent: '#34D399',
    defaultParams: { focusY: 50, bandHeight: 30 },
    controls: [
      { key: 'focusY', label: 'Focus Line Y', type: 'slider', min: 10, max: 90, step: 1, unit: '%', defaultValue: 50 },
      { key: 'bandHeight', label: 'Focus Band', type: 'slider', min: 10, max: 80, step: 1, unit: '%', defaultValue: 30 },
    ],
  },
  {
    type: 'sharpen',
    name: 'Sharpen',
    category: 'Blur & Focus',
    defaultIntensity: 50,
    description: 'Crisp unsharp micro-contrast detail boost',
    accent: '#22D3EE',
    defaultParams: { amount: 50 },
    controls: [
      { key: 'amount', label: 'Edge Crispness', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 50 },
    ],
  },

  // --- Color ---
  {
    type: 'black-and-white',
    name: 'Black & White',
    category: 'Color',
    defaultIntensity: 100,
    description: 'High-contrast Rec.709 monochrome grade',
    accent: '#94A3B8',
    defaultParams: { contrastBoost: 18 },
    controls: [
      { key: 'contrastBoost', label: 'Contrast', type: 'slider', min: 0, max: 60, step: 1, unit: '%', defaultValue: 18 },
    ],
  },
  {
    type: 'sepia',
    name: 'Aged Film Sepia',
    category: 'Color',
    defaultIntensity: 70,
    description: 'Warm archival silver-halide sepia tone',
    accent: '#D97706',
    defaultParams: { warmth: 70 },
    controls: [
      { key: 'warmth', label: 'Warmth', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 70 },
    ],
  },
  {
    type: 'duotone',
    name: 'Duotone',
    category: 'Color',
    defaultIntensity: 85,
    description: 'Two-color shadow & highlight gradient map',
    accent: '#EC4899',
    defaultParams: { darkColor: '#141C47', lightColor: '#FFB86B' },
    controls: [
      { key: 'darkColor', label: 'Shadow Color', type: 'color', defaultValue: '#141C47' },
      { key: 'lightColor', label: 'Highlight Color', type: 'color', defaultValue: '#FFB86B' },
    ],
  },
  {
    type: 'color-isolation',
    name: 'Color Isolation',
    category: 'Color',
    defaultIntensity: 100,
    description: 'Isolate one target hue while desaturating the rest',
    accent: '#EF4444',
    defaultParams: { hue: 0, width: 0.12 },
    controls: [
      { key: 'hue', label: 'Target Hue', type: 'slider', min: 0, max: 360, step: 1, unit: '°', defaultValue: 0 },
      { key: 'width', label: 'Hue Range', type: 'slider', min: 0.03, max: 0.4, step: 0.01, defaultValue: 0.12 },
    ],
  },

  // --- Stylize ---
  {
    type: 'film-grain',
    name: 'Film Grain',
    category: 'Stylize',
    defaultIntensity: 40,
    description: '35mm organic midtone-weighted cinema grain',
    accent: '#A78BFA',
    defaultParams: { size: 1, organic: true },
    controls: [
      { key: 'size', label: 'Grain Size', type: 'slider', min: 0.5, max: 3, step: 0.1, unit: 'x', defaultValue: 1 },
      { key: 'organic', label: 'Midtone Weighted', type: 'toggle', defaultValue: true },
    ],
  },
  {
    type: 'film-damage',
    name: 'Film Damage',
    category: 'Stylize',
    defaultIntensity: 50,
    description: 'Vintage projector scratches, dust & gate flicker',
    accent: '#B45309',
    defaultParams: { scratches: 55, dust: 45, flicker: 35 },
    controls: [
      { key: 'scratches', label: 'Scratches', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 55 },
      { key: 'dust', label: 'Dust & Hair', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 45 },
      { key: 'flicker', label: 'Gate Flicker', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 35 },
    ],
  },
  {
    type: 'drop-shadow',
    name: 'Drop Shadow',
    category: 'Stylize',
    defaultIntensity: 65,
    description: 'Soft directional cast shadow behind foreground layers',
    accent: '#475569',
    defaultParams: { offsetX: 12, offsetY: 14, blur: 18, color: '#000000' },
    controls: [
      { key: 'offsetX', label: 'Offset X', type: 'slider', min: -60, max: 60, step: 1, unit: 'px', defaultValue: 12 },
      { key: 'offsetY', label: 'Offset Y', type: 'slider', min: -60, max: 60, step: 1, unit: 'px', defaultValue: 14 },
      { key: 'blur', label: 'Softness', type: 'slider', min: 0, max: 60, step: 1, unit: 'px', defaultValue: 18 },
      { key: 'color', label: 'Shadow Color', type: 'color', defaultValue: '#000000' },
    ],
  },
  {
    type: 'chromatic',
    name: 'Prism RGB Split',
    category: 'Stylize',
    defaultIntensity: 45,
    description: 'Radial chromatic lens aberration shift',
    accent: '#F43F5E',
    defaultParams: { spread: 45 },
    controls: [
      { key: 'spread', label: 'RGB Spread', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 45 },
    ],
  },
  {
    type: 'glitch-rgb',
    name: 'Glitch RGB',
    category: 'Stylize',
    defaultIntensity: 55,
    description: 'Animated digital block displacement & channel tear',
    accent: '#E879F9',
    defaultParams: { rate: 18, split: 55 },
    controls: [
      { key: 'rate', label: 'Glitch Rate', type: 'slider', min: 4, max: 30, step: 1, unit: 'Hz', defaultValue: 18 },
      { key: 'split', label: 'Channel Split', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 55 },
    ],
  },
  {
    type: 'vhs-crt',
    name: 'VHS / CRT Tape',
    category: 'Stylize',
    defaultIntensity: 60,
    description: 'Analog scanlines, tracking jitter & chroma bleed',
    accent: '#FB7185',
    defaultParams: { scanlines: 60, jitter: 50 },
    controls: [
      { key: 'scanlines', label: 'Scanlines', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 60 },
      { key: 'jitter', label: 'Tracking Jitter', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 50 },
    ],
  },
  {
    type: 'halftone',
    name: 'Halftone Dots',
    category: 'Stylize',
    defaultIntensity: 55,
    description: '30° graphic print comic halftone screen',
    accent: '#FBBF24',
    defaultParams: { dotScale: 55 },
    controls: [
      { key: 'dotScale', label: 'Dot Pitch', type: 'slider', min: 10, max: 100, step: 1, unit: '%', defaultValue: 55 },
    ],
  },
  {
    type: 'pixelate',
    name: 'Pixelate Mosaic',
    category: 'Stylize',
    defaultIntensity: 40,
    description: 'Retro mosaic block quantization',
    accent: '#2DD4BF',
    defaultParams: { blockSize: 40 },
    controls: [
      { key: 'blockSize', label: 'Block Size', type: 'slider', min: 5, max: 100, step: 1, unit: '%', defaultValue: 40 },
    ],
  },
  {
    type: 'vignette',
    name: 'Vignette',
    category: 'Stylize',
    defaultIntensity: 55,
    description: 'Darkened optical lens falloff around edges',
    accent: '#6366F1',
    defaultParams: { softness: 55 },
    controls: [
      { key: 'softness', label: 'Falloff', type: 'slider', min: 10, max: 100, step: 1, unit: '%', defaultValue: 55 },
    ],
  },

  // --- Keying ---
  {
    type: 'chroma-key',
    name: 'Chroma Key',
    category: 'Keying',
    defaultIntensity: 100,
    description: 'GPU YCbCr green/blue screen keyer with spill suppression',
    accent: '#22C55E',
    defaultParams: {
      color: '#00B140',
      tolerance: 35,
      softness: 15,
      spillSuppression: 60,
    },
    controls: [
      { key: 'color', label: 'Key Color', type: 'color', defaultValue: '#00B140' },
      { key: 'tolerance', label: 'Tolerance', type: 'slider', min: 1, max: 100, step: 1, unit: '%', defaultValue: 35 },
      { key: 'softness', label: 'Edge Softness', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 15 },
      { key: 'spillSuppression', label: 'Spill Suppress', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 60 },
    ],
  },
  {
    type: 'luma-key',
    name: 'Luma Key',
    category: 'Keying',
    defaultIntensity: 100,
    description: 'Key out dark or bright luminance ranges cleanly',
    accent: '#CBD5E1',
    defaultParams: { threshold: 18, softness: 12, invert: false },
    controls: [
      { key: 'threshold', label: 'Threshold', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 18 },
      { key: 'softness', label: 'Softness', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 12 },
      { key: 'invert', label: 'Invert Key', type: 'toggle', defaultValue: false },
    ],
  },

  // --- Distort ---
  {
    type: 'lens-distortion',
    name: 'Lens Distortion',
    category: 'Distort',
    defaultIntensity: 45,
    description: 'Brown-Conrady barrel / pincushion optical warp',
    accent: '#0EA5E9',
    defaultParams: { k1: 0.35 },
    controls: [
      { key: 'k1', label: 'Curvature', type: 'slider', min: -1, max: 1, step: 0.02, defaultValue: 0.35 },
    ],
  },
  {
    type: 'mirror-flip',
    name: 'Mirror & Flip',
    category: 'Distort',
    defaultIntensity: 100,
    description: 'Horizontal/vertical flip or symmetrical kaleidoscope mirror',
    accent: '#A855F7',
    defaultParams: { mode: '1' },
    controls: [
      {
        key: 'mode',
        label: 'Mirror Mode',
        type: 'select',
        defaultValue: '1',
        options: [
          { value: '1', label: 'Mirror X (Split)' },
          { value: '2', label: 'Flip Horizontal' },
          { value: '3', label: 'Flip Vertical' },
          { value: '4', label: 'Quad Kaleidoscope' },
        ],
      },
    ],
  },
  {
    type: 'wave-warp',
    name: 'Wave Warp',
    category: 'Distort',
    defaultIntensity: 45,
    description: 'Fluid animated sine-wave liquid ripple distortion',
    accent: '#06B6D4',
    defaultParams: { amplitude: 45, speed: 1 },
    controls: [
      { key: 'amplitude', label: 'Amplitude', type: 'slider', min: 0, max: 100, step: 1, unit: '%', defaultValue: 45 },
      { key: 'speed', label: 'Wave Speed', type: 'slider', min: 0.2, max: 4, step: 0.1, unit: 'x', defaultValue: 1 },
    ],
  },

  // --- Broadcast ---
  {
    type: 'letterbox',
    name: 'Letterbox 2.39:1',
    category: 'Broadcast',
    defaultIntensity: 100,
    description: 'Anamorphic cinema widescreen aspect matte',
    accent: '#64748B',
    defaultParams: { ratio: '2.39' },
    controls: [
      {
        key: 'ratio',
        label: 'Aspect Ratio',
        type: 'select',
        defaultValue: '2.39',
        options: [
          { value: '2.39', label: '2.39:1 Scope' },
          { value: '2.35', label: '2.35:1 Cinema' },
          { value: '2.00', label: '2.00:1 Univisium' },
          { value: '1.85', label: '1.85:1 Flat' },
        ],
      },
    ],
  },
  {
    type: 'broadcast-safe',
    name: 'Broadcast Safe',
    category: 'Broadcast',
    defaultIntensity: 100,
    description: 'Rec.709 16–235 legal limiter with optional zebra warning',
    accent: '#F97316',
    defaultParams: { showZebra: false, zebraThreshold: 92 },
    controls: [
      { key: 'showZebra', label: 'Show Zebra Stripes', type: 'toggle', defaultValue: false },
      { key: 'zebraThreshold', label: 'Zebra IRE', type: 'slider', min: 75, max: 100, step: 1, unit: '%', defaultValue: 92 },
    ],
  },
];

export const TRANSITIONS_CATALOG: TransitionCatalogItem[] = [
  // --- Dissolve (Whisper featured first!) ---
  {
    type: 'whisper',
    name: 'Whisper',
    category: 'Dissolve',
    defaultDuration: 1.0,
    defaultEasing: 'ease-in-out',
    defaultDirection: 'right',
    params: { blur: 0.45, intensity: 1.0, color: '#FFF5E6' },
    controls: [
      { key: 'blur', label: 'Feather Blur', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.45 },
      { key: 'intensity', label: 'Air Drift', type: 'slider', min: 0.3, max: 1.8, step: 0.05, defaultValue: 1.0 },
      { key: 'color', label: 'Bloom Tint', type: 'color', defaultValue: '#FFF5E6' },
    ],
    accent: '#C084FC',
    description: 'Signature ethereal feathered cross-blur, gentle air-drift & warm highlight bloom',
    featured: true,
  },
  {
    type: 'cross-dissolve',
    name: 'Cross Dissolve',
    category: 'Dissolve',
    defaultDuration: 0.75,
    defaultEasing: 'ease-in-out',
    params: {},
    accent: '#60A5FA',
    description: 'Classic smooth opacity blend between clips (⌘T)',
  },
  {
    type: 'additive-dissolve',
    name: 'Additive Dissolve',
    category: 'Dissolve',
    defaultDuration: 0.85,
    defaultEasing: 'ease-in-out',
    params: { intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Highlight Boost', type: 'slider', min: 0.3, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#FBBF24',
    description: 'Luminous optical double-exposure additive crossfade',
  },
  {
    type: 'luma-fade',
    name: 'Luma Fade',
    category: 'Dissolve',
    defaultDuration: 0.9,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.35 },
    controls: [
      { key: 'blur', label: 'Edge Softness', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.35 },
    ],
    accent: '#94A3B8',
    description: 'Luminance-keyed organic reveal from shadows to highlights',
  },
  {
    type: 'blur-dissolve',
    name: 'Blur Dissolve',
    category: 'Dissolve',
    defaultDuration: 0.8,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.55, intensity: 1.0 },
    controls: [
      { key: 'blur', label: 'Blur Radius', type: 'slider', min: 0.1, max: 1, step: 0.05, defaultValue: 0.55 },
    ],
    accent: '#38BDF8',
    description: 'Rack-focus optical defocus crossfade',
  },

  // --- Light & Film ---
  {
    type: 'dip-to-black',
    name: 'Dip to Black',
    category: 'Light & Film',
    defaultDuration: 0.9,
    defaultEasing: 'ease-in-out',
    params: {},
    accent: '#475569',
    description: 'Fade cleanly down through pure cinema black',
  },
  {
    type: 'dip-to-white',
    name: 'Dip to White',
    category: 'Light & Film',
    defaultDuration: 0.65,
    defaultEasing: 'ease-in-out',
    params: {},
    accent: '#E2E8F0',
    description: 'Soft high-key dip through pure white',
  },
  {
    type: 'flash-cut',
    name: 'Flash Cut',
    category: 'Light & Film',
    defaultDuration: 0.4,
    defaultEasing: 'ease-out',
    params: { intensity: 1.1, color: '#FFFBF0' },
    controls: [
      { key: 'intensity', label: 'Flash Exposure', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.1 },
      { key: 'color', label: 'Flash Tint', type: 'color', defaultValue: '#FFFBF0' },
    ],
    accent: '#FEF08A',
    description: 'Snappy camera strobe flash cut at edit point',
  },
  {
    type: 'film-burn',
    name: 'Film Burn',
    category: 'Light & Film',
    defaultDuration: 0.9,
    defaultEasing: 'ease-in-out',
    params: { intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Leak Intensity', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#F97316',
    description: 'Warm analog 35mm light leak & film flare sweep',
  },
  {
    type: 'burn-through',
    name: 'Burn Through',
    category: 'Light & Film',
    defaultDuration: 1.0,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.35, intensity: 1.1 },
    controls: [
      { key: 'intensity', label: 'Ember Glow', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.1 },
    ],
    accent: '#EA580C',
    description: 'Organic charred-ember celluloid burn reveal',
  },
  {
    type: 'bloom-dissolve',
    name: 'Bloom Dissolve',
    category: 'Light & Film',
    defaultDuration: 0.85,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.45, intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Bloom Strength', type: 'slider', min: 0.35, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#FDE047',
    description: 'Dreamy glowing highlight bloom crossfade',
  },

  // --- Movement ---
  {
    type: 'whip-pan',
    name: 'Whip Pan',
    category: 'Movement',
    defaultDuration: 0.45,
    defaultEasing: 'ease-in-out',
    defaultDirection: 'left',
    params: { blur: 0.6, intensity: 1.0 },
    controls: [
      { key: 'blur', label: 'Motion Blur', type: 'slider', min: 0.1, max: 1, step: 0.05, defaultValue: 0.6 },
    ],
    accent: '#EC4899',
    description: 'High-velocity directional camera whip pan with motion blur',
  },
  {
    type: 'whip-spin',
    name: 'Whip Spin',
    category: 'Movement',
    defaultDuration: 0.55,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.5, intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Spin Torque', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#A855F7',
    description: 'Dynamic rotational camera whip spin with mirrored edges',
  },
  {
    type: 'push',
    name: 'Push',
    category: 'Movement',
    defaultDuration: 0.6,
    defaultEasing: 'ease-in-out',
    defaultDirection: 'left',
    params: {},
    accent: '#3B82F6',
    description: 'Incoming clip physically pushes outgoing frame off-screen',
  },
  {
    type: 'slide-left',
    name: 'Slide Over',
    category: 'Movement',
    defaultDuration: 0.65,
    defaultEasing: 'ease-out',
    defaultDirection: 'left',
    params: {},
    accent: '#2563EB',
    description: 'Incoming clip glides smoothly over dimmed outgoing clip',
  },
  {
    type: 'zoom',
    name: 'Zoom In',
    category: 'Movement',
    defaultDuration: 0.55,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.4, intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Zoom Depth', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#10B981',
    description: 'Kinetic radial-blurred optical punch-in transition',
  },
  {
    type: 'zoom-out',
    name: 'Zoom Out',
    category: 'Movement',
    defaultDuration: 0.55,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.4, intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Pullback Depth', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#14B8A6',
    description: 'Dynamic radial-blurred optical pullback transition',
  },

  // --- Geometric ---
  {
    type: 'wipe-right',
    name: 'Linear Wipe',
    category: 'Geometric',
    defaultDuration: 0.7,
    defaultEasing: 'ease-in-out',
    defaultDirection: 'right',
    params: { blur: 0.15 },
    controls: [
      { key: 'blur', label: 'Edge Feather', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.15 },
    ],
    accent: '#06B6D4',
    description: 'Clean feathered directional linear wipe',
  },
  {
    type: 'iris-circle',
    name: 'Iris Circle',
    category: 'Geometric',
    defaultDuration: 0.75,
    defaultEasing: 'ease-in-out',
    params: { blur: 0.18 },
    controls: [
      { key: 'blur', label: 'Edge Feather', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.18 },
    ],
    accent: '#22D3EE',
    description: 'Expanding circular aperture iris reveal',
  },
  {
    type: 'clock-wipe',
    name: 'Clock Wipe',
    category: 'Geometric',
    defaultDuration: 0.8,
    defaultEasing: 'linear',
    params: { blur: 0.12 },
    controls: [
      { key: 'blur', label: 'Sweep Softness', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.12 },
    ],
    accent: '#0EA5E9',
    description: '360° clockwise radial sweep from 12 o’clock',
  },

  // --- Stylized ---
  {
    type: 'glitch-cut',
    name: 'Glitch Cut',
    category: 'Stylized',
    defaultDuration: 0.45,
    defaultEasing: 'linear',
    params: { intensity: 1.1 },
    controls: [
      { key: 'intensity', label: 'Glitch Energy', type: 'slider', min: 0.4, max: 1.8, step: 0.05, defaultValue: 1.1 },
    ],
    accent: '#F43F5E',
    description: 'RGB scanline tear & digital datamosh cut',
  },
  {
    type: 'morph',
    name: 'Fluid Morph',
    category: 'Stylized',
    defaultDuration: 0.85,
    defaultEasing: 'ease-in-out',
    params: { intensity: 1.0 },
    controls: [
      { key: 'intensity', label: 'Warp Flow', type: 'slider', min: 0.35, max: 1.8, step: 0.05, defaultValue: 1.0 },
    ],
    accent: '#8B5CF6',
    description: 'Optical-flow inspired liquid pixel morph blend',
  },
  {
    type: 'cross-warp',
    name: 'Cross Warp',
    category: 'Stylized',
    defaultDuration: 0.75,
    defaultEasing: 'ease-in-out',
    params: {},
    accent: '#6366F1',
    description: 'Sweeping elastic perspective cross-warp',
  },
];

export const TITLE_PRESETS: TitlePresetItem[] = [
  // Index 0 & 1 intentionally kept as center title & lower third for default project templates
  {
    id: 'center-title',
    name: 'Center Title',
    category: 'Openers',
    description: 'Clean cinema title centered with subtle subtitle tracking',
    accent: '#F5C43D',
    defaults: {
      presetId: 'center-title',
      text: 'PACIFIC HIGHWAY',
      subtitle: 'A SHORT DOCUMENTARY',
      fontFamily: SYSTEM_SANS,
      fontSize: 82,
      fontWeight: 700,
      tracking: 6,
      color: '#FFFFFF',
      accentColor: '#F5C43D',
      align: 'center',
      showBackground: false,
      bgColor: '#0C0D12',
      bgOpacity: 65,
      animation: 'fade',
    },
  },
  {
    id: 'lower-third',
    name: 'Lower Third',
    category: 'Lower Thirds',
    description: 'Broadcast-grade accented lower-third nameplate',
    accent: '#3A82F6',
    defaults: {
      presetId: 'lower-third',
      text: 'ELENA VANCE',
      subtitle: 'Cinematographer • Big Sur, CA',
      fontFamily: SYSTEM_SANS,
      fontSize: 44,
      fontWeight: 700,
      tracking: 1,
      color: '#FFFFFF',
      accentColor: '#3A82F6',
      align: 'left',
      showBackground: true,
      bgColor: '#0E1016',
      bgOpacity: 82,
      animation: 'slide-up',
    },
  },
  {
    id: 'bold-opener',
    name: 'Bold Opener',
    category: 'Openers',
    description: 'High-impact oversized display opener with accent rule',
    accent: '#E5484D',
    defaults: {
      presetId: 'bold-opener',
      text: 'HORIZON',
      subtitle: 'EPISODE ONE — INTO THE WILD',
      fontFamily: SYSTEM_SANS,
      fontSize: 118,
      fontWeight: 900,
      tracking: 10,
      color: '#FFFFFF',
      accentColor: '#E5484D',
      align: 'center',
      showBackground: false,
      bgColor: '#09090B',
      bgOpacity: 70,
      animation: 'pop',
    },
  },
  {
    id: 'minimal-tag',
    name: 'Minimal Tag',
    category: 'Lower Thirds',
    description: 'Ultra-clean editorial corner tag with hairline bar',
    accent: '#10B981',
    defaults: {
      presetId: 'minimal-tag',
      text: 'BIG SUR COAST',
      subtitle: '36.2704° N, 121.8081° W',
      fontFamily: SYSTEM_SANS,
      fontSize: 32,
      fontWeight: 600,
      tracking: 4,
      color: '#F8FAFC',
      accentColor: '#10B981',
      align: 'left',
      showBackground: false,
      bgColor: '#09090B',
      bgOpacity: 50,
      animation: 'fade',
    },
  },
  {
    id: 'kinetic-pop',
    name: 'Kinetic Pop',
    category: 'Social & Captions',
    description: 'Punchy energetic social-media pop headline with stroke',
    accent: '#FACC15',
    defaults: {
      presetId: 'kinetic-pop',
      text: 'WATCH THIS!',
      subtitle: 'WAIT FOR THE DROP',
      fontFamily: SYSTEM_SANS,
      fontSize: 92,
      fontWeight: 900,
      tracking: 2,
      color: '#FFFFFF',
      accentColor: '#FACC15',
      align: 'center',
      showBackground: false,
      strokeColor: '#09090B',
      strokeWidth: 8,
      animation: 'pop',
    },
  },
  {
    id: 'glass-pill',
    name: 'Glass Pill',
    category: 'Lower Thirds',
    description: 'Frosted translucent pill badge with glowing dot',
    accent: '#6366F1',
    defaults: {
      presetId: 'glass-pill',
      text: 'LIVE FROM TOKYO',
      subtitle: 'Shibuya Crossing • 4K 60fps',
      fontFamily: SYSTEM_SANS,
      fontSize: 36,
      fontWeight: 600,
      tracking: 1,
      color: '#FFFFFF',
      accentColor: '#6366F1',
      align: 'left',
      showBackground: true,
      bgColor: '#161822',
      bgOpacity: 74,
      badgeText: 'LIVE',
      animation: 'slide-up',
    },
  },
  {
    id: 'news-ticker',
    name: 'News Ticker',
    category: 'Lower Thirds',
    description: 'Full-width broadcast breaking-news ribbon & scrolling crawl',
    accent: '#EF4444',
    defaults: {
      presetId: 'news-ticker',
      text: 'BREAKING NEWS',
      subtitle: 'ACTION STUDIO 2.0 LAUNCHES WITH HARDWARE WEBGL2 COMPOSITING & 23 GPU TRANSITIONS • ',
      fontFamily: SYSTEM_SANS,
      fontSize: 30,
      fontWeight: 800,
      tracking: 2,
      color: '#FFFFFF',
      accentColor: '#EF4444',
      align: 'left',
      showBackground: true,
      bgColor: '#0F172A',
      bgOpacity: 92,
      badgeText: 'BREAKING',
      animation: 'fade',
    },
  },
  {
    id: 'split-reveal',
    name: 'Split Reveal',
    category: 'Openers',
    description: 'Cinematic masked horizontal split-line opener',
    accent: '#E5A93C',
    defaults: {
      presetId: 'split-reveal',
      text: 'GOLDEN HOUR',
      subtitle: 'SHOT ON LOCATION',
      fontFamily: EDITORIAL_SERIF,
      fontSize: 78,
      fontWeight: 700,
      tracking: 8,
      color: '#F8F4EC',
      accentColor: '#E5A93C',
      align: 'center',
      showBackground: false,
      animation: 'slide-up',
    },
  },
  {
    id: 'typewriter-code',
    name: 'Typewriter Code',
    category: 'Openers',
    description: 'Monospace terminal typewriter with blinking cursor',
    accent: '#22C55E',
    defaults: {
      presetId: 'typewriter-code',
      text: '> RENDER_PIPELINE --GPU',
      subtitle: 'INITIALIZING WEBGL2 SHADERS // 60FPS',
      fontFamily: CODE_MONO,
      fontSize: 52,
      fontWeight: 600,
      tracking: 2,
      color: '#E2E8F0',
      accentColor: '#22C55E',
      align: 'left',
      showBackground: true,
      bgColor: '#090D12',
      bgOpacity: 84,
      animation: 'typewriter',
    },
  },
  {
    id: 'end-credits',
    name: 'End Credits',
    category: 'Credits & Callouts',
    description: 'Classic smooth vertical rolling cinema credits',
    accent: '#94A3B8',
    defaults: {
      presetId: 'end-credits',
      text: 'DIRECTED & EDITED IN ACTION',
      subtitle: 'Cinematography • Sound Design • Color Grading',
      fontFamily: SYSTEM_SANS,
      fontSize: 48,
      fontWeight: 600,
      tracking: 4,
      color: '#F2F2F7',
      accentColor: '#94A3B8',
      align: 'center',
      showBackground: false,
      animation: 'none',
    },
  },
  {
    id: 'callout-box',
    name: 'Callout Box',
    category: 'Credits & Callouts',
    description: 'Technical HUD callout card with pointer leader line',
    accent: '#06B6D4',
    defaults: {
      presetId: 'callout-box',
      text: 'ANAMORPHIC 50MM',
      subtitle: 'T2.0 • 1/48 Shutter • ISO 800',
      fontFamily: SYSTEM_SANS,
      fontSize: 34,
      fontWeight: 700,
      tracking: 2,
      color: '#FFFFFF',
      accentColor: '#06B6D4',
      align: 'left',
      showBackground: true,
      bgColor: '#0B1220',
      bgOpacity: 82,
      animation: 'slide-up',
    },
  },
  {
    id: 'chapter-marker',
    name: 'Chapter Marker',
    category: 'Credits & Callouts',
    description: 'Numbered chapter divider card with badge & rule',
    accent: '#F97316',
    defaults: {
      presetId: 'chapter-marker',
      text: 'THE COASTLINE',
      subtitle: 'MILES 12 TO 48',
      fontFamily: SYSTEM_SANS,
      fontSize: 74,
      fontWeight: 800,
      tracking: 4,
      color: '#FFFFFF',
      accentColor: '#F97316',
      align: 'left',
      showBackground: true,
      bgColor: '#0C0E14',
      bgOpacity: 72,
      badgeText: 'CHAPTER 01',
      animation: 'slide-up',
    },
  },
  {
    id: 'social-handle',
    name: 'Social Handle',
    category: 'Social & Captions',
    description: 'Sleek creator @handle pill for Reels, TikTok & Shorts',
    accent: '#EC4899',
    defaults: {
      presetId: 'social-handle',
      text: '@actionstudio',
      subtitle: 'FOLLOW FOR DAILY EDITS',
      fontFamily: SYSTEM_SANS,
      fontSize: 40,
      fontWeight: 700,
      tracking: 1,
      color: '#FFFFFF',
      accentColor: '#EC4899',
      align: 'left',
      showBackground: true,
      bgColor: '#12121A',
      bgOpacity: 82,
      badgeText: '@',
      animation: 'pop',
    },
  },
  {
    id: 'youtube-subscribe',
    name: 'YouTube Subscribe',
    category: 'Social & Captions',
    description: 'Animated subscribe CTA pill with notification bell',
    accent: '#FF0033',
    defaults: {
      presetId: 'youtube-subscribe',
      text: 'SUBSCRIBE',
      subtitle: 'Action Filmmaking • 128K',
      fontFamily: SYSTEM_SANS,
      fontSize: 38,
      fontWeight: 800,
      tracking: 2,
      color: '#FFFFFF',
      accentColor: '#FF0033',
      align: 'center',
      showBackground: true,
      bgColor: '#141418',
      bgOpacity: 88,
      badgeText: '▶',
      animation: 'pop',
    },
  },
  {
    id: 'cinematic-sub',
    name: 'Cinematic Subtitle',
    category: 'Social & Captions',
    description: 'Letterbox-friendly dramatic movie subtitle',
    accent: '#FDE68A',
    defaults: {
      presetId: 'cinematic-sub',
      text: 'Every frame tells a story before a single word is spoken.',
      subtitle: '',
      fontFamily: EDITORIAL_SERIF,
      fontSize: 44,
      fontWeight: 500,
      tracking: 1,
      color: '#FEF9C3',
      accentColor: '#FDE68A',
      align: 'center',
      showBackground: false,
      bgColor: '#000000',
      bgOpacity: 50,
      animation: 'fade',
    },
  },
  {
    id: 'quote-card',
    name: 'Quote Card',
    category: 'Credits & Callouts',
    description: 'Editorial pull-quote card with oversized quotation mark',
    accent: '#A78BFA',
    defaults: {
      presetId: 'quote-card',
      text: 'Cinema is a matter of what’s in the frame and what’s out.',
      subtitle: '— MARTIN SCORSESE',
      fontFamily: EDITORIAL_SERIF,
      fontSize: 54,
      fontWeight: 600,
      tracking: 0.5,
      color: '#F8FAFC',
      accentColor: '#A78BFA',
      align: 'center',
      showBackground: true,
      bgColor: '#0F111A',
      bgOpacity: 78,
      animation: 'fade',
    },
  },
];

export const GENERATOR_PRESETS: GeneratorPresetItem[] = [
  {
    id: 'solid-color',
    name: 'Solid Color',
    category: 'Solids',
    description: 'Clean customizable solid color matte',
    accent: '#3B82F6',
    defaults: {
      presetId: 'solid-color',
      primaryColor: '#12151C',
      secondaryColor: '#1E293B',
    },
  },
  {
    id: 'linear-gradient',
    name: 'Linear Gradient',
    category: 'Gradients',
    description: 'Directional multi-stop studio gradient backdrop',
    accent: '#0EA5E9',
    defaults: {
      presetId: 'linear-gradient',
      primaryColor: '#0F2027',
      secondaryColor: '#2C5364',
      tertiaryColor: '#203A43',
      angle: 135,
    },
  },
  {
    id: 'radial-gradient',
    name: 'Radial Gradient',
    category: 'Gradients',
    description: 'Soft spotlight vignette gradient backdrop',
    accent: '#8B5CF6',
    defaults: {
      presetId: 'radial-gradient',
      primaryColor: '#312E81',
      secondaryColor: '#09090B',
      scale: 1,
    },
  },
  {
    id: 'smpte-bars',
    name: 'SMPTE Color Bars',
    category: 'Broadcast',
    description: 'HD Rec.709 75% SMPTE broadcast calibration bars',
    accent: '#FACC15',
    defaults: {
      presetId: 'smpte-bars',
      primaryColor: '#FFFFFF',
      secondaryColor: '#000000',
    },
  },
  {
    id: 'film-countdown',
    name: 'Film Countdown',
    category: 'Broadcast',
    description: 'Classic SMPTE 5-second radar sweep leader countdown',
    accent: '#E5E7EB',
    defaults: {
      presetId: 'film-countdown',
      primaryColor: '#F3F4F6',
      secondaryColor: '#18181B',
      speed: 1,
    },
  },
  {
    id: 'timecode-burn',
    name: 'Timecode Burn-In',
    category: 'Broadcast',
    description: 'Live running SMPTE timecode slate overlay',
    accent: '#22C55E',
    defaults: {
      presetId: 'timecode-burn',
      primaryColor: '#FFFFFF',
      secondaryColor: '#0B0D12',
      label: 'REC TC',
    },
  },
  {
    id: 'grid-overlay',
    name: 'Grid Overlay',
    category: 'Patterns',
    description: 'Precision motion-graphics alignment grid',
    accent: '#06B6D4',
    defaults: {
      presetId: 'grid-overlay',
      primaryColor: '#38BDF8',
      secondaryColor: '#090D16',
      density: 12,
    },
  },
  {
    id: 'noise-grain',
    name: 'Noise & Grain',
    category: 'Patterns',
    description: 'Animated analog static & cinema texture generator',
    accent: '#94A3B8',
    defaults: {
      presetId: 'noise-grain',
      primaryColor: '#E2E8F0',
      secondaryColor: '#0F172A',
      density: 50,
      speed: 24,
    },
  },
  {
    id: 'lower-third-bar',
    name: 'Lower Third Bar',
    category: 'Elements',
    description: 'Animated graphic lower-third accent ribbon',
    accent: '#EC4899',
    defaults: {
      presetId: 'lower-third-bar',
      primaryColor: '#EC4899',
      secondaryColor: '#0F111A',
      label: 'LOWER THIRD',
    },
  },
  {
    id: 'checkerboard',
    name: 'Checkerboard',
    category: 'Patterns',
    description: 'Alpha calibration checkerboard pattern',
    accent: '#CBD5E1',
    defaults: {
      presetId: 'checkerboard',
      primaryColor: '#334155',
      secondaryColor: '#1E293B',
      scale: 48,
    },
  },
];

export interface ColorPreset {
  name: string;
  grade: ClipColorGrade;
}

export const COLOR_PRESETS: ColorPreset[] = [
  {
    name: 'Neutral (Reset)',
    grade: createDefaultColorGrade(),
  },
  {
    name: 'Teal & Orange',
    grade: {
      ...createDefaultColorGrade(),
      contrast: 18,
      saturation: 16,
      temperature: 10,
      shadows: { x: -0.35, y: 0.15, luma: -0.08 },
      highlights: { x: 0.35, y: -0.1, luma: 0.06 },
    },
  },
  {
    name: 'Golden Hour',
    grade: {
      ...createDefaultColorGrade(),
      exposure: 8,
      contrast: 12,
      saturation: 22,
      temperature: 34,
      midtones: { x: 0.25, y: 0.08, luma: 0.05 },
    },
  },
  {
    name: 'Nordic Cool',
    grade: {
      ...createDefaultColorGrade(),
      contrast: 22,
      saturation: -18,
      temperature: -28,
      shadows: { x: -0.25, y: 0.2, luma: -0.05 },
    },
  },
  {
    name: 'Noir Matte',
    grade: {
      ...createDefaultColorGrade(),
      contrast: 36,
      saturation: -100,
      exposure: -6,
      shadows: { x: 0, y: 0, luma: -0.15 },
    },
  },
];

// Backward-compatible & Wave 2 singular/plural aliases
export const EFFECT_CATALOG = EFFECTS_CATALOG;
export const TRANSITION_CATALOG = TRANSITIONS_CATALOG;
export const TITLE_CATALOG = TITLE_PRESETS;
export const GENERATOR_CATALOG = GENERATOR_PRESETS;
