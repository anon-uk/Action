export type MediaKind = 'video' | 'audio' | 'image' | 'title' | 'generator' | 'gap' | 'compound';

export type RatingState = 'none' | 'favorite' | 'rejected';

export type TimelineTool = 'select' | 'trim' | 'position' | 'range' | 'blade' | 'zoom' | 'hand';

export type InspectorTab = 'video' | 'color' | 'audio' | 'title' | 'info';

export type BrowserMode = 'libraries' | 'titles';

export type BrowserViewStyle = 'filmstrip' | 'list';

export type BrowserFilter = 'all' | 'hide-rejected' | 'favorites' | 'rejected' | 'unused';

export type ViewerOverlayMode = 'none' | 'transform' | 'crop';

export type BlendMode = 'source-over' | 'screen' | 'multiply' | 'overlay' | 'lighten' | 'darken';

export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

export interface Keyframe {
  time: number; // local offset in seconds from clip start (0..duration)
  value: number;
  easing?: KeyframeEasing;
}

export interface ClipTransform {
  x: number; // pixels offset from center (-960..960)
  y: number; // pixels offset from center (-540..540)
  scaleX: number; // percentage (100 = 1x)
  scaleY: number; // percentage (100 = 1x)
  scaleLinked: boolean;
  rotation: number; // degrees
  opacity: number; // 0..100
  blendMode: BlendMode;
  keyframes: {
    x?: Keyframe[];
    y?: Keyframe[];
    scale?: Keyframe[];
    rotation?: Keyframe[];
    opacity?: Keyframe[];
  };
}

export interface ClipCrop {
  left: number; // percentage 0..50
  right: number;
  top: number;
  bottom: number;
}

export interface ColorWheelValue {
  x: number; // -1..1 (hue/sat offset)
  y: number; // -1..1
  luma: number; // -1..1
}

export interface ColorCurves {
  luma: [number, number][];
  r: [number, number][];
  g: [number, number][];
  b: [number, number][];
}

export interface CubeLutData {
  name: string;
  size: number;
  data: number[]; // flattened RGB floats (size^3 * 3)
  intensity: number; // 0..100
}

export interface ClipColorGrade {
  enabled: boolean;
  exposure: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  temperature: number; // -100..100
  global: ColorWheelValue;
  shadows: ColorWheelValue;
  midtones: ColorWheelValue;
  highlights: ColorWheelValue;
  curves?: ColorCurves;
  lut?: CubeLutData | null;
}

export interface ClipAudioEq {
  enabled: boolean;
  highPassHz: number; // 0 (off) or 20..300 Hz
  lowGainDb: number; // -12..+12
  midGainDb: number; // -12..+12
  highGainDb: number; // -12..+12
}

export interface ClipAudioCompressor {
  enabled: boolean;
  thresholdDb: number; // -40..0
  ratio: number; // 1..12
  makeupDb: number; // 0..18
}

export interface ClipAudioSettings {
  volumeDb: number; // -60..+12
  pan: number; // -100..100
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  muted: boolean;
  eq?: ClipAudioEq;
  compressor?: ClipAudioCompressor;
}

export interface TitleSettings {
  presetId: string;
  text: string;
  subtitle?: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  accentColor: string;
  align: 'left' | 'center' | 'right';
  showBackground: boolean;
}

export interface GeneratorSettings {
  presetId: string;
  primaryColor: string;
  secondaryColor: string;
}

export type EffectType =
  | 'gaussian-blur'
  | 'vignette'
  | 'film-grain'
  | 'black-and-white'
  | 'sepia'
  | 'letterbox'
  | 'chromatic'
  | 'sharpen';

export interface ClipEffect {
  id: string;
  type: EffectType;
  name: string;
  enabled: boolean;
  intensity: number; // 0..100
}

export type TransitionType =
  | 'cross-dissolve'
  | 'dip-to-black'
  | 'dip-to-white'
  | 'slide-left'
  | 'wipe-right'
  | 'zoom';

