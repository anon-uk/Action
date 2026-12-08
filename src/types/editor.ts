export type MediaKind = 'video' | 'audio' | 'image' | 'title' | 'generator' | 'gap' | 'compound';

export type RatingState = 'none' | 'favorite' | 'rejected';

export type TimelineTool = 'select' | 'trim' | 'position' | 'range' | 'blade' | 'zoom' | 'hand';

export type InspectorTab = 'video' | 'color' | 'audio' | 'title' | 'info';

export type BrowserMode = 'libraries' | 'titles';

export type BrowserViewStyle = 'filmstrip' | 'list';

export type BrowserFilter = 'all' | 'hide-rejected' | 'favorites' | 'rejected' | 'unused';

export type ViewerOverlayMode = 'none' | 'transform' | 'crop' | 'mask' | 'eyedropper';

export type KeymapPreset = 'fcp' | 'premiere' | 'resolve' | 'custom';

export type CommandId =
  // Transport
  | 'play-pause'
  | 'shuttle-reverse'
  | 'shuttle-stop'
  | 'shuttle-forward'
  | 'toggle-loop'
  | 'step-back'
  | 'step-forward'
  | 'step-back-10'
  | 'step-forward-10'
  | 'play-around'
  | 'go-start'
  | 'go-end'
  // Tools
  | 'tool-select'
  | 'tool-trim'
  | 'tool-position'
  | 'tool-range'
  | 'tool-blade'
  | 'tool-zoom'
  | 'tool-hand'
  // Editing
  | 'edit-connect'
  | 'edit-insert'
  | 'edit-append'
  | 'edit-overwrite'
  | 'blade-at-playhead'
  | 'blade-all'
  | 'trim-start'
  | 'trim-end'
  | 'delete-ripple'
  | 'delete-gap'
  | 'toggle-disable'
  | 'add-transition'
  | 'add-marker'
  | 'copy-clip'
  | 'paste-clip'
  | 'paste-attributes'
  | 'undo'
  | 'redo'
  | 'create-compound'
  | 'break-compound'
  | 'freeze-frame'
  | 'toggle-snapping'
  | 'toggle-skimming'
  | 'toggle-solo'
  // Navigation
  | 'prev-edit'
  | 'next-edit'
  | 'prev-marker'
  | 'next-marker'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  // Panels
  | 'toggle-inspector'
  | 'toggle-effects'
  | 'toggle-scopes'
  | 'toggle-animation'
  | 'overlay-transform'
  | 'overlay-crop'
  | 'open-export'
  | 'open-settings'
  | 'open-shortcuts'
  // Audition / Browser
  | 'mark-in'
  | 'mark-out'
  | 'rate-favorite'
  | 'rate-unrate'
  | 'rate-reject';

export interface ParamControlDef {
  key: string;
  label: string;
  type: 'slider' | 'color' | 'select' | 'toggle';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  defaultValue: number | string | boolean;
  options?: { value: string; label: string }[];
}

export type ClipRole = 'video' | 'dialogue' | 'music' | 'effects' | 'titles';

export type EditInsertMode = 'all' | 'video-only' | 'audio-only';

export interface LaneState {
  name?: string;
  muted?: boolean;
  solo?: boolean;
  locked?: boolean;
  hidden?: boolean;
}

export interface ClipMask {
  enabled: boolean;
  shape: 'rectangle' | 'ellipse';
  x: number; // -1..1 normalized offset from center
  y: number;
  width: number; // 0..1 normalized
  height: number; // 0..1 normalized
  rotation?: number; // degrees
  feather: number; // 0..100
  invert: boolean;
}

export interface ClipChromaKey {
  enabled: boolean;
  color: string; // hex e.g. '#00b140'
  tolerance: number; // 0..100
  softness: number; // 0..100
  spillSuppression: number; // 0..100
  edgeThin?: number; // -10..10
}

export interface ClipKenBurns {
  enabled: boolean;
  startRect: { x: number; y: number; scale: number };
  endRect: { x: number; y: number; scale: number };
  easing?: KeyframeEasing;
}

export interface SpeedRampPoint {
  time: number; // normalized 0..1 or seconds from clip start
  speed: number; // multiplier e.g. 0.25..4.0
}

