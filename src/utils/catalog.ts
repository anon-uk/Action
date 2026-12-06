import type {
  ClipColorGrade,
  EffectType,
  GeneratorSettings,
  TitleSettings,
  TransitionType,
} from '../types/editor';
import { createDefaultColorGrade } from '../types/editor';

export interface EffectCatalogItem {
  type: EffectType;
  name: string;
  category: 'Blur' | 'Stylize' | 'Color' | 'Cinema';
  defaultIntensity: number;
  description: string;
}

export interface TransitionCatalogItem {
  type: TransitionType;
  name: string;
  category: 'Dissolves' | 'Movements' | 'Wipes';
  defaultDuration: number;
  description: string;
}

export interface TitlePresetItem {
  id: string;
  name: string;
  category: 'Build In/Out' | 'Lower Thirds' | 'Credits' | 'Bumper';
  defaults: TitleSettings;
}

export interface GeneratorPresetItem {
  id: string;
  name: string;
  category: 'Solids' | 'Elements';
  defaults: GeneratorSettings;
}

export const EFFECTS_CATALOG: EffectCatalogItem[] = [
  {
    type: 'gaussian-blur',
    name: 'Gaussian Blur',
    category: 'Blur',
    defaultIntensity: 35,
    description: 'Smooth optical lens blur',
  },
  {
    type: 'vignette',
    name: 'Vignette',
    category: 'Cinema',
    defaultIntensity: 55,
    description: 'Darkened optical lens falloff',
  },
  {
    type: 'film-grain',
    name: 'Film Grain',
    category: 'Stylize',
    defaultIntensity: 40,
    description: '35mm organic cinema grain',
  },
  {
    type: 'black-and-white',
    name: 'Black & White',
    category: 'Color',
    defaultIntensity: 100,
    description: 'High-contrast monochrome grade',
  },
  {
    type: 'sepia',
    name: 'Aged Film',
    category: 'Color',
    defaultIntensity: 70,
    description: 'Warm archival sepia tone',
  },
  {
    type: 'letterbox',
    name: 'Letterbox 2.39:1',
    category: 'Cinema',
    defaultIntensity: 100,
    description: 'Anamorphic widescreen matte',
  },
  {
    type: 'chromatic',
    name: 'Prism RGB Split',
    category: 'Stylize',
    defaultIntensity: 45,
    description: 'Chromatic lens aberration shift',
  },
  {
    type: 'sharpen',
    name: 'Sharpen',
    category: 'Cinema',
    defaultIntensity: 50,
    description: 'Crisp micro-contrast detail boost',
  },
];

export const TRANSITIONS_CATALOG: TransitionCatalogItem[] = [
  {
    type: 'cross-dissolve',
    name: 'Cross Dissolve',
    category: 'Dissolves',
    defaultDuration: 0.75,
    description: 'Classic FCP default opacity blend (⌘T)',
  },
  {
    type: 'dip-to-black',
    name: 'Fade to Color (Black)',
    category: 'Dissolves',
    defaultDuration: 0.9,
    description: 'Dip cleanly through pure black',
  },
  {
    type: 'dip-to-white',
    name: 'Flash Frame (White)',
    category: 'Dissolves',
    defaultDuration: 0.5,
    description: 'Bright camera flash dissolve',
  },
  {
    type: 'slide-left',
    name: 'Slide',
    category: 'Movements',
    defaultDuration: 0.65,
    description: 'Incoming clip slides over outgoing',
  },
  {
    type: 'wipe-right',
    name: 'Edge Wipe',
    category: 'Wipes',
    defaultDuration: 0.7,
    description: 'Clean horizontal directional wipe',
  },
  {
    type: 'zoom',
    name: 'Zoom Push',
    category: 'Movements',
    defaultDuration: 0.6,
    description: 'Dynamic optical zoom transition',
  },
];

export const TITLE_PRESETS: TitlePresetItem[] = [
  {
    id: 'basic-title',
    name: 'Basic Title',
    category: 'Bumper',
    defaults: {
      presetId: 'basic-title',
      text: 'PACIFIC HIGHWAY',
      subtitle: 'A SHORT DOCUMENTARY',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
      fontSize: 78,
      color: '#FFFFFF',
      accentColor: '#F5C43D',
      align: 'center',
      showBackground: false,
    },
  },
  {
    id: 'lower-third',
    name: 'Basic Lower Third',
    category: 'Lower Thirds',
    defaults: {
      presetId: 'lower-third',
      text: 'ELENA VANCE',
      subtitle: 'Cinematographer • Big Sur, CA',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
      fontSize: 42,
      color: '#FFFFFF',
      accentColor: '#3A82F6',
      align: 'left',
      showBackground: true,
    },
  },
  {
    id: 'cinematic-opener',
    name: 'Cinematic Tracked',
    category: 'Build In/Out',
    defaults: {
      presetId: 'cinematic-opener',
      text: 'GOLDEN HOUR',
      subtitle: 'SHOT ON LOCATION',
      fontFamily: '"Georgia", serif',
      fontSize: 68,
      color: '#F8F4EC',
      accentColor: '#E5A93C',
      align: 'center',
      showBackground: false,
    },
  },
  {
    id: 'bold-callout',
    name: 'Bold Stamp',
    category: 'Bumper',
    defaults: {
      presetId: 'bold-callout',
      text: 'CHAPTER 01',
      subtitle: 'THE COASTLINE',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
      fontSize: 88,
      color: '#FFFFFF',
      accentColor: '#E5484D',
      align: 'center',
      showBackground: true,
    },
  },
  {
    id: 'scrolling-credits',
    name: 'Scrolling Credits',
    category: 'Credits',
    defaults: {
      presetId: 'scrolling-credits',
      text: 'DIRECTED & EDITED IN ACTION',
      subtitle: 'Cinematography • Sound Design • Color Grading',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif',
      fontSize: 44,
      color: '#F2F2F7',
      accentColor: '#8E8E93',
      align: 'center',
      showBackground: false,
    },
  },
];

export const GENERATOR_PRESETS: GeneratorPresetItem[] = [
  {
    id: 'solid-color',
    name: 'Custom Solid',
    category: 'Solids',
    defaults: {
      presetId: 'solid-color',
      primaryColor: '#12151C',
      secondaryColor: '#1E293B',
    },
  },
  {
    id: 'gradient-backdrop',
    name: 'Gradient Matte',
    category: 'Solids',
    defaults: {
      presetId: 'gradient-backdrop',
      primaryColor: '#0F2027',
      secondaryColor: '#2C5364',
    },
  },
  {
    id: 'color-bars',
    name: 'SMPTE Color Bars',
    category: 'Elements',
    defaults: {
      presetId: 'color-bars',
      primaryColor: '#FFFFFF',
      secondaryColor: '#000000',
    },
  },
  {
    id: 'countdown',
    name: 'Film Leader Countdown',
    category: 'Elements',
    defaults: {
      presetId: 'countdown',
      primaryColor: '#E5E5EA',
      secondaryColor: '#1C1C1E',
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