export interface TimelineTransition {
  id: string;
  type: TransitionType;
  name: string;
  /** Attached to the edit point AFTER this primary clip id */
  afterClipId: string;
  duration: number; // seconds (e.g. 0.5 or 1.0)
}

export interface TimelineMarker {
  id: string;
  time: number; // project time in seconds
  label: string;
  color: 'blue' | 'green' | 'red' | 'orange';
}

export interface MediaAsset {
  id: string;
  eventId: string;
  name: string;
  kind: MediaKind;
  duration: number; // seconds
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  rating: RatingState;
  keywords: string[];
  /** Object URL for imported local video/audio/image */
  srcUrl?: string;
  /** Built-in procedural scene ID for demo media */
  proceduralId?: string;
  /** Base64 thumbnail data URLs for filmstrip display */
  thumbnails: string[];
  /** Normalized waveform peaks (0..1) */
  waveform: number[];
  /** Default title/generator settings if applicable */
  titleDefaults?: TitleSettings;
  generatorDefaults?: GeneratorSettings;
  /** Browser in/out range selection in seconds */
  rangeIn?: number;
  rangeOut?: number;
  notes?: string;
  /** True when the original File blob is persisted in IndexedDB */
  persisted?: boolean;
  createdAt: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  kind: MediaKind;
  /**
   * lane === 0 => Primary Storyline (magnetic!)
   * lane > 0   => Connected clip above primary storyline (B-roll, Titles, Generators)
   * lane < 0   => Connected audio clip below primary storyline (Music, SFX, Dialogue)
   */
  lane: number;
  /** Start time in project timeline (computed magnetically for lane 0; anchored for lane !== 0) */
  startTime: number;
  /** In-point offset within the source media asset (seconds) */
  sourceIn: number;
  /** Visible duration on the timeline (seconds) */
  duration: number;
  /** Max duration of the source media asset */
  sourceDuration: number;
  /** For connected clips (lane !== 0): ID of primary storyline clip it is pinned to */
  anchorClipId?: string;
  /** For connected clips: offset in seconds from anchorClip.startTime */
  anchorOffset?: number;
  disabled?: boolean;
  /** Playback speed multiplier (e.g. 0.5 = 50% slow-mo, 1 = 100%, 2 = 200% fast) */
  speed: number;
  /** Reverse playback flag */
  reversed: boolean;
  transform: ClipTransform;
  crop: ClipCrop;
  color: ClipColorGrade;
  audio: ClipAudioSettings;
  effects: ClipEffect[];
  title?: TitleSettings;
  generator?: GeneratorSettings;
  /** For Compound Clips (kind === 'compound'): original constituent clips (offsets relative to compound start) */
  nestedClips?: TimelineClip[];
}

export interface CaptionCue {
  id: string;
  startTime: number; // project timeline seconds
  endTime: number;
  text: string;
}

export interface CaptionStyle {
  fontSize: number; // px at 1080p
  color: string;
  bgOpacity: number; // 0..100
  yPosition: number; // % from top (50..95)
}

export type ScopeMode = 'waveform' | 'parade' | 'vectorscope';

export interface FcpEvent {
  id: string;
  name: string;
  keywords: string[];
}

export interface FcpProject {
  id: string;
  eventId: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: TimelineClip[];
  transitions: TimelineTransition[];
  markers: TimelineMarker[];
  captions?: CaptionCue[];
  captionStyle?: CaptionStyle;
}

export interface FcpLibrary {
  id: string;
  name: string;
  events: FcpEvent[];
}

export interface ExportSettings {
  filename: string;
  width: number;
  height: number;
  fps: number;
  format: 'mp4' | 'webm';
  quality: 'high' | 'medium';
}

export type ThemeSeed = 'indigo' | 'coral' | 'sage' | 'amber' | 'obsidian';
export type UiDensity = 'compact' | 'comfortable' | 'spacious';