export interface SpeedRampConfig {
  enabled: boolean;
  preset?: 'custom' | 'ramp-to-0' | 'ramp-from-0' | 'speed-bump' | 'slow-mo-dip';
  points: SpeedRampPoint[];
}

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
  anchorX?: number; // normalized or pixel anchor offset X
  anchorY?: number; // normalized or pixel anchor offset Y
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
  volumeKeyframes?: Keyframe[];
  autoDuck?: boolean;
  voiceIsolation?: number; // 0..100
  noiseGateDb?: number; // -60..0
  channelMode?: 'stereo' | 'mono' | 'dual-mono-l' | 'dual-mono-r';
}

export interface TitleSettings {
  presetId: string;
  text: string;
  subtitle?: string;
  fontFamily: string;
  fontSize: number;
  fontWeight?: number | string;
  tracking?: number;
  color: string;
  accentColor: string;
  align: 'left' | 'center' | 'right';
  showBackground: boolean;
  bgColor?: string;
  bgOpacity?: number;
  animation?: 'none' | 'fade' | 'slide-up' | 'typewriter' | 'pop' | 'blur-in';
  badgeText?: string;
  posX?: number;
  posY?: number;
  strokeColor?: string;
  strokeWidth?: number;
}

export interface GeneratorSettings {
  presetId: string;
  primaryColor: string;
  secondaryColor: string;
  tertiaryColor?: string;
  angle?: number;
  speed?: number;
  density?: number;
  scale?: number;
  label?: string;
}

export type EffectType =
  | 'gaussian-blur'
  | 'glow-halation'
  | 'directional-blur'
  | 'radial-blur'
  | 'tilt-shift'
  | 'black-and-white'
  | 'sepia'
  | 'film-grain'
  | 'film-damage'
  | 'duotone'
  | 'color-isolation'
  | 'chroma-key'
  | 'luma-key'
  | 'drop-shadow'
  | 'chromatic'
  | 'glitch-rgb'
  | 'vhs-crt'
  | 'halftone'
  | 'pixelate'
  | 'lens-distortion'
  | 'mirror-flip'
  | 'wave-warp'
  | 'sharpen'
  | 'vignette'
  | 'letterbox'
  | 'broadcast-safe';

export interface ClipEffect {
  id: string;
  type: EffectType;
  name: string;
  enabled: boolean;
  intensity: number; // 0..100
  params?: Record<string, number | string | boolean>;
}

export type TransitionType =
  | 'whisper'
  | 'cross-dissolve'
  | 'additive-dissolve'
  | 'luma-fade'
  | 'blur-dissolve'
  | 'dip-to-black'
  | 'dip-to-white'
  | 'flash-cut'
  | 'film-burn'
  | 'burn-through'
  | 'bloom-dissolve'
  | 'whip-pan'
  | 'whip-spin'
  | 'push'
  | 'slide-left'
  | 'zoom'
  | 'zoom-out'
  | 'wipe-right'
  | 'iris-circle'
  | 'clock-wipe'
  | 'glitch-cut'
  | 'morph'
  | 'cross-warp';

export interface TimelineTransition {
  id: string;
  type: TransitionType;
  name: string;
  /** Attached to the edit point AFTER this primary clip id */
  afterClipId: string;
  duration: number; // seconds (e.g. 0.5 or 1.0)
  easing?: KeyframeEasing;
  direction?: 'left' | 'right' | 'up' | 'down';
  params?: Record<string, number | string | boolean>;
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
  role?: ClipRole;
  colorLabel?: string;
  mask?: ClipMask;
  chromaKey?: ClipChromaKey;
  kenBurns?: ClipKenBurns;
  freezeFrame?: boolean;
  speedRamp?: SpeedRampConfig;
  preservePitch?: boolean;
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

export type ScopeMode = 'waveform' | 'parade' | 'vectorscope' | 'histogram';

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
  lanes?: Record<number, LaneState>;
}