export type TimecodeDisplay = 'smpte' | 'frames' | 'seconds';
export type ColorWorkingSpace = 'rec709' | 'rec2020' | 'p3';
export type PlaybackQuality = 'quality' | 'performance';
export type ViewerBackground = 'black' | 'slate' | 'checkerboard';
export type ViewerGridOverlay = 'none' | 'thirds' | 'crosshair' | 'golden';
export type LoudnessTarget = 'none' | 'web-14' | 'ebu-23' | 'atsc-24';
export type WhisperModelTier = 'tiny' | 'base' | 'small';

export interface EditorSettings {
  theme: ThemeSeed;
  uiDensity: UiDensity;
  showToolbarLabels: boolean;
  // Project & Sequence
  timecodeDisplay: TimecodeDisplay;
  colorSpace: ColorWorkingSpace;
  // Playback & Viewer
  playbackQuality: PlaybackQuality;
  viewerBackground: ViewerBackground;
  viewerGridOverlay: ViewerGridOverlay;
  preRollSeconds: number;
  // Editing & Timeline
  defaultTransitionDuration: number; // seconds
  defaultStillDuration: number; // seconds
  snapThresholdPx: number;
  nudgeFrames: 1 | 5 | 10;
  showClipFilmstrips: boolean;
  showClipRoleBadges: boolean;
  undoDepth: 20 | 50 | 100;
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: 2 | 30 | 60;
  // Audio & Mixing + On-Device AI
  defaultFps: 24 | 30 | 60;
  audioSampleRate: 44100 | 48000 | 96000;
  loudnessTarget: LoudnessTarget;
  masterLimiter: boolean;
  showWaveformClipping: boolean;
  audioReferenceDb: 0 | -6 | -12;
  defaultAudioFade: number; // seconds
  whisperModel: WhisperModelTier;
  // Export & Delivery
  defaultExportWidth: number;
  defaultExportHeight: number;
  defaultExportFormat: 'mp4' | 'webm';
  defaultExportQuality: 'high' | 'medium';
  defaultExportBitrate: 'broadcast' | 'master' | 'web';
}

export function createDefaultSettings(): EditorSettings {
  return {
    theme: 'indigo',
    uiDensity: 'comfortable',
    showToolbarLabels: true,
    timecodeDisplay: 'smpte',
    colorSpace: 'rec709',
    playbackQuality: 'quality',
    viewerBackground: 'black',
    viewerGridOverlay: 'none',
    preRollSeconds: 2,
    defaultTransitionDuration: 0.75,
    defaultStillDuration: 5.0,
    snapThresholdPx: 10,
    nudgeFrames: 1,
    showClipFilmstrips: true,
    showClipRoleBadges: true,
    undoDepth: 50,
    autoSaveEnabled: true,
    autoSaveIntervalSec: 2,
    defaultFps: 30,
    audioSampleRate: 48000,
    loudnessTarget: 'web-14',
    masterLimiter: true,
    showWaveformClipping: true,
    audioReferenceDb: 0,
    defaultAudioFade: 0.05,
    whisperModel: 'base',
    defaultExportWidth: 1920,
    defaultExportHeight: 1080,
    defaultExportFormat: 'mp4',
    defaultExportQuality: 'high',
    defaultExportBitrate: 'master',
  };
}

export interface EditorState {
  library: FcpLibrary;
  assets: MediaAsset[];
  projects: FcpProject[];
  activeEventId: string;
  activeProjectId: string;
  activeSmartCollection: string | null; // 'all-video' | 'audio-only' | 'favorites' | null
  activeKeywordFilter: string | null;

  // Selection
  selectedAssetId: string | null;
  selectedClipIds: string[];
  selectedTransitionId: string | null;

  // Timeline playback & transport
  playhead: number; // seconds
  isPlaying: boolean;
  playbackRate: number; // -4, -2, -1, 1, 2, 4
  loopPlayback: boolean;

  // Skimmer (FCP iconic red line)
  skimmingEnabled: boolean;
  audioSkimmingEnabled: boolean;
  skimmerSource: 'none' | 'timeline' | 'browser';
  skimmerTime: number;
  skimmerAssetId: string | null;

  // Tools & Timeline settings
  activeTool: TimelineTool;
  snappingEnabled: boolean;
  soloEnabled: boolean;
  timelineZoom: number; // pixels per second (10..300)
  clipHeight: number; // 44..92

  // Timeline range selection (for R tool)
  timelineRange: { start: number; end: number } | null;

  // Clipboard (⌘C / ⌘V / ⇧⌘V Paste Attributes)
  clipboardClip: TimelineClip | null;

  // Global Editor Settings
  settings: EditorSettings;

  // UI Panels
  showLibrariesSidebar: boolean;
  showBrowser: boolean;
  showInspector: boolean;
  showEffectsDrawer: boolean;
  effectsDrawerTab: 'effects' | 'transitions';
  showTimelineIndex: boolean;
  showVideoScopes: boolean;
  scopeMode: ScopeMode;
  browserMode: BrowserMode;
  browserViewStyle: BrowserViewStyle;
  browserFilter: BrowserFilter;
  browserSearch: string;
  inspectorTab: InspectorTab;
  viewerOverlay: ViewerOverlayMode;
  viewerZoom: 'fit' | '50' | '100' | '200';
  showSafeZones: boolean;
  splitCompareEnabled: boolean;
  splitCompareX: number; // 0..1 normalized horizontal split
  expandedAnimationClipIds: string[];
  selectedCaptionId: string | null;

  // Modals & background tasks
  showShareModal: boolean;
  showShortcutsModal: boolean;
  showSettingsModal: boolean;
  settingsModalTab?: string;
  exportProgress: number | null; // 0..1 or null

  // History
  past: FcpProject[];
  future: FcpProject[];
}

export function createDefaultCaptionStyle(): CaptionStyle {
  return {
    fontSize: 42,
    color: '#ffffff',
    bgOpacity: 72,
    yPosition: 86,
  };
}

export function createDefaultCurves(): ColorCurves {
  return {
    luma: [
      [0, 0],
      [1, 1],
    ],
    r: [
      [0, 0],
      [1, 1],
    ],
    g: [
      [0, 0],
      [1, 1],
    ],
    b: [
      [0, 0],
      [1, 1],
    ],
  };
}

export function createDefaultAudioEq(): ClipAudioEq {
  return {
    enabled: false,
    highPassHz: 0,
    lowGainDb: 0,
    midGainDb: 0,
    highGainDb: 0,
  };
}

export function createDefaultAudioCompressor(): ClipAudioCompressor {
  return {
    enabled: false,
    thresholdDb: -18,
    ratio: 3,
    makeupDb: 0,
  };
}

export function createDefaultTransform(): ClipTransform {
  return {
    x: 0,
    y: 0,
    scaleX: 100,
    scaleY: 100,
    scaleLinked: true,
    rotation: 0,
    opacity: 100,
    blendMode: 'source-over',
    keyframes: {},
  };
}

export function createDefaultCrop(): ClipCrop {
  return { left: 0, right: 0, top: 0, bottom: 0 };
}

export function createDefaultColorGrade(): ClipColorGrade {
  return {
    enabled: true,
    exposure: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    global: { x: 0, y: 0, luma: 0 },
    shadows: { x: 0, y: 0, luma: 0 },
    midtones: { x: 0, y: 0, luma: 0 },
    highlights: { x: 0, y: 0, luma: 0 },
    curves: createDefaultCurves(),
    lut: null,
  };
}

export function createDefaultAudioSettings(): ClipAudioSettings {
  return {
    volumeDb: 0,
    pan: 0,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
    eq: createDefaultAudioEq(),
    compressor: createDefaultAudioCompressor(),
  };
}