export interface HistoryEntry {
  project: FcpProject;
  label: string;
  timestamp: number;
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
  format: 'mp4' | 'webm' | 'wav' | 'm4a' | 'still' | 'gif';
  quality: 'high' | 'medium';
  presetId?: string;
  codec?: 'avc' | 'vp9' | 'av1' | 'aac' | 'opus' | 'pcm';
  videoBitrateMbps?: number;
  bitrateMode?: 'variable' | 'constant';
  keyframeIntervalSec?: number;
  scalingMode?: 'fit' | 'fill' | 'stretch';
  includeAudio?: boolean;
  audioSampleRate?: 44100 | 48000 | 96000;
  audioBitrateKbps?: number;
  loudnessTarget?: LoudnessTarget;
  masterLimiter?: boolean;
  rangeMode?: 'full' | 'range' | 'playhead';
  rangeIn?: number;
  rangeOut?: number;
  burnInCaptions?: boolean;
  exportSrtSidecar?: boolean;
  burnInTimecode?: boolean;
  watermarkText?: string;
  watermarkOpacity?: number;
  stillFormat?: 'png' | 'jpeg' | 'webp';
}

export interface ExportProgressInfo {
  phase: 'preparing' | 'rendering' | 'audio' | 'muxing' | 'done' | 'error';
  progress: number; // 0..1
  currentFrame?: number;
  totalFrames?: number;
  etaSeconds?: number;
  message?: string;
}

export type ThemeSeed = 'fcp' | 'indigo' | 'coral' | 'sage' | 'amber' | 'obsidian';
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
  // Keyboard & Keymap
  keymapPreset: KeymapPreset;
  customKeybindings: Partial<Record<CommandId, string>>;
  // Project & Sequence
  timecodeDisplay: TimecodeDisplay;
  colorSpace: ColorWorkingSpace;
  // Playback & Viewer
  playbackQuality: PlaybackQuality;
  proxyScale: 'full' | 'half' | 'quarter';
  showDroppedFrames: boolean;
  shuttleCurve: 'standard' | 'fine';
  viewerBackground: ViewerBackground;
  viewerGridOverlay: ViewerGridOverlay;
  preRollSeconds: number;
  postRollSeconds: number;
  // Scopes & Color
  scopeBrightness: number; // 0.5..2.0
  scopeUnits: 'ire' | 'mv' | 'rgb';
  showSkinToneLine: boolean;
  gamutWarning: boolean;
  // Editing & Timeline
  defaultEditMode: EditInsertMode;
  defaultTransitionDuration: number; // seconds
  defaultStillDuration: number; // seconds
  defaultTitleDuration: number; // seconds
  snapThresholdPx: number;
  nudgeFrames: 1 | 5 | 10;
  showClipFilmstrips: boolean;
  showClipWaveforms: boolean;
  showTransitionHandles: boolean;
  waveformScale: 'linear' | 'logarithmic';
  timelineAutoScroll: 'page' | 'smooth' | 'off';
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
  monitoringMode: 'stereo' | 'mono';
  monitorDimEnabled: boolean;
  whisperModel: WhisperModelTier;
  whisperLanguage: string;
  // Export & Delivery
  defaultExportWidth: number;
  defaultExportHeight: number;
  defaultExportFormat: 'mp4' | 'webm';
  defaultExportQuality: 'high' | 'medium';
  defaultExportBitrate: 'broadcast' | 'master' | 'web';
}

export function createDefaultSettings(): EditorSettings {
  return {
    theme: 'fcp',
    uiDensity: 'comfortable',
    showToolbarLabels: true,
    keymapPreset: 'fcp',
    customKeybindings: {},
    timecodeDisplay: 'smpte',
    colorSpace: 'rec709',
    playbackQuality: 'quality',
    proxyScale: 'full',
    showDroppedFrames: false,
    shuttleCurve: 'standard',
    viewerBackground: 'black',
    viewerGridOverlay: 'none',
    preRollSeconds: 2,
    postRollSeconds: 2,
    scopeBrightness: 1,
    scopeUnits: 'ire',
    showSkinToneLine: true,
    gamutWarning: false,
    defaultEditMode: 'all',
    defaultTransitionDuration: 0.75,
    defaultStillDuration: 5.0,
    defaultTitleDuration: 4.0,
    snapThresholdPx: 10,
    nudgeFrames: 1,
    showClipFilmstrips: true,
    showClipWaveforms: true,
    showTransitionHandles: true,
    waveformScale: 'linear',
    timelineAutoScroll: 'page',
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
    monitoringMode: 'stereo',
    monitorDimEnabled: false,
    whisperModel: 'base',
    whisperLanguage: 'auto',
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
  editInsertMode?: EditInsertMode;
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
  exportProgressInfo?: ExportProgressInfo | null;

  // History
  past: FcpProject[];
  future: FcpProject[];
  historyLabels?: { past: string[]; future: string[] };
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
