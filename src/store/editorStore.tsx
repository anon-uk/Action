import React, { createContext, useContext, useEffect, useReducer, useMemo } from 'react';
import type {
  BrowserFilter,
  BrowserMode,
  BrowserViewStyle,
  CaptionCue,
  CaptionStyle,
  ClipAudioSettings,
  ClipChromaKey,
  ClipColorGrade,
  ClipCrop,
  ClipKenBurns,
  ClipMask,
  ClipRole,
  ClipTransform,
  EditInsertMode,
  EditorSettings,
  EditorState,
  EffectType,
  ExportProgressInfo,
  FcpProject,
  GeneratorSettings,
  InspectorTab,
  KeyframeEasing,
  LaneState,
  MediaAsset,
  RatingState,
  ScopeMode,
  SpeedRampConfig,
  TimelineClip,
  TimelineMarker,
  TimelineTool,
  TimelineTransition,
  TitleSettings,
  TransitionType,
  ViewerOverlayMode,
} from '../types/editor';
import {
  createDefaultAudioSettings,
  createDefaultCaptionStyle,
  createDefaultColorGrade,
  createDefaultCrop,
  createDefaultSettings,
  createDefaultTransform,
} from '../types/editor';
import { createDemoAssets, isDemoAsset } from '../utils/demoMedia';
import {
  EFFECTS_CATALOG,
  GENERATOR_PRESETS,
  TITLE_PRESETS,
  TRANSITIONS_CATALOG,
} from '../utils/catalog';
import { clamp, snapToFrame, uid } from '../utils/timecode';
import { loadMediaBlob } from '../engine/mediaStore';
import { audioEngine } from '../engine/audioEngine';

export interface ProjectSnapshot {
  id: string;
  name: string;
  timestamp: number;
  project: FcpProject;
}

const SNAPSHOT_KEY_PREFIX = 'action_snapshots_';

export function getProjectSnapshots(projectId: string): ProjectSnapshot[] {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_KEY_PREFIX}${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectSnapshot[]) : [];
  } catch {
    return [];
  }
}

function saveProjectSnapshots(projectId: string, snapshots: ProjectSnapshot[]): void {
  try {
    localStorage.setItem(`${SNAPSHOT_KEY_PREFIX}${projectId}`, JSON.stringify(snapshots));
  } catch {
    // ignore storage quota errors
  }
}

function isLaneLocked(project: FcpProject, lane: number): boolean {
  return Boolean(project.lanes?.[lane]?.locked);
}

function normalizeEditInsertMode(mode: EditInsertMode | 'video' | 'audio'): EditInsertMode {
  if (mode === 'video') return 'video-only';
  if (mode === 'audio') return 'audio-only';
  return mode;
}

/**
 * Recomputes Magnetic Primary Storyline positions (lane === 0) so clips are
 * tightly packed from t=0, and repositions all connected clips (lane !== 0)
 * relative to their anchor primary clip!
 */
export function recomputeMagneticTimeline(project: FcpProject): FcpProject {
  const primary = project.clips
    .filter((c) => c.lane === 0)
    .sort((a, b) => a.startTime - b.startTime);

  let cursor = 0;
  const primaryById = new Map<string, TimelineClip>();
  const updatedPrimary = primary.map((clip) => {
    const updated: TimelineClip = {
      ...clip,
      startTime: snapToFrame(cursor, project.fps),
    };
    cursor += updated.duration;
    primaryById.set(updated.id, updated);
    return updated;
  });

  const connected = project.clips
    .filter((c) => c.lane !== 0)
    .map((clip) => {
      if (clip.anchorClipId && primaryById.has(clip.anchorClipId)) {
        const anchor = primaryById.get(clip.anchorClipId)!;
        const offset = clip.anchorOffset ?? 0;
        return {
          ...clip,
          startTime: Math.max(0, snapToFrame(anchor.startTime + offset, project.fps)),
        };
      }
      // If no valid anchor, try to attach to primary clip underneath
      const under = updatedPrimary.find(
        (p) => clip.startTime >= p.startTime && clip.startTime < p.startTime + p.duration
      );
      if (under) {
        return {
          ...clip,
          anchorClipId: under.id,
          anchorOffset: snapToFrame(clip.startTime - under.startTime, project.fps),
        };
      }
      return clip;
    });

  // Prune transitions whose afterClipId no longer exists or is the last primary clip
  const validPrimaryIds = new Set(updatedPrimary.slice(0, -1).map((c) => c.id));
  const validTransitions = project.transitions.filter((t) => validPrimaryIds.has(t.afterClipId));

  return {
    ...project,
    clips: [...updatedPrimary, ...connected],
    transitions: validTransitions,
  };
}

function createInitialState(): EditorState {
  const eventId = 'event_coastal_doc';
  const assets = createDemoAssets(eventId);
  const projectId = 'proj_main_cut';

  const makeClipFromAsset = (
    id: string,
    asset: MediaAsset,
    lane: number,
    startTime: number,
    duration: number,
    sourceIn = 0,
    anchorClipId?: string,
    anchorOffset?: number
  ): TimelineClip => ({
    id,
    assetId: asset.id,
    name: asset.name,
    kind: asset.kind,
    lane,
    startTime,
    sourceIn,
    duration,
    sourceDuration: asset.duration,
    anchorClipId,
    anchorOffset,
    speed: 1,
    reversed: false,
    transform: createDefaultTransform(),
    crop: createDefaultCrop(),
    color: createDefaultColorGrade(),
    audio: createDefaultAudioSettings(),
    effects: [],
  });

  const c1 = makeClipFromAsset('clip_1', assets[0], 0, 0, 5.5, 0);
  const c2 = makeClipFromAsset('clip_2', assets[1], 0, 5.5, 5.0, 0.5);
  const c3 = makeClipFromAsset('clip_3', assets[2], 0, 10.5, 5.0, 0);
  const c4 = makeClipFromAsset('clip_4', assets[3], 0, 15.5, 5.5, 0);

  // Connected B-Roll cutaway above primary storyline
  const broll = makeClipFromAsset('clip_broll_1', assets[4], 1, 7.0, 3.0, 0.5, 'clip_2', 1.5);
  broll.transform.scaleX = 100;
  broll.transform.scaleY = 100;

  // Connected Title above primary storyline
  const titlePreset = TITLE_PRESETS[0];
  const titleClip: TimelineClip = {
    id: 'clip_title_1',
    assetId: 'title_basic',
    name: titlePreset.name,
    kind: 'title',
    lane: 1,
    startTime: 0.6,
    sourceIn: 0,
    duration: 4.0,
    sourceDuration: 15,
    anchorClipId: 'clip_1',
    anchorOffset: 0.6,
    speed: 1,
    reversed: false,
    transform: createDefaultTransform(),
    crop: createDefaultCrop(),
    color: createDefaultColorGrade(),
    audio: createDefaultAudioSettings(),
    effects: [],
    title: { ...titlePreset.defaults },
  };

  // Connected Lower Third
  const lowerThirdPreset = TITLE_PRESETS[1];
  const lowerThirdClip: TimelineClip = {
    id: 'clip_title_2',
    assetId: 'title_lower_third',
    name: lowerThirdPreset.name,
    kind: 'title',
    lane: 1,
    startTime: 11.2,
    sourceIn: 0,
    duration: 3.6,
    sourceDuration: 15,
    anchorClipId: 'clip_3',
    anchorOffset: 0.7,
    speed: 1,
    reversed: false,
    transform: createDefaultTransform(),
    crop: createDefaultCrop(),
    color: createDefaultColorGrade(),
    audio: createDefaultAudioSettings(),
    effects: [],
    title: { ...lowerThirdPreset.defaults },
  };

  // Connected Score Audio below primary storyline
  const musicClip = makeClipFromAsset('clip_music_1', assets[5], -1, 0, 21.0, 0, 'clip_1', 0);
  musicClip.audio.volumeDb = -6;
  musicClip.audio.fadeIn = 1.2;
  musicClip.audio.fadeOut = 2.0;

  const initialProject: FcpProject = recomputeMagneticTimeline({
    id: projectId,
    eventId,
    name: 'Pacific Coast — Master Cut',
    width: 1920,
    height: 1080,
    fps: 30,
    clips: [c1, c2, c3, c4, titleClip, broll, lowerThirdClip, musicClip],
    transitions: [
      {
        id: 'tr_1',
        type: 'cross-dissolve',
        name: 'Cross Dissolve',
        afterClipId: 'clip_1',
        duration: 0.75,
      },
      {
        id: 'tr_2',
        type: 'dip-to-black',
        name: 'Fade to Color (Black)',
        afterClipId: 'clip_3',
        duration: 0.85,
      },
    ],
    markers: [
      { id: 'mk_1', time: 5.5, label: 'Aerial reveal', color: 'blue' },
      { id: 'mk_2', time: 15.5, label: 'Music swell', color: 'green' },
    ],
  });

  return {
    library: {
      id: 'lib_action_studio',
      name: 'Action Studio.fcpbundle',
      events: [
        {
          id: eventId,
          name: 'Coastal Documentary',
          keywords: ['Coastline', 'Golden Hour', 'Aerial', 'B-Roll', 'Music'],
        },
        {
          id: 'event_dailies',
          name: 'Camera Dailies',
          keywords: ['Imported'],
        },
      ],
    },
    assets,
    projects: [initialProject],
    activeEventId: eventId,
    activeProjectId: projectId,
    activeSmartCollection: null,
    activeKeywordFilter: null,

    selectedAssetId: assets[0].id,
    selectedClipIds: ['clip_1'],
    selectedTransitionId: null,

    playhead: 1.5,
    isPlaying: false,
    playbackRate: 1,
    loopPlayback: false,

    skimmingEnabled: true,
    audioSkimmingEnabled: false,
    skimmerSource: 'none',
    skimmerTime: 0,
    skimmerAssetId: null,

    activeTool: 'select',
    editInsertMode: 'all',
    snappingEnabled: true,
    soloEnabled: false,
    timelineZoom: 52,
    clipHeight: 62,

    timelineRange: null,
    clipboardClip: null,
    settings: createDefaultSettings(),

    showLibrariesSidebar: true,
    showBrowser: true,
    showInspector: true,
    showEffectsDrawer: false,
    effectsDrawerTab: 'effects',
    showTimelineIndex: false,
    showVideoScopes: false,
    scopeMode: 'waveform',
    browserMode: 'libraries',
    browserViewStyle: 'filmstrip',
    browserFilter: 'hide-rejected',
    browserSearch: '',
    inspectorTab: 'video',
    viewerOverlay: 'none',
    viewerZoom: 'fit',
    showSafeZones: false,
    splitCompareEnabled: false,
    splitCompareX: 0.5,
    expandedAnimationClipIds: [],
    selectedCaptionId: null,

    showShareModal: false,
    showShortcutsModal: false,
    showSettingsModal: false,
    exportProgress: null,
    exportProgressInfo: null,

    past: [],
    future: [],
    historyLabels: { past: [], future: [] },
  };
}

export type EditorAction =
  | { type: 'PUSH_HISTORY'; label?: string }
  | { type: 'HYDRATE_PERSISTED_ASSETS'; assets: MediaAsset[] }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<EditorSettings> }
  | { type: 'SET_SETTINGS_MODAL'; open: boolean; tab?: string }
  | { type: 'UPDATE_PROJECT_PROPERTIES'; patch: Partial<Pick<FcpProject, 'name' | 'width' | 'height' | 'fps'>> }
  | { type: 'APPLY_WORKSPACE_PRESET'; preset: 'editing' | 'color' | 'focus' }
  | { type: 'TOGGLE_SPLIT_COMPARE' }
  | { type: 'SET_SPLIT_COMPARE_X'; x: number }
  | { type: 'TOGGLE_CLIP_ANIMATION'; clipId: string }
  | {
      type: 'UPDATE_KEYFRAME';
      clipId: string;
      prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity';
      index: number;
      patch: { time?: number; value?: number; easing?: KeyframeEasing };
    }
  | {
      type: 'DELETE_KEYFRAME';
      clipId: string;
      prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity';
      index: number;
    }
  | { type: 'ADD_CAPTION'; cue?: Partial<CaptionCue> }
  | { type: 'UPDATE_CAPTION'; captionId: string; patch: Partial<CaptionCue> }
  | { type: 'DELETE_CAPTION'; captionId: string }
  | { type: 'IMPORT_CAPTIONS'; cues: CaptionCue[]; replace?: boolean }
  | { type: 'SELECT_CAPTION'; captionId: string | null }
  | { type: 'UPDATE_CAPTION_STYLE'; patch: Partial<CaptionStyle> }
  | { type: 'CREATE_COMPOUND_CLIP'; clipIds?: string[]; name?: string }
  | { type: 'BREAK_APART_COMPOUND_CLIP'; clipId: string }
  | { type: 'ROLL_EDIT'; leftClipId: string; rightClipId: string; deltaSec: number }
  | { type: 'SLIP_EDIT'; clipId: string; deltaSec: number }
  | { type: 'UPDATE_MARKER'; markerId: string; patch: Partial<TimelineMarker> }
  | { type: 'JUMP_MARKER'; direction: 'next' | 'prev' }
  | { type: 'RESET_DEMO_PROJECT' }
  | { type: 'SET_PLAYHEAD'; time: number }
  | { type: 'SET_PLAYING'; isPlaying: boolean; rate?: number }
  | { type: 'SHUTTLE'; direction: 'j' | 'k' | 'l' }
  | { type: 'TOGGLE_LOOP' }
  | { type: 'SET_TOOL'; tool: TimelineTool }
  | { type: 'TOGGLE_SNAPPING' }
  | { type: 'TOGGLE_SKIMMING' }
  | { type: 'TOGGLE_AUDIO_SKIMMING' }
  | { type: 'TOGGLE_SOLO' }
  | { type: 'SET_SKIMMER'; source: 'none' | 'timeline' | 'browser'; time: number; assetId?: string | null }
  | { type: 'SET_ZOOM'; zoom: number }
  | { type: 'SET_CLIP_HEIGHT'; height: number }
  | { type: 'SELECT_ASSET'; assetId: string | null }
  | { type: 'SELECT_CLIPS'; clipIds: string[] }
  | { type: 'SELECT_TRANSITION'; transitionId: string | null }
  | { type: 'SET_ACTIVE_EVENT'; eventId: string }
  | { type: 'SET_SMART_COLLECTION'; collection: string | null }
  | { type: 'SET_KEYWORD_FILTER'; keyword: string | null }
  | { type: 'SET_ACTIVE_PROJECT'; projectId: string }
  | { type: 'CREATE_PROJECT'; name: string; width?: number; height?: number; fps?: number }
  | { type: 'LOAD_PROJECT_SNAPSHOT'; project: FcpProject }
  | { type: 'CREATE_EVENT'; name: string }
  | { type: 'ADD_ASSETS'; assets: MediaAsset[] }
  | { type: 'RATE_ASSET'; assetId: string; rating: RatingState }
  | { type: 'SET_ASSET_RANGE'; assetId: string; rangeIn?: number; rangeOut?: number }
  | { type: 'SET_TIMELINE_RANGE'; range: { start: number; end: number } | null }
  | { type: 'DELETE_TIMELINE_RANGE' }
  | { type: 'EDIT_APPEND'; assetId: string }
  | { type: 'EDIT_INSERT'; assetId: string; atTime?: number }
  | { type: 'EDIT_CONNECT'; assetId: string; atTime?: number }
  | { type: 'EDIT_OVERWRITE'; assetId: string; atTime?: number }
  | { type: 'ADD_TITLE_CLIP'; presetId: string; atTime?: number }
  | { type: 'ADD_GENERATOR_CLIP'; presetId: string; atTime?: number; lane?: number; duration?: number }
  | { type: 'INSERT_GAP_CLIP'; duration?: number; atTime?: number }
  | { type: 'BLADE_AT'; time: number; clipId?: string }
  | { type: 'BLADE_ALL'; time: number }
  | { type: 'TRIM_TO_PLAYHEAD'; edge: 'start' | 'end' }
  | { type: 'SET_CLIP_SPEED'; clipId: string; speed?: number; reversed?: boolean }
  | { type: 'DETACH_AUDIO'; clipId: string }
  | { type: 'COPY_CLIP' }
  | { type: 'PASTE_CLIP' }
  | { type: 'PASTE_ATTRIBUTES' }
  | { type: 'DELETE_SELECTED'; replaceWithGap?: boolean }
  | { type: 'TOGGLE_DISABLE_SELECTED' }
  | { type: 'TRIM_CLIP'; clipId: string; edge: 'left' | 'right'; deltaSeconds: number }
  | { type: 'REORDER_PRIMARY_CLIP'; clipId: string; targetIndex: number }
  | { type: 'MOVE_CONNECTED_CLIP'; clipId: string; newStartTime: number; newLane?: number }
  | { type: 'UPDATE_CLIP_TRANSFORM'; clipId: string; patch: Partial<ClipTransform> }
  | { type: 'UPDATE_CLIP_CROP'; clipId: string; patch: Partial<ClipCrop> }
  | { type: 'UPDATE_CLIP_COLOR'; clipId: string; patch: Partial<ClipColorGrade> }
  | { type: 'UPDATE_CLIP_AUDIO'; clipId: string; patch: Partial<ClipAudioSettings> }
  | { type: 'UPDATE_CLIP_TITLE'; clipId: string; patch: Partial<TitleSettings> }
  | { type: 'UPDATE_CLIP_GENERATOR'; clipId: string; patch: Partial<GeneratorSettings> }
  | { type: 'TOGGLE_KEYFRAME'; clipId: string; param: 'x' | 'y' | 'scale' | 'rotation' | 'opacity'; localTime: number; value: number }
  | { type: 'ADD_EFFECT'; clipId: string; effectType: EffectType }
  | {
      type: 'UPDATE_EFFECT';
      clipId: string;
      effectId: string;
      patch: {
        enabled?: boolean;
        intensity?: number;
        amount?: number;
        params?: Record<string, number | string | boolean>;
      };
    }
  | {
      type: 'REORDER_EFFECT';
      clipId: string;
      effectId: string;
      direction?: 'up' | 'down';
      targetIndex?: number;
    }
  | { type: 'REMOVE_EFFECT'; clipId: string; effectId: string }
  | { type: 'ADD_TRANSITION'; transitionType: TransitionType; afterClipId?: string; duration?: number }
  | {
      type: 'UPDATE_TRANSITION';
      transitionId: string;
      duration?: number;
      patch?: Partial<
        Pick<TimelineTransition, 'duration' | 'type' | 'name' | 'easing' | 'direction' | 'params'>
      >;
    }
  | { type: 'APPLY_TRANSITION_ALL'; transitionType: TransitionType; duration?: number }
  | { type: 'REMOVE_TRANSITION'; transitionId: string }
  | { type: 'ADD_MARKER'; time?: number; label?: string; color?: TimelineMarker['color'] }
  | { type: 'REMOVE_MARKER'; markerId: string }
  | { type: 'TOGGLE_PANEL'; panel: 'libraries' | 'browser' | 'inspector' | 'effects' | 'timelineIndex' | 'scopes' }
  | { type: 'SET_SCOPE_MODE'; mode: ScopeMode }
  | { type: 'SET_EFFECTS_DRAWER_TAB'; tab: 'effects' | 'transitions'; open?: boolean }
  | { type: 'SET_BROWSER_MODE'; mode: BrowserMode }
  | { type: 'SET_BROWSER_VIEW'; view: BrowserViewStyle }
  | { type: 'SET_BROWSER_FILTER'; filter: BrowserFilter }
  | { type: 'SET_BROWSER_SEARCH'; query: string }
  | { type: 'SET_INSPECTOR_TAB'; tab: InspectorTab }
  | { type: 'SET_VIEWER_OVERLAY'; mode: ViewerOverlayMode }
  | { type: 'SET_VIEWER_ZOOM'; zoom: 'fit' | '50' | '100' | '200' }
  | { type: 'TOGGLE_SAFE_ZONES' }
  | { type: 'SET_SHARE_MODAL'; open: boolean }
  | { type: 'SET_SHORTCUTS_MODAL'; open: boolean }
  | { type: 'SET_EXPORT_PROGRESS'; progress: number | null }
  | { type: 'SET_EXPORT_PROGRESS_INFO'; info: ExportProgressInfo | null }
  | {
      type: 'UPDATE_LANE_STATE';
      lane: number;
      patch: Partial<LaneState> & { syncLocked?: boolean; label?: string; role?: ClipRole };
    }
  | { type: 'SET_CLIP_ROLE'; clipId: string; role: ClipRole; colorLabel?: string }
  | { type: 'UPDATE_CLIP_MASK'; clipId: string; patch: Partial<ClipMask> | null }
  | { type: 'UPDATE_CLIP_CHROMA_KEY'; clipId: string; patch: Partial<ClipChromaKey> | null }
  | { type: 'UPDATE_CLIP_KEN_BURNS'; clipId: string; patch: Partial<ClipKenBurns> | null }
  | { type: 'UPDATE_CLIP_SPEED_RAMP'; clipId: string; patch: Partial<SpeedRampConfig> | null }
  | {
      type: 'ADD_AUDIO_KEYFRAME';
      clipId: string;
      localTime: number;
      value: number;
      easing?: KeyframeEasing;
    }
  | {
      type: 'UPDATE_AUDIO_KEYFRAME';
      clipId: string;
      index: number;
      patch: { time?: number; value?: number; easing?: KeyframeEasing };
    }
  | { type: 'DELETE_AUDIO_KEYFRAME'; clipId: string; index: number }
  | { type: 'INSERT_FREEZE_FRAME'; clipId?: string; duration?: number }
  | { type: 'INSERT_HOLD_SEGMENT'; clipId?: string; duration?: number }
  | { type: 'PLAY_AROUND_EDIT'; aroundTime?: number }
  | { type: 'SET_EDIT_INSERT_MODE'; mode: EditInsertMode | 'video' | 'audio' }
  | { type: 'JUMP_HISTORY'; stack: 'past' | 'future'; index: number }
  | {
      type: 'UPDATE_ASSET_META';
      assetId: string;
      patch: Partial<Pick<MediaAsset, 'name' | 'notes' | 'keywords' | 'rating'>> & {
        reel?: string;
        scene?: string;
        take?: string;
      };
    }
  | { type: 'NUDGE_CLIPS'; frames?: number; direction?: 'left' | 'right'; clipIds?: string[] }
  | { type: 'SAVE_SNAPSHOT'; name: string }
  | { type: 'RESTORE_SNAPSHOT'; snapshotId: string }
  | { type: 'DELETE_SNAPSHOT'; snapshotId: string }
  | { type: 'UNDO' }
  | { type: 'REDO' };

function getActiveProject(state: EditorState): FcpProject {
  return state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
}

function getUndoDepth(state: EditorState): number {
  return Math.max(1, state.settings.undoDepth || 50);
}

function pushHistoryEntry(
  state: EditorState,
  prevProject: FcpProject,
  label: string
): Pick<EditorState, 'past' | 'future' | 'historyLabels'> {
  const depth = getUndoDepth(state);
  const past = [...state.past, prevProject].slice(-depth);
  const existingLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
  const pastLabels = [...existingLabels, label].slice(-depth);
  return {
    past,
    future: [],
    historyLabels: {
      past: pastLabels,
      future: [],
    },
  };
}

function updateProjectWithHistory(
  state: EditorState,
  updater: (project: FcpProject) => FcpProject,
  recordHistory = true,
  label = 'Edit Timeline'
): EditorState {
  const current = getActiveProject(state);
  const nextProj = recomputeMagneticTimeline(updater(current));
  const projects = state.projects.map((p) => (p.id === nextProj.id ? nextProj : p));
  if (!recordHistory) {
    return { ...state, projects };
  }
  return {
    ...state,
    projects,
    ...pushHistoryEntry(state, current, label),
  };
}

function buildClipFromAsset(
  asset: MediaAsset,
  lane: number,
  startTime: number,
  anchorClipId?: string,
  anchorOffset?: number,
  settings?: EditorSettings,
  editInsertMode?: EditInsertMode
): TimelineClip {
  const sourceIn = asset.rangeIn ?? 0;
  const isStill = asset.kind === 'image';
  const defaultStillDur = settings?.defaultStillDuration ?? 5.0;
  const rangeEnd =
    asset.rangeOut !== undefined
      ? asset.rangeOut
      : isStill && asset.rangeIn === undefined
        ? defaultStillDur
        : asset.duration;
  const duration = Math.max(0.2, rangeEnd - sourceIn);

  const audio = createDefaultAudioSettings();
  const defaultFade = settings?.defaultAudioFade ?? 0;
  if (defaultFade > 0 && (asset.hasAudio || asset.kind === 'audio')) {
    const safeFade = Math.min(defaultFade, duration * 0.4);
    audio.fadeIn = safeFade;
    audio.fadeOut = safeFade;
  }

  let kind = asset.kind;
  let role: ClipRole =
    asset.kind === 'audio'
      ? 'music'
      : asset.kind === 'title'
        ? 'titles'
        : 'video';

  if (editInsertMode === 'video-only') {
    audio.muted = true;
  } else if (editInsertMode === 'audio-only' && asset.hasAudio) {
    kind = 'audio';
    role = 'dialogue';
  }

  return {
    id: uid('clip'),
    assetId: asset.id,
    name: asset.name,
    kind,
    role,
    lane,
    startTime,
    sourceIn,
    duration,
    sourceDuration: isStill ? Math.max(asset.duration, duration) : asset.duration,
    anchorClipId,
    anchorOffset,
    speed: 1,
    reversed: false,
    transform: createDefaultTransform(),
    crop: createDefaultCrop(),
    color: createDefaultColorGrade(),
    audio,
    effects: [],
  };
}

function findPrimaryUnderTime(project: FcpProject, time: number): TimelineClip | undefined {
  const primaries = project.clips
    .filter((c) => c.lane === 0)
    .sort((a, b) => a.startTime - b.startTime);
  return (
    primaries.find((c) => time >= c.startTime && time < c.startTime + c.duration) ||
    primaries[primaries.length - 1]
  );
}

function findFreeLane(
  project: FcpProject,
  start: number,
  duration: number,
  direction: 1 | -1
): number {
  const end = start + duration;
  for (let step = 1; step <= 6; step++) {
    const lane = step * direction;
    const collides = project.clips.some(
      (c) => c.lane === lane && c.startTime < end - 0.01 && c.startTime + c.duration > start + 0.01
    );
    if (!collides) return lane;
  }
  return direction;
}

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'SET_PLAYHEAD':
      return { ...state, playhead: Math.max(0, action.time) };

    case 'SET_PLAYING':
      return {
        ...state,
        isPlaying: action.isPlaying,
        playbackRate: action.rate !== undefined ? action.rate : action.isPlaying ? Math.max(1, state.playbackRate) : 1,
      };

    case 'SHUTTLE': {
      if (action.direction === 'k') {
        return { ...state, isPlaying: false, playbackRate: 1 };
      }
      if (action.direction === 'l') {
        const nextRate = !state.isPlaying || state.playbackRate < 0 ? 1 : Math.min(4, state.playbackRate * 2);
        return { ...state, isPlaying: true, playbackRate: nextRate };
      }
      // 'j' reverse shuttle
      const nextRate = !state.isPlaying || state.playbackRate > 0 ? -1 : Math.max(-4, state.playbackRate * 2);
      return { ...state, isPlaying: true, playbackRate: nextRate };
    }

    case 'TOGGLE_LOOP':
      return { ...state, loopPlayback: !state.loopPlayback };

    case 'SET_TOOL':
      return { ...state, activeTool: action.tool };

    case 'TOGGLE_SNAPPING':
      return { ...state, snappingEnabled: !state.snappingEnabled };

    case 'TOGGLE_SKIMMING':
      return { ...state, skimmingEnabled: !state.skimmingEnabled };

    case 'TOGGLE_AUDIO_SKIMMING':
      return { ...state, audioSkimmingEnabled: !state.audioSkimmingEnabled };

    case 'TOGGLE_SOLO':
      return { ...state, soloEnabled: !state.soloEnabled };

    case 'SET_SKIMMER':
      return {
        ...state,
        skimmerSource: action.source,
        skimmerTime: action.time,
        skimmerAssetId: action.assetId ?? null,
      };

    case 'SET_ZOOM':
      return { ...state, timelineZoom: clamp(action.zoom, 12, 260) };

    case 'SET_CLIP_HEIGHT':
      return { ...state, clipHeight: clamp(action.height, 44, 92) };

    case 'SELECT_ASSET':
      return { ...state, selectedAssetId: action.assetId };

    case 'SELECT_CLIPS': {
      const proj = getActiveProject(state);
      const first = proj.clips.find((c) => c.id === action.clipIds[0]);
      let nextTab = state.inspectorTab;
      if (first?.kind === 'title') nextTab = 'title';
      else if (first?.kind === 'audio') nextTab = 'audio';
      else if (first && state.inspectorTab === 'title') nextTab = 'video';
      return {
        ...state,
        selectedClipIds: action.clipIds,
        selectedTransitionId: null,
        inspectorTab: nextTab,
      };
    }

    case 'SELECT_TRANSITION':
      return {
        ...state,
        selectedTransitionId: action.transitionId,
        selectedClipIds: action.transitionId ? [] : state.selectedClipIds,
      };

    case 'SET_ACTIVE_EVENT':
      return {
        ...state,
        activeEventId: action.eventId,
        activeSmartCollection: null,
        activeKeywordFilter: null,
      };

    case 'SET_SMART_COLLECTION':
      return {
        ...state,
        activeSmartCollection: action.collection,
        activeKeywordFilter: null,
      };

    case 'SET_KEYWORD_FILTER':
      return {
        ...state,
        activeKeywordFilter: action.keyword,
        activeSmartCollection: null,
      };

    case 'SET_ACTIVE_PROJECT':
      return {
        ...state,
        activeProjectId: action.projectId,
        playhead: 0,
        isPlaying: false,
        selectedClipIds: [],
        selectedTransitionId: null,
      };

    case 'CREATE_PROJECT': {
      // Remove built-in sample/demo media so starting a new project never includes sample clips,
      // while preserving any real media or projects the user has already imported/created.
      const userAssets = state.assets.filter((a) => !isDemoAsset(a));
      const userAssetEventIds = new Set(userAssets.map((a) => a.eventId));
      const demoEventIds = new Set(['event_coastal_doc', 'event_broll']);

      const remainingEvents = state.library.events.filter(
        (ev) => !demoEventIds.has(ev.id) || userAssetEventIds.has(ev.id)
      );

      let targetEventId =
        remainingEvents.some((ev) => ev.id === state.activeEventId)
          ? state.activeEventId
          : remainingEvents[0]?.id;

      let nextEvents = remainingEvents;
      if (!targetEventId) {
        const cleanEvent = {
          id: uid('event'),
          name: 'Project Media',
          keywords: [] as string[],
        };
        nextEvents = [cleanEvent];
        targetEventId = cleanEvent.id;
      }

      const remainingProjects = state.projects.filter((p) => p.id !== 'proj_main_cut');

      const newProj: FcpProject = {
        id: uid('proj'),
        eventId: targetEventId,
        name: action.name.trim() || 'Untitled Project',
        width: action.width || state.settings.defaultExportWidth || 1920,
        height: action.height || state.settings.defaultExportHeight || 1080,
        fps: action.fps || state.settings.defaultFps || 30,
        clips: [],
        transitions: [],
        markers: [],
      };
      return {
        ...state,
        library: {
          ...state.library,
          events: nextEvents,
        },
        assets: userAssets,
        activeEventId: targetEventId,
        activeSmartCollection: null,
        activeKeywordFilter: null,
        selectedAssetId: null,
        projects: [...remainingProjects, newProj],
        activeProjectId: newProj.id,
        playhead: 0,
        isPlaying: false,
        selectedClipIds: [],
        selectedTransitionId: null,
        past: [],
        future: [],
        historyLabels: { past: [], future: [] },
      };
    }

    case 'LOAD_PROJECT_SNAPSHOT': {
      const normalized = recomputeMagneticTimeline({
        ...action.project,
        clips: action.project.clips.map((c) => ({
          ...c,
          speed: c.speed ?? 1,
          reversed: c.reversed ?? false,
        })),
      });
      const exists = state.projects.some((p) => p.id === normalized.id);
      return {
        ...state,
        projects: exists
          ? state.projects.map((p) => (p.id === normalized.id ? normalized : p))
          : [...state.projects, normalized],
        activeProjectId: normalized.id,
        playhead: 0,
        isPlaying: false,
        selectedClipIds: [],
        selectedTransitionId: null,
      };
    }

    case 'CREATE_EVENT': {
      const newEv = {
        id: uid('event'),
        name: action.name.trim() || 'New Event',
        keywords: [],
      };
      return {
        ...state,
        library: {
          ...state.library,
          events: [...state.library.events, newEv],
        },
        activeEventId: newEv.id,
      };
    }

    case 'ADD_ASSETS':
      return {
        ...state,
        assets: [...action.assets, ...state.assets],
        selectedAssetId: action.assets[0]?.id ?? state.selectedAssetId,
      };

    case 'RATE_ASSET':
      return {
        ...state,
        assets: state.assets.map((a) =>
          a.id === action.assetId ? { ...a, rating: action.rating } : a
        ),
      };

    case 'SET_ASSET_RANGE':
      return {
        ...state,
        assets: state.assets.map((a) =>
          a.id === action.assetId
            ? {
                ...a,
                rangeIn: action.rangeIn !== undefined ? clamp(action.rangeIn, 0, a.duration) : a.rangeIn,
                rangeOut: action.rangeOut !== undefined ? clamp(action.rangeOut, 0, a.duration) : a.rangeOut,
              }
            : a
        ),
      };

    case 'SET_TIMELINE_RANGE':
      return { ...state, timelineRange: action.range };

    case 'EDIT_APPEND': {
      const asset = state.assets.find((a) => a.id === action.assetId);
      if (!asset) return state;
      const proj = getActiveProject(state);
      if (isLaneLocked(proj, 0)) return state;
      const primaryEnd = proj.clips
        .filter((c) => c.lane === 0)
        .reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);

      const editMode = state.editInsertMode ?? state.settings.defaultEditMode;
      const newClip = buildClipFromAsset(asset, 0, primaryEnd, undefined, undefined, state.settings, editMode);
      const next = updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: [...p.clips, newClip],
        }),
        true,
        `Append ${asset.name}`
      );
      return {
        ...next,
        selectedClipIds: [newClip.id],
        playhead: primaryEnd + newClip.duration,
      };
    }

    case 'EDIT_INSERT': {
      const asset = state.assets.find((a) => a.id === action.assetId);
      if (!asset) return state;
      const proj = getActiveProject(state);
      if (isLaneLocked(proj, 0)) return state;
      const insertAt = action.atTime ?? state.playhead;
      const editMode = state.editInsertMode ?? state.settings.defaultEditMode;
      let insertedId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          const others = p.clips.filter((c) => c.lane !== 0);

          const newClip = buildClipFromAsset(asset, 0, insertAt, undefined, undefined, state.settings, editMode);
          insertedId = newClip.id;

          const rebuilt: TimelineClip[] = [];
          let inserted = false;

          for (const clip of primaries) {
            const clipEnd = clip.startTime + clip.duration;
            if (!inserted && insertAt <= clip.startTime + 0.02) {
              rebuilt.push(newClip, clip);
              inserted = true;
            } else if (!inserted && insertAt > clip.startTime + 0.02 && insertAt < clipEnd - 0.02) {
              // Split primary clip at playhead, then insert in between!
              const leftDur = snapToFrame(insertAt - clip.startTime, p.fps);
              const rightDur = snapToFrame(clip.duration - leftDur, p.fps);
              const leftPart: TimelineClip = { ...clip, duration: leftDur };
              const rightPart: TimelineClip = {
                ...clip,
                id: uid('clip'),
                startTime: insertAt + newClip.duration,
                sourceIn: clip.sourceIn + leftDur,
                duration: rightDur,
              };
              rebuilt.push(leftPart, newClip, rightPart);
              inserted = true;
            } else {
              rebuilt.push(clip);
            }
          }
          if (!inserted) rebuilt.push(newClip);

          // Assign sequential startTimes so recomputeMagneticTimeline keeps exact order
          let t = 0;
          const ordered = rebuilt.map((c) => {
            const out = { ...c, startTime: t };
            t += c.duration;
            return out;
          });

          return { ...p, clips: [...ordered, ...others] };
        },
        true,
        `Insert ${asset.name}`
      );

      return { ...next, selectedClipIds: insertedId ? [insertedId] : state.selectedClipIds };
    }

    case 'EDIT_CONNECT': {
      const asset = state.assets.find((a) => a.id === action.assetId);
      if (!asset) return state;
      const atTime = action.atTime ?? state.playhead;
      const editMode = state.editInsertMode ?? state.settings.defaultEditMode;
      let createdId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const anchor = findPrimaryUnderTime(p, atTime);
          const dir: 1 | -1 = asset.kind === 'audio' || editMode === 'audio-only' ? -1 : 1;
          const rangeDur =
            asset.rangeOut !== undefined || asset.rangeIn !== undefined
              ? (asset.rangeOut ?? asset.duration) - (asset.rangeIn ?? 0)
              : asset.kind === 'image'
                ? state.settings.defaultStillDuration
                : asset.duration;
          const lane = findFreeLane(p, atTime, rangeDur, dir);
          if (isLaneLocked(p, lane)) return p;
          const clip = buildClipFromAsset(
            asset,
            lane,
            atTime,
            anchor?.id,
            anchor ? snapToFrame(atTime - anchor.startTime, p.fps) : 0,
            state.settings,
            editMode
          );
          createdId = clip.id;
          return { ...p, clips: [...p.clips, clip] };
        },
        true,
        `Connect ${asset.name}`
      );

      return { ...next, selectedClipIds: createdId ? [createdId] : state.selectedClipIds };
    }

    case 'EDIT_OVERWRITE': {
      const asset = state.assets.find((a) => a.id === action.assetId);
      if (!asset) return state;
      const proj = getActiveProject(state);
      if (isLaneLocked(proj, 0)) return state;
      const atTime = action.atTime ?? state.playhead;
      const editMode = state.editInsertMode ?? state.settings.defaultEditMode;
      let createdId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const newClip = buildClipFromAsset(asset, 0, atTime, undefined, undefined, state.settings, editMode);
          createdId = newClip.id;
          const ovStart = atTime;
          const ovEnd = atTime + newClip.duration;

          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          const others = p.clips.filter((c) => c.lane !== 0);

          const rebuilt: TimelineClip[] = [];
          let placed = false;

          for (const clip of primaries) {
            const cStart = clip.startTime;
            const cEnd = clip.startTime + clip.duration;
            if (cEnd <= ovStart) {
              rebuilt.push(clip);
            } else if (cStart >= ovEnd) {
              if (!placed) {
                rebuilt.push(newClip);
                placed = true;
              }
              rebuilt.push(clip);
            } else {
              // Overlaps overwrite zone
              if (cStart < ovStart) {
                rebuilt.push({ ...clip, duration: snapToFrame(ovStart - cStart, p.fps) });
              }
              if (!placed) {
                rebuilt.push(newClip);
                placed = true;
              }
              if (cEnd > ovEnd) {
                const trimAmt = ovEnd - cStart;
                rebuilt.push({
                  ...clip,
                  id: uid('clip'),
                  startTime: ovEnd,
                  sourceIn: clip.sourceIn + trimAmt,
                  duration: snapToFrame(cEnd - ovEnd, p.fps),
                });
              }
            }
          }
          if (!placed) rebuilt.push(newClip);

          let t = 0;
          const ordered = rebuilt.map((c) => {
            const out = { ...c, startTime: t };
            t += c.duration;
            return out;
          });

          return { ...p, clips: [...ordered, ...others] };
        },
        true,
        `Overwrite ${asset.name}`
      );

      return { ...next, selectedClipIds: createdId ? [createdId] : state.selectedClipIds };
    }

    case 'ADD_TITLE_CLIP': {
      const preset = TITLE_PRESETS.find((t) => t.id === action.presetId) || TITLE_PRESETS[0];
      const atTime = action.atTime ?? state.playhead;
      const titleDur = Math.max(0.5, state.settings.defaultTitleDuration || state.settings.defaultStillDuration || 4.0);
      let createdId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const anchor = findPrimaryUnderTime(p, atTime);
          const lane = findFreeLane(p, atTime, titleDur, 1);
          if (isLaneLocked(p, lane)) return p;
          const clip: TimelineClip = {
            id: uid('title'),
            assetId: `title_${preset.id}`,
            name: preset.name,
            kind: 'title',
            role: 'titles',
            lane,
            startTime: atTime,
            sourceIn: 0,
            duration: titleDur,
            sourceDuration: Math.max(30, titleDur),
            anchorClipId: anchor?.id,
            anchorOffset: anchor ? snapToFrame(atTime - anchor.startTime, p.fps) : 0,
            speed: 1,
            reversed: false,
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            color: createDefaultColorGrade(),
            audio: createDefaultAudioSettings(),
            effects: [],
            title: { ...preset.defaults },
          };
          createdId = clip.id;
          return { ...p, clips: [...p.clips, clip] };
        },
        true,
        `Add Title: ${preset.name}`
      );

      return {
        ...next,
        selectedClipIds: createdId ? [createdId] : state.selectedClipIds,
        inspectorTab: 'title',
      };
    }

    case 'ADD_GENERATOR_CLIP': {
      const atTime = action.atTime ?? state.playhead;
      const preset = GENERATOR_PRESETS.find((g) => g.id === action.presetId);
      const genDur = Math.max(0.5, action.duration ?? state.settings.defaultStillDuration ?? 5.0);
      let createdId = '';
      const next = updateProjectWithHistory(
        state,
        (p) => {
          const lane = action.lane ?? 0;
          if (isLaneLocked(p, lane)) return p;
          const primaryEnd = p.clips
            .filter((c) => c.lane === 0)
            .reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
          const anchor = lane !== 0 ? findPrimaryUnderTime(p, atTime) : undefined;
          const clip: TimelineClip = {
            id: uid('gen'),
            assetId: `gen_${action.presetId}`,
            name:
              preset?.name ||
              action.presetId.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()),
            kind: 'generator',
            role: 'video',
            lane,
            startTime: lane === 0 ? primaryEnd : atTime,
            sourceIn: 0,
            duration: genDur,
            sourceDuration: Math.max(60, genDur),
            anchorClipId: anchor?.id,
            anchorOffset: anchor ? snapToFrame(atTime - anchor.startTime, p.fps) : 0,
            speed: 1,
            reversed: false,
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            color: createDefaultColorGrade(),
            audio: createDefaultAudioSettings(),
            effects: [],
            generator: preset
              ? { ...preset.defaults }
              : {
                  presetId: action.presetId,
                  primaryColor: action.presetId === 'solid-color' ? '#12151C' : '#0F2027',
                  secondaryColor: '#2C5364',
                },
          };
          createdId = clip.id;
          return { ...p, clips: [...p.clips, clip] };
        },
        true,
        `Add Generator: ${preset?.name || action.presetId}`
      );
      return { ...next, selectedClipIds: createdId ? [createdId] : state.selectedClipIds };
    }

    case 'INSERT_GAP_CLIP': {
      const dur = action.duration ?? 2.0;
      const atTime = action.atTime ?? state.playhead;
      const proj = getActiveProject(state);
      if (isLaneLocked(proj, 0)) return state;
      let createdId = '';
      const next = updateProjectWithHistory(
        state,
        (p) => {
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          const others = p.clips.filter((c) => c.lane !== 0);
          const gap: TimelineClip = {
            id: uid('gap'),
            assetId: 'gap',
            name: 'Gap',
            kind: 'gap',
            lane: 0,
            startTime: atTime,
            sourceIn: 0,
            duration: dur,
            sourceDuration: 3600,
            speed: 1,
            reversed: false,
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            color: createDefaultColorGrade(),
            audio: createDefaultAudioSettings(),
            effects: [],
          };
          createdId = gap.id;
          const rebuilt: TimelineClip[] = [];
          let placed = false;
          for (const c of primaries) {
            if (!placed && atTime <= c.startTime + 0.02) {
              rebuilt.push(gap, c);
              placed = true;
            } else {
              rebuilt.push(c);
            }
          }
          if (!placed) rebuilt.push(gap);
          let t = 0;
          const ordered = rebuilt.map((c) => {
            const out = { ...c, startTime: t };
            t += c.duration;
            return out;
          });
          return { ...p, clips: [...ordered, ...others] };
        },
        true,
        'Insert Gap'
      );
      return { ...next, selectedClipIds: createdId ? [createdId] : state.selectedClipIds };
    }

    case 'BLADE_AT': {
      const cutTime = action.time;
      return updateProjectWithHistory(
        state,
        (p) => {
          const targets = (
            action.clipId
              ? p.clips.filter((c) => c.id === action.clipId)
              : p.clips.filter(
                  (c) =>
                    (state.selectedClipIds.length === 0
                      ? c.lane === 0
                      : state.selectedClipIds.includes(c.id)) &&
                    cutTime > c.startTime + 0.1 &&
                    cutTime < c.startTime + c.duration - 0.1
                )
          ).filter((c) => !isLaneLocked(p, c.lane));

          if (targets.length === 0) return p;

          let clips = [...p.clips];
          for (const target of targets) {
            if (cutTime <= target.startTime + 0.08 || cutTime >= target.startTime + target.duration - 0.08) {
              continue;
            }
            const leftDur = snapToFrame(cutTime - target.startTime, p.fps);
            const rightDur = snapToFrame(target.duration - leftDur, p.fps);
            const rightId = uid('clip');

            const leftClip: TimelineClip = { ...target, duration: leftDur };
            const rightClip: TimelineClip = {
              ...target,
              id: rightId,
              startTime: snapToFrame(target.startTime + leftDur, p.fps),
              sourceIn: target.sourceIn + leftDur * (target.speed || 1),
              duration: rightDur,
            };

            clips = clips.flatMap((c) => (c.id === target.id ? [leftClip, rightClip] : [c]));

            // Re-anchor connected clips whose offset falls in the right half
            if (target.lane === 0) {
              clips = clips.map((c) => {
                if (c.anchorClipId === target.id && (c.anchorOffset ?? 0) >= leftDur) {
                  return {
                    ...c,
                    anchorClipId: rightId,
                    anchorOffset: snapToFrame((c.anchorOffset ?? 0) - leftDur, p.fps),
                  };
                }
                return c;
              });
            }
          }
          return { ...p, clips };
        },
        true,
        'Blade Clip'
      );
    }

    case 'DELETE_SELECTED': {
      if (state.selectedTransitionId) {
        const trId = state.selectedTransitionId;
        const next = updateProjectWithHistory(
          state,
          (p) => ({
            ...p,
            transitions: p.transitions.filter((t) => t.id !== trId),
          }),
          true,
          'Delete Transition'
        );
        return { ...next, selectedTransitionId: null };
      }

      if (state.selectedClipIds.length === 0) return state;
      const proj = getActiveProject(state);
      const unlockedIds = state.selectedClipIds.filter((id) => {
        const clip = proj.clips.find((c) => c.id === id);
        return clip ? !isLaneLocked(proj, clip.lane) : false;
      });
      if (unlockedIds.length === 0) return state;

      const toDelete = new Set(unlockedIds);
      const leaveGap = action.replaceWithGap || state.activeTool === 'position';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const newClips: TimelineClip[] = [];
          for (const c of p.clips) {
            if (toDelete.has(c.id)) {
              if (leaveGap && c.lane === 0 && c.kind !== 'gap') {
                newClips.push({
                  id: uid('gap'),
                  assetId: 'gap',
                  name: 'Gap',
                  kind: 'gap',
                  lane: 0,
                  startTime: c.startTime,
                  sourceIn: 0,
                  duration: c.duration,
                  sourceDuration: 3600,
                  speed: 1,
                  reversed: false,
                  transform: createDefaultTransform(),
                  crop: createDefaultCrop(),
                  color: createDefaultColorGrade(),
                  audio: createDefaultAudioSettings(),
                  effects: [],
                });
              }
              continue;
            }
            // In FCP, connected clips attached to a deleted primary clip are removed unless gap replaced it or locked
            if (!leaveGap && c.anchorClipId && toDelete.has(c.anchorClipId) && !isLaneLocked(p, c.lane)) {
              continue;
            }
            newClips.push(c);
          }
          return { ...p, clips: newClips };
        },
        true,
        leaveGap ? 'Replace with Gap' : 'Delete Clips'
      );

      return { ...next, selectedClipIds: [] };
    }

    case 'TOGGLE_DISABLE_SELECTED': {
      if (state.selectedClipIds.length === 0) return state;
      const ids = new Set(state.selectedClipIds);
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            ids.has(c.id) && !isLaneLocked(p, c.lane) ? { ...c, disabled: !c.disabled } : c
          ),
        }),
        true,
        'Toggle Clip Enabled'
      );
    }

    case 'TRIM_CLIP': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            if (isLaneLocked(p, c.lane)) return c;
            const minDur = 0.2;
            if (action.edge === 'right') {
              const maxDur =
                c.kind === 'gap' || c.kind === 'title' || c.kind === 'generator' || c.kind === 'image' || c.freezeFrame
                  ? 300
                  : Math.max(minDur, c.sourceDuration - c.sourceIn);
              const nextDur = snapToFrame(clamp(c.duration + action.deltaSeconds, minDur, maxDur), p.fps);
              return { ...c, duration: nextDur };
            } else {
              // Left trim
              const clampedDelta = clamp(
                action.deltaSeconds,
                -c.sourceIn,
                c.duration - minDur
              );
              const nextSourceIn = snapToFrame(Math.max(0, c.sourceIn + clampedDelta), p.fps);
              const actualDelta = nextSourceIn - c.sourceIn;
              const nextDur = snapToFrame(Math.max(minDur, c.duration - actualDelta), p.fps);
              if (c.lane !== 0) {
                return {
                  ...c,
                  sourceIn: nextSourceIn,
                  duration: nextDur,
                  startTime: Math.max(0, snapToFrame(c.startTime + actualDelta, p.fps)),
                  anchorOffset: (c.anchorOffset ?? 0) + actualDelta,
                };
              }
              return { ...c, sourceIn: nextSourceIn, duration: nextDur };
            }
          }),
        }),
        false
      );
    }

    case 'REORDER_PRIMARY_CLIP': {
      return updateProjectWithHistory(
        state,
        (p) => {
          if (isLaneLocked(p, 0)) return p;
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          const others = p.clips.filter((c) => c.lane !== 0);
          const fromIdx = primaries.findIndex((c) => c.id === action.clipId);
          if (fromIdx === -1) return p;

          const [moved] = primaries.splice(fromIdx, 1);
          const targetIdx = clamp(action.targetIndex, 0, primaries.length);
          primaries.splice(targetIdx, 0, moved);

          let t = 0;
          const ordered = primaries.map((c) => {
            const out = { ...c, startTime: t };
            t += c.duration;
            return out;
          });
          return { ...p, clips: [...ordered, ...others] };
        },
        true,
        'Reorder Clip'
      );
    }

    case 'MOVE_CONNECTED_CLIP': {
      return updateProjectWithHistory(
        state,
        (p) => {
          const existing = p.clips.find((c) => c.id === action.clipId);
          if (!existing || isLaneLocked(p, existing.lane)) return p;
          const destLane = action.newLane !== undefined ? action.newLane : existing.lane;
          if (isLaneLocked(p, destLane)) return p;

          const targetTime = Math.max(0, snapToFrame(action.newStartTime, p.fps));
          const anchor = findPrimaryUnderTime(p, targetTime);
          return {
            ...p,
            clips: p.clips.map((c) => {
              if (c.id !== action.clipId) return c;
              return {
                ...c,
                startTime: targetTime,
                lane: destLane,
                anchorClipId: anchor?.id,
                anchorOffset: anchor ? snapToFrame(targetTime - anchor.startTime, p.fps) : 0,
              };
            }),
          };
        },
        false
      );
    }

    case 'UPDATE_CLIP_TRANSFORM':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId ? { ...c, transform: { ...c.transform, ...action.patch } } : c
          ),
        }),
        false
      );

    case 'UPDATE_CLIP_CROP':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId ? { ...c, crop: { ...c.crop, ...action.patch } } : c
          ),
        }),
        false
      );

    case 'UPDATE_CLIP_COLOR':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId ? { ...c, color: { ...c.color, ...action.patch } } : c
          ),
        }),
        false
      );

    case 'UPDATE_CLIP_AUDIO':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId ? { ...c, audio: { ...c.audio, ...action.patch } } : c
          ),
        }),
        false
      );

    case 'UPDATE_CLIP_TITLE':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId && c.title ? { ...c, title: { ...c.title, ...action.patch } } : c
          ),
        }),
        false
      );

    case 'UPDATE_CLIP_GENERATOR':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const base: GeneratorSettings = c.generator || {
              presetId: 'solid-color',
              primaryColor: '#12151C',
              secondaryColor: '#1E293B',
            };
            return { ...c, generator: { ...base, ...action.patch } };
          }),
        }),
        false
      );

    case 'TOGGLE_KEYFRAME': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const existing = c.transform.keyframes[action.param] || [];
            const snappedT = snapToFrame(clamp(action.localTime, 0, c.duration), p.fps);
            const hitIdx = existing.findIndex((k) => Math.abs(k.time - snappedT) < 0.05);
            const nextList =
              hitIdx >= 0
                ? existing.filter((_, idx) => idx !== hitIdx)
                : [...existing, { time: snappedT, value: action.value }].sort((a, b) => a.time - b.time);

            return {
              ...c,
              transform: {
                ...c.transform,
                keyframes: {
                  ...c.transform.keyframes,
                  [action.param]: nextList,
                },
              },
            };
          }),
        }),
        true,
        `Toggle ${action.param} Keyframe`
      );
    }

    case 'ADD_EFFECT': {
      const def = EFFECTS_CATALOG.find((e) => e.type === action.effectType);
      const effectName =
        def?.name || action.effectType.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
      const defaultIntensity = def?.defaultIntensity ?? 50;
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            return {
              ...c,
              effects: [
                ...c.effects,
                {
                  id: uid('fx'),
                  type: action.effectType,
                  name: effectName,
                  enabled: true,
                  intensity: defaultIntensity,
                },
              ],
            };
          }),
        }),
        true,
        `Add Effect: ${effectName}`
      );
    }

    case 'UPDATE_EFFECT':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId
              ? {
                  ...c,
                  effects: c.effects.map((fx) => {
                    if (fx.id !== action.effectId) return fx;
                    const nextIntensity =
                      action.patch.intensity !== undefined
                        ? action.patch.intensity
                        : action.patch.amount !== undefined
                          ? action.patch.amount
                          : fx.intensity;
                    return {
                      ...fx,
                      enabled: action.patch.enabled !== undefined ? action.patch.enabled : fx.enabled,
                      intensity: clamp(nextIntensity, 0, 100),
                      params: action.patch.params
                        ? { ...(fx.params || {}), ...action.patch.params }
                        : fx.params,
                    };
                  }),
                }
              : c
          ),
        }),
        false
      );

    case 'REORDER_EFFECT':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const idx = c.effects.findIndex((fx) => fx.id === action.effectId);
            if (idx === -1) return c;
            const nextIdx =
              action.targetIndex !== undefined
                ? clamp(action.targetIndex, 0, c.effects.length - 1)
                : action.direction === 'up'
                  ? Math.max(0, idx - 1)
                  : Math.min(c.effects.length - 1, idx + 1);
            if (nextIdx === idx) return c;
            const nextEffects = [...c.effects];
            const [moved] = nextEffects.splice(idx, 1);
            nextEffects.splice(nextIdx, 0, moved);
            return { ...c, effects: nextEffects };
          }),
        }),
        true,
        'Reorder Effect'
      );

    case 'REMOVE_EFFECT':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId
              ? { ...c, effects: c.effects.filter((fx) => fx.id !== action.effectId) }
              : c
          ),
        }),
        true,
        'Remove Effect'
      );

    case 'ADD_TRANSITION': {
      const def = TRANSITIONS_CATALOG.find((t) => t.type === action.transitionType);
      const trName =
        def?.name ||
        action.transitionType.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
      const trDur = clamp(
        action.duration ?? state.settings.defaultTransitionDuration ?? def?.defaultDuration ?? 0.75,
        0.15,
        3.0
      );
      return updateProjectWithHistory(
        state,
        (p) => {
          if (isLaneLocked(p, 0)) return p;
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          if (primaries.length < 2) return p;

          let targetClipId = action.afterClipId;
          if (!targetClipId) {
            // Pick edit point closest to playhead, or after selected clip
            const selPrimary = primaries.find((c) => state.selectedClipIds.includes(c.id));
            if (selPrimary && primaries.indexOf(selPrimary) < primaries.length - 1) {
              targetClipId = selPrimary.id;
            } else {
              let bestDist = Infinity;
              for (let i = 0; i < primaries.length - 1; i++) {
                const cut = primaries[i].startTime + primaries[i].duration;
                const d = Math.abs(cut - state.playhead);
                if (d < bestDist) {
                  bestDist = d;
                  targetClipId = primaries[i].id;
                }
              }
            }
          }
          if (!targetClipId) return p;

          const filtered = p.transitions.filter((t) => t.afterClipId !== targetClipId);
          const newTr: TimelineTransition = {
            id: uid('tr'),
            type: action.transitionType,
            name: trName,
            afterClipId: targetClipId,
            duration: trDur,
          };
          return { ...p, transitions: [...filtered, newTr] };
        },
        true,
        `Add Transition: ${trName}`
      );
    }

    case 'UPDATE_TRANSITION':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          transitions: p.transitions.map((t) => {
            if (t.id !== action.transitionId) return t;
            const patch = action.patch || {};
            const nextType = patch.type ?? t.type;
            const catalogHit = patch.type
              ? TRANSITIONS_CATALOG.find((item) => item.type === patch.type)
              : undefined;
            const nextName =
              patch.name ??
              (patch.type
                ? catalogHit?.name ||
                  patch.type.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
                : t.name);
            const rawDuration =
              patch.duration !== undefined
                ? patch.duration
                : action.duration !== undefined
                  ? action.duration
                  : t.duration;
            return {
              ...t,
              type: nextType,
              name: nextName,
              duration: clamp(rawDuration, 0.15, 3.0),
              easing: patch.easing !== undefined ? patch.easing : t.easing,
              direction: patch.direction !== undefined ? patch.direction : t.direction,
              params: patch.params ? { ...(t.params || {}), ...patch.params } : t.params,
            };
          }),
        }),
        false
      );

    case 'APPLY_TRANSITION_ALL': {
      const def = TRANSITIONS_CATALOG.find((t) => t.type === action.transitionType);
      const trName =
        def?.name ||
        action.transitionType.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
      const trDur = clamp(
        action.duration ?? state.settings.defaultTransitionDuration ?? def?.defaultDuration ?? 0.75,
        0.15,
        3.0
      );
      return updateProjectWithHistory(
        state,
        (p) => {
          if (isLaneLocked(p, 0)) return p;
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          if (primaries.length < 2) return p;
          const transitions: TimelineTransition[] = [];
          for (let i = 0; i < primaries.length - 1; i++) {
            transitions.push({
              id: uid('tr'),
              type: action.transitionType,
              name: trName,
              afterClipId: primaries[i].id,
              duration: trDur,
            });
          }
          return { ...p, transitions };
        },
        true,
        `Apply ${trName} to All Edits`
      );
    }

    case 'REMOVE_TRANSITION':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          transitions: p.transitions.filter((t) => t.id !== action.transitionId),
        }),
        true,
        'Remove Transition'
      );

    case 'ADD_MARKER': {
      const time = action.time ?? state.playhead;
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          markers: [
            ...p.markers,
            {
              id: uid('mk'),
              time: snapToFrame(time, p.fps),
              label: action.label || `Marker ${p.markers.length + 1}`,
              color: action.color || 'blue',
            },
          ],
        }),
        true,
        'Add Marker'
      );
    }

    case 'REMOVE_MARKER':
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          markers: p.markers.filter((m) => m.id !== action.markerId),
        }),
        true,
        'Remove Marker'
      );

    case 'PUSH_HISTORY': {
      const current = getActiveProject(state);
      return {
        ...state,
        ...pushHistoryEntry(state, current, action.label || 'Edit Parameter'),
      };
    }

    case 'BLADE_ALL': {
      const cutTime = action.time;
      return updateProjectWithHistory(
        state,
        (p) => {
          const targets = p.clips.filter(
            (c) =>
              !isLaneLocked(p, c.lane) &&
              cutTime > c.startTime + 0.08 &&
              cutTime < c.startTime + c.duration - 0.08
          );
          if (targets.length === 0) return p;

          let clips = [...p.clips];
          for (const target of targets) {
            const leftDur = snapToFrame(cutTime - target.startTime, p.fps);
            const rightDur = snapToFrame(target.duration - leftDur, p.fps);
            const rightId = uid('clip');
            const speed = target.speed || 1;

            const leftClip: TimelineClip = { ...target, duration: leftDur };
            const rightClip: TimelineClip = {
              ...target,
              id: rightId,
              startTime: snapToFrame(target.startTime + leftDur, p.fps),
              sourceIn: target.sourceIn + leftDur * speed,
              duration: rightDur,
            };

            clips = clips.flatMap((c) => (c.id === target.id ? [leftClip, rightClip] : [c]));

            if (target.lane === 0) {
              clips = clips.map((c) => {
                if (c.anchorClipId === target.id && (c.anchorOffset ?? 0) >= leftDur) {
                  return {
                    ...c,
                    anchorClipId: rightId,
                    anchorOffset: snapToFrame((c.anchorOffset ?? 0) - leftDur, p.fps),
                  };
                }
                return c;
              });
            }
          }
          return { ...p, clips };
        },
        true,
        'Blade All Tracks'
      );
    }

    case 'TRIM_TO_PLAYHEAD': {
      const t = state.playhead;
      return updateProjectWithHistory(
        state,
        (p) => {
          const target =
            (state.selectedClipIds.length > 0
              ? p.clips.find((c) => c.id === state.selectedClipIds[0])
              : null) ||
            p.clips.find((c) => c.lane === 0 && t > c.startTime && t < c.startTime + c.duration);

          if (!target || isLaneLocked(p, target.lane)) return p;
          if (t <= target.startTime + 0.08 || t >= target.startTime + target.duration - 0.08) {
            return p;
          }

          const speed = target.speed || 1;
          return {
            ...p,
            clips: p.clips.map((c) => {
              if (c.id !== target.id) return c;
              if (action.edge === 'start') {
                const cutAmt = snapToFrame(t - c.startTime, p.fps);
                const nextDur = Math.max(0.2, snapToFrame(c.duration - cutAmt, p.fps));
                return {
                  ...c,
                  sourceIn: c.sourceIn + cutAmt * speed,
                  duration: nextDur,
                  ...(c.lane !== 0
                    ? {
                        startTime: snapToFrame(t, p.fps),
                        anchorOffset: (c.anchorOffset ?? 0) + cutAmt,
                      }
                    : {}),
                };
              } else {
                const nextDur = Math.max(0.2, snapToFrame(t - c.startTime, p.fps));
                return { ...c, duration: nextDur };
              }
            }),
          };
        },
        true,
        action.edge === 'start' ? 'Trim Start to Playhead' : 'Trim End to Playhead'
      );
    }

    case 'DELETE_TIMELINE_RANGE': {
      if (!state.timelineRange) return state;
      const rStart = Math.min(state.timelineRange.start, state.timelineRange.end);
      const rEnd = Math.max(state.timelineRange.start, state.timelineRange.end);
      if (rEnd - rStart < 0.05) return { ...state, timelineRange: null };

      const next = updateProjectWithHistory(state, (p) => {
        const primaries = p.clips
          .filter((c) => c.lane === 0)
          .sort((a, b) => a.startTime - b.startTime);
        const others = p.clips.filter((c) => c.lane !== 0);

        const rebuilt: TimelineClip[] = [];
        for (const clip of primaries) {
          const cStart = clip.startTime;
          const cEnd = clip.startTime + clip.duration;
          if (cEnd <= rStart || cStart >= rEnd) {
            rebuilt.push(clip);
          } else {
            if (cStart < rStart - 0.04) {
              rebuilt.push({ ...clip, duration: snapToFrame(rStart - cStart, p.fps) });
            }
            if (cEnd > rEnd + 0.04) {
              const cutOffset = rEnd - cStart;
              rebuilt.push({
                ...clip,
                id: uid('clip'),
                startTime: rEnd,
                sourceIn: clip.sourceIn + cutOffset * (clip.speed || 1),
                duration: snapToFrame(cEnd - rEnd, p.fps),
              });
            }
          }
        }
        let cursor = 0;
        const ordered = rebuilt.map((c) => {
          const out = { ...c, startTime: cursor };
          cursor += c.duration;
          return out;
        });
        return { ...p, clips: [...ordered, ...others] };
      });
      return { ...next, timelineRange: null, playhead: rStart };
    }

    case 'SET_CLIP_SPEED': {
      return updateProjectWithHistory(state, (p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== action.clipId) return c;
          const prevSpeed = c.speed || 1;
          const nextSpeed = action.speed !== undefined ? clamp(action.speed, 0.25, 4) : prevSpeed;
          const nextReversed = action.reversed !== undefined ? action.reversed : c.reversed;
          const sourceSpan = c.duration * prevSpeed;
          const nextDur = Math.max(0.25, snapToFrame(sourceSpan / nextSpeed, p.fps));
          return {
            ...c,
            speed: nextSpeed,
            reversed: nextReversed,
            duration: nextDur,
          };
        }),
      }));
    }

    case 'DETACH_AUDIO': {
      let detachedId = '';
      const next = updateProjectWithHistory(state, (p) => {
        const target = p.clips.find((c) => c.id === action.clipId);
        if (!target || target.kind === 'audio' || target.kind === 'gap' || target.kind === 'title') {
          return p;
        }
        const lane = findFreeLane(p, target.startTime, target.duration, -1);
        const anchorId = target.lane === 0 ? target.id : target.anchorClipId;
        const anchorOffset = target.lane === 0 ? 0 : target.anchorOffset ?? 0;

        const audioClip: TimelineClip = {
          id: uid('audio'),
          assetId: target.assetId,
          name: `${target.name} (Audio)`,
          kind: 'audio',
          lane,
          startTime: target.startTime,
          sourceIn: target.sourceIn,
          duration: target.duration,
          sourceDuration: target.sourceDuration,
          anchorClipId: anchorId,
          anchorOffset,
          speed: target.speed,
          reversed: target.reversed,
          transform: createDefaultTransform(),
          crop: createDefaultCrop(),
          color: createDefaultColorGrade(),
          audio: { ...target.audio, muted: false },
          effects: [],
        };
        detachedId = audioClip.id;

        return {
          ...p,
          clips: [
            ...p.clips.map((c) =>
              c.id === target.id ? { ...c, audio: { ...c.audio, muted: true } } : c
            ),
            audioClip,
          ],
        };
      });
      return { ...next, selectedClipIds: detachedId ? [detachedId] : state.selectedClipIds };
    }

    case 'COPY_CLIP': {
      const proj = getActiveProject(state);
      const clip = proj.clips.find((c) => c.id === state.selectedClipIds[0]) || null;
      if (!clip) return state;
      return { ...state, clipboardClip: JSON.parse(JSON.stringify(clip)) };
    }

    case 'PASTE_CLIP': {
      if (!state.clipboardClip) return state;
      const src = state.clipboardClip;
      const atTime = state.playhead;
      let pastedId = '';

      const next = updateProjectWithHistory(state, (p) => {
        const clone: TimelineClip = {
          ...JSON.parse(JSON.stringify(src)),
          id: uid('clip'),
          startTime: atTime,
        };
        pastedId = clone.id;
        if (clone.lane === 0) {
          const primaries = p.clips
            .filter((c) => c.lane === 0)
            .sort((a, b) => a.startTime - b.startTime);
          const others = p.clips.filter((c) => c.lane !== 0);
          primaries.push(clone);
          primaries.sort((a, b) => a.startTime - b.startTime);
          let t = 0;
          const ordered = primaries.map((c) => {
            const out = { ...c, startTime: t };
            t += c.duration;
            return out;
          });
          return { ...p, clips: [...ordered, ...others] };
        }
        const anchor = findPrimaryUnderTime(p, atTime);
        clone.anchorClipId = anchor?.id;
        clone.anchorOffset = anchor ? snapToFrame(atTime - anchor.startTime, p.fps) : 0;
        return { ...p, clips: [...p.clips, clone] };
      });
      return { ...next, selectedClipIds: pastedId ? [pastedId] : state.selectedClipIds };
    }

    case 'PASTE_ATTRIBUTES': {
      if (!state.clipboardClip || state.selectedClipIds.length === 0) return state;
      const src = state.clipboardClip;
      const ids = new Set(state.selectedClipIds);
      return updateProjectWithHistory(state, (p) => ({
        ...p,
        clips: p.clips.map((c) =>
          ids.has(c.id)
            ? {
                ...c,
                transform: JSON.parse(JSON.stringify(src.transform)),
                crop: JSON.parse(JSON.stringify(src.crop)),
                color: JSON.parse(JSON.stringify(src.color)),
                audio: JSON.parse(JSON.stringify(src.audio)),
                effects: JSON.parse(JSON.stringify(src.effects)),
              }
            : c
        ),
      }));
    }

    case 'TOGGLE_PANEL': {
      if (action.panel === 'libraries') return { ...state, showLibrariesSidebar: !state.showLibrariesSidebar };
      if (action.panel === 'browser') return { ...state, showBrowser: !state.showBrowser };
      if (action.panel === 'inspector') return { ...state, showInspector: !state.showInspector };
      if (action.panel === 'effects') return { ...state, showEffectsDrawer: !state.showEffectsDrawer };
      if (action.panel === 'timelineIndex') return { ...state, showTimelineIndex: !state.showTimelineIndex };
      if (action.panel === 'scopes') return { ...state, showVideoScopes: !state.showVideoScopes };
      return state;
    }

    case 'SET_SCOPE_MODE':
      return { ...state, scopeMode: action.mode };

    case 'SET_EFFECTS_DRAWER_TAB':
      return {
        ...state,
        effectsDrawerTab: action.tab,
        showEffectsDrawer: action.open !== undefined ? action.open : true,
      };

    case 'SET_BROWSER_MODE':
      return { ...state, browserMode: action.mode };

    case 'SET_BROWSER_VIEW':
      return { ...state, browserViewStyle: action.view };

    case 'SET_BROWSER_FILTER':
      return { ...state, browserFilter: action.filter };

    case 'SET_BROWSER_SEARCH':
      return { ...state, browserSearch: action.query };

    case 'SET_INSPECTOR_TAB':
      return { ...state, inspectorTab: action.tab };

    case 'SET_VIEWER_OVERLAY':
      return { ...state, viewerOverlay: state.viewerOverlay === action.mode ? 'none' : action.mode };

    case 'SET_VIEWER_ZOOM':
      return { ...state, viewerZoom: action.zoom };

    case 'TOGGLE_SAFE_ZONES':
      return { ...state, showSafeZones: !state.showSafeZones };

    case 'SET_SHARE_MODAL':
      return { ...state, showShareModal: action.open };

    case 'SET_SHORTCUTS_MODAL':
      return { ...state, showShortcutsModal: action.open };

    case 'SET_EXPORT_PROGRESS':
      return { ...state, exportProgress: action.progress };

    case 'SET_EXPORT_PROGRESS_INFO':
      return {
        ...state,
        exportProgressInfo: action.info,
        exportProgress: action.info ? action.info.progress : null,
      };

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const depth = getUndoDepth(state);
      const previous = state.past[state.past.length - 1];
      const current = getActiveProject(state);
      const pastLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
      const futureLabels = state.historyLabels?.future ?? [];
      const undoneLabel = pastLabels[pastLabels.length - 1] ?? 'Edit';
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === previous.id ? previous : p)),
        past: state.past.slice(0, -1),
        future: [current, ...state.future].slice(0, depth),
        historyLabels: {
          past: pastLabels.slice(0, -1),
          future: [undoneLabel, ...futureLabels].slice(0, depth),
        },
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const depth = getUndoDepth(state);
      const nextProj = state.future[0];
      const current = getActiveProject(state);
      const pastLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
      const futureLabels = state.historyLabels?.future ?? state.future.map((_, i) => `Redo ${i + 1}`);
      const redoneLabel = futureLabels[0] ?? 'Edit';
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === nextProj.id ? nextProj : p)),
        past: [...state.past, current].slice(-depth),
        future: state.future.slice(1),
        historyLabels: {
          past: [...pastLabels, redoneLabel].slice(-depth),
          future: futureLabels.slice(1),
        },
      };
    }

    case 'JUMP_HISTORY': {
      const current = getActiveProject(state);
      const depth = getUndoDepth(state);
      const pastLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
      const futureLabels = state.historyLabels?.future ?? state.future.map((_, i) => `Redo ${i + 1}`);

      if (action.stack === 'past') {
        if (action.index < 0 || action.index >= state.past.length) return state;
        const targetProj = state.past[action.index];
        const movedProjects = [...state.past.slice(action.index + 1), current];
        const movedLabels = [...pastLabels.slice(action.index)];
        return {
          ...state,
          projects: state.projects.map((p) => (p.id === targetProj.id ? targetProj : p)),
          past: state.past.slice(0, action.index),
          future: [...movedProjects, ...state.future].slice(0, depth),
          historyLabels: {
            past: pastLabels.slice(0, action.index),
            future: [...movedLabels, ...futureLabels].slice(0, depth),
          },
        };
      } else {
        if (action.index < 0 || action.index >= state.future.length) return state;
        const targetProj = state.future[action.index];
        const movedProjects = [current, ...state.future.slice(0, action.index)];
        const movedLabels = futureLabels.slice(0, action.index + 1);
        return {
          ...state,
          projects: state.projects.map((p) => (p.id === targetProj.id ? targetProj : p)),
          past: [...state.past, ...movedProjects].slice(-depth),
          future: state.future.slice(action.index + 1),
          historyLabels: {
            past: [...pastLabels, ...movedLabels].slice(-depth),
            future: futureLabels.slice(action.index + 1),
          },
        };
      }
    }

    case 'UPDATE_SETTINGS': {
      const nextSettings = { ...state.settings, ...action.patch };
      const depth = Math.max(1, nextSettings.undoDepth || 50);
      const pastLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
      const futureLabels = state.historyLabels?.future ?? [];
      return {
        ...state,
        settings: nextSettings,
        editInsertMode:
          action.patch.defaultEditMode !== undefined
            ? action.patch.defaultEditMode
            : state.editInsertMode,
        past: state.past.slice(-depth),
        future: state.future.slice(0, depth),
        historyLabels: {
          past: pastLabels.slice(-depth),
          future: futureLabels.slice(0, depth),
        },
      };
    }

    case 'SET_SETTINGS_MODAL':
      return {
        ...state,
        showSettingsModal: action.open,
        settingsModalTab: action.tab ?? state.settingsModalTab,
      };

    case 'UPDATE_PROJECT_PROPERTIES': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        ...action.patch,
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'APPLY_WORKSPACE_PRESET': {
      if (action.preset === 'color') {
        return {
          ...state,
          showLibrariesSidebar: false,
          showBrowser: false,
          showInspector: true,
          inspectorTab: 'color',
          showVideoScopes: true,
        };
      }
      if (action.preset === 'focus') {
        return {
          ...state,
          showLibrariesSidebar: false,
          showBrowser: false,
          showInspector: false,
          showVideoScopes: false,
          showEffectsDrawer: false,
        };
      }
      // 'editing' default
      return {
        ...state,
        showLibrariesSidebar: true,
        showBrowser: true,
        showInspector: true,
        showVideoScopes: false,
      };
    }

    case 'HYDRATE_PERSISTED_ASSETS': {
      const existingIds = new Set(state.assets.map((a) => a.id));
      const merged = [
        ...state.assets.map((a) => {
          const replacement = action.assets.find((r) => r.id === a.id);
          return replacement ? { ...a, srcUrl: replacement.srcUrl } : a;
        }),
        ...action.assets.filter((a) => !existingIds.has(a.id)),
      ];
      return { ...state, assets: merged };
    }

    case 'TOGGLE_SPLIT_COMPARE':
      return { ...state, splitCompareEnabled: !state.splitCompareEnabled };

    case 'SET_SPLIT_COMPARE_X':
      return { ...state, splitCompareX: clamp(action.x, 0.05, 0.95) };

    case 'TOGGLE_CLIP_ANIMATION': {
      const exists = state.expandedAnimationClipIds.includes(action.clipId);
      return {
        ...state,
        expandedAnimationClipIds: exists
          ? state.expandedAnimationClipIds.filter((id) => id !== action.clipId)
          : [...state.expandedAnimationClipIds, action.clipId],
      };
    }

    case 'UPDATE_KEYFRAME': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        clips: proj.clips.map((c) => {
          if (c.id !== action.clipId) return c;
          const list = [...(c.transform.keyframes[action.prop] || [])];
          if (!list[action.index]) return c;
          const next = {
            ...list[action.index],
            ...action.patch,
          };
          if (next.time !== undefined) {
            next.time = clamp(next.time, 0, c.duration);
          }
          list[action.index] = next;
          list.sort((a, b) => a.time - b.time);
          return {
            ...c,
            transform: {
              ...c.transform,
              keyframes: { ...c.transform.keyframes, [action.prop]: list },
            },
          };
        }),
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'DELETE_KEYFRAME': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        clips: proj.clips.map((c) => {
          if (c.id !== action.clipId) return c;
          const list = [...(c.transform.keyframes[action.prop] || [])];
          list.splice(action.index, 1);
          return {
            ...c,
            transform: {
              ...c.transform,
              keyframes: { ...c.transform.keyframes, [action.prop]: list },
            },
          };
        }),
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'ADD_CAPTION': {
      const proj = getActiveProject(state);
      const startTime = Number((action.cue?.startTime ?? state.playhead).toFixed(2));
      const endTime = Number(Math.max(startTime + 0.4, action.cue?.endTime ?? startTime + 3.0).toFixed(2));
      const cue: CaptionCue = {
        id: action.cue?.id || uid('cap'),
        startTime,
        endTime,
        text: action.cue?.text || 'New Caption',
      };
      const updated: FcpProject = {
        ...proj,
        captions: [...(proj.captions || []), cue].sort((a, b) => a.startTime - b.startTime),
        captionStyle: proj.captionStyle || createDefaultCaptionStyle(),
      };
      return {
        ...state,
        ...pushHistoryEntry(state, proj, 'Add Caption'),
        selectedCaptionId: cue.id,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'UPDATE_CAPTION': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        captions: (proj.captions || [])
          .map((c) => {
            if (c.id !== action.captionId) return c;
            const startTime = Math.max(0, action.patch.startTime ?? c.startTime);
            const endTime = Math.max(startTime + 0.25, action.patch.endTime ?? c.endTime);
            return { ...c, ...action.patch, startTime, endTime };
          })
          .sort((a, b) => a.startTime - b.startTime),
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'DELETE_CAPTION': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        captions: (proj.captions || []).filter((c) => c.id !== action.captionId),
      };
      return {
        ...state,
        ...pushHistoryEntry(state, proj, 'Delete Caption'),
        selectedCaptionId: state.selectedCaptionId === action.captionId ? null : state.selectedCaptionId,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'IMPORT_CAPTIONS': {
      const proj = getActiveProject(state);
      const existing = action.replace ? [] : proj.captions || [];
      const merged = [...existing, ...action.cues].sort((a, b) => a.startTime - b.startTime);
      const updated: FcpProject = {
        ...proj,
        captions: merged,
        captionStyle: proj.captionStyle || createDefaultCaptionStyle(),
      };
      return {
        ...state,
        ...pushHistoryEntry(state, proj, 'Import Captions'),
        selectedCaptionId: action.cues[0]?.id ?? state.selectedCaptionId,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'SELECT_CAPTION':
      return { ...state, selectedCaptionId: action.captionId };

    case 'UPDATE_CAPTION_STYLE': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        captionStyle: {
          ...(proj.captionStyle || createDefaultCaptionStyle()),
          ...action.patch,
        },
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'CREATE_COMPOUND_CLIP': {
      const proj = getActiveProject(state);
      const targetIds = new Set(action.clipIds && action.clipIds.length > 0 ? action.clipIds : state.selectedClipIds);
      if (targetIds.size === 0) return state;
      // Include connected clips anchored to any selected primary clip
      for (const c of proj.clips) {
        if (c.anchorClipId && targetIds.has(c.anchorClipId)) {
          targetIds.add(c.id);
        }
      }
      const members = proj.clips.filter((c) => targetIds.has(c.id));
      if (members.length === 0) return state;

      const minStart = Math.min(...members.map((c) => c.startTime));
      const maxEnd = Math.max(...members.map((c) => c.startTime + c.duration));
      const duration = Math.max(0.2, maxEnd - minStart);
      const nestedClips = members.map((c) => ({
        ...c,
        startTime: Number((c.startTime - minStart).toFixed(4)),
      }));

      const compound: TimelineClip = {
        id: uid('compound'),
        assetId: members[0].assetId,
        name: action.name || `Compound Clip (${members.length})`,
        kind: 'compound',
        role: 'video',
        lane: 0,
        startTime: minStart,
        sourceIn: 0,
        duration,
        sourceDuration: duration,
        speed: 1,
        reversed: false,
        transform: createDefaultTransform(),
        crop: createDefaultCrop(),
        color: createDefaultColorGrade(),
        audio: createDefaultAudioSettings(),
        effects: [],
        nestedClips,
      };

      const remaining = proj.clips.filter((c) => !targetIds.has(c.id));
      const updated = recomputeMagneticTimeline({
        ...proj,
        clips: [...remaining, compound],
        transitions: proj.transitions.filter((t) => !targetIds.has(t.afterClipId)),
      });

      return {
        ...state,
        ...pushHistoryEntry(state, proj, 'Create Compound Clip'),
        selectedClipIds: [compound.id],
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'BREAK_APART_COMPOUND_CLIP': {
      const proj = getActiveProject(state);
      const comp = proj.clips.find((c) => c.id === action.clipId && c.kind === 'compound');
      if (!comp || !comp.nestedClips || comp.nestedClips.length === 0) return state;

      const restored = comp.nestedClips.map((nc) => ({
        ...nc,
        startTime: Number((comp.startTime + nc.startTime).toFixed(4)),
      }));

      const updated = recomputeMagneticTimeline({
        ...proj,
        clips: [...proj.clips.filter((c) => c.id !== comp.id), ...restored],
      });

      return {
        ...state,
        ...pushHistoryEntry(state, proj, 'Break Apart Compound Clip'),
        selectedClipIds: restored.map((c) => c.id),
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'ROLL_EDIT': {
      const proj = getActiveProject(state);
      const left = proj.clips.find((c) => c.id === action.leftClipId);
      const right = proj.clips.find((c) => c.id === action.rightClipId);
      if (!left || !right) return state;
      if (isLaneLocked(proj, left.lane) || isLaneLocked(proj, right.lane)) return state;

      const minDur = 0.2;
      const maxDeltaRight = Math.min(left.sourceDuration - left.sourceIn - left.duration, right.duration - minDur);
      const maxDeltaLeft = Math.max(-(left.duration - minDur), -right.sourceIn);
      const delta = clamp(action.deltaSec, maxDeltaLeft, maxDeltaRight);
      if (Math.abs(delta) < 0.001) return state;

      const updated = recomputeMagneticTimeline({
        ...proj,
        clips: proj.clips.map((c) => {
          if (c.id === left.id) {
            return { ...c, duration: Number((c.duration + delta).toFixed(4)) };
          }
          if (c.id === right.id) {
            return {
              ...c,
              sourceIn: Number((c.sourceIn + delta).toFixed(4)),
              duration: Number((c.duration - delta).toFixed(4)),
            };
          }
          return c;
        }),
      });
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'SLIP_EDIT': {
      const proj = getActiveProject(state);
      const target = proj.clips.find((c) => c.id === action.clipId);
      if (!target || isLaneLocked(proj, target.lane)) return state;
      const updated: FcpProject = {
        ...proj,
        clips: proj.clips.map((c) => {
          if (c.id !== action.clipId) return c;
          const maxIn = Math.max(0, c.sourceDuration - c.duration * (c.speed || 1));
          const nextIn = clamp(c.sourceIn + action.deltaSec, 0, maxIn);
          return { ...c, sourceIn: Number(nextIn.toFixed(4)) };
        }),
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'UPDATE_MARKER': {
      const proj = getActiveProject(state);
      const updated: FcpProject = {
        ...proj,
        markers: proj.markers.map((m) => (m.id === action.markerId ? { ...m, ...action.patch } : m)),
      };
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === proj.id ? updated : p)),
      };
    }

    case 'JUMP_MARKER': {
      const proj = getActiveProject(state);
      const sorted = [...proj.markers].sort((a, b) => a.time - b.time);
      if (sorted.length === 0) return state;
      if (action.direction === 'next') {
        const next = sorted.find((m) => m.time > state.playhead + 0.05);
        return next ? { ...state, playhead: next.time } : state;
      } else {
        const prev = [...sorted].reverse().find((m) => m.time < state.playhead - 0.05);
        return prev ? { ...state, playhead: prev.time } : state;
      }
    }

    case 'UPDATE_LANE_STATE': {
      const { label, ...restPatch } = action.patch;
      const normalizedPatch: Partial<LaneState> & Record<string, unknown> = {
        ...restPatch,
        ...(label !== undefined && restPatch.name === undefined ? { name: label } : {}),
      };
      return updateProjectWithHistory(
        state,
        (p) => {
          const prevLane = p.lanes?.[action.lane] || {};
          return {
            ...p,
            lanes: {
              ...(p.lanes || {}),
              [action.lane]: {
                ...prevLane,
                ...normalizedPatch,
              },
            },
          };
        },
        true,
        `Update Lane ${action.lane}`
      );
    }

    case 'SET_CLIP_ROLE': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === action.clipId
              ? {
                  ...c,
                  role: action.role,
                  ...(action.colorLabel !== undefined ? { colorLabel: action.colorLabel } : {}),
                }
              : c
          ),
        }),
        true,
        `Set Clip Role: ${action.role}`
      );
    }

    case 'UPDATE_CLIP_MASK': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            if (action.patch === null) return { ...c, mask: undefined };
            const base: ClipMask = c.mask || {
              enabled: true,
              shape: 'rectangle',
              x: 0,
              y: 0,
              width: 0.6,
              height: 0.6,
              rotation: 0,
              feather: 10,
              invert: false,
            };
            return { ...c, mask: { ...base, ...action.patch } };
          }),
        }),
        false
      );
    }

    case 'UPDATE_CLIP_CHROMA_KEY': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            if (action.patch === null) return { ...c, chromaKey: undefined };
            const base: ClipChromaKey = c.chromaKey || {
              enabled: true,
              color: '#00b140',
              tolerance: 35,
              softness: 15,
              spillSuppression: 40,
              edgeThin: 0,
            };
            return { ...c, chromaKey: { ...base, ...action.patch } };
          }),
        }),
        false
      );
    }

    case 'UPDATE_CLIP_KEN_BURNS': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            if (action.patch === null) return { ...c, kenBurns: undefined };
            const base: ClipKenBurns = c.kenBurns || {
              enabled: true,
              startRect: { x: 0, y: 0, scale: 1 },
              endRect: { x: 0, y: 0, scale: 1.15 },
              easing: 'ease-in-out',
            };
            return { ...c, kenBurns: { ...base, ...action.patch } };
          }),
        }),
        false
      );
    }

    case 'UPDATE_CLIP_SPEED_RAMP': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            if (action.patch === null) return { ...c, speedRamp: undefined };
            const base: SpeedRampConfig = c.speedRamp || {
              enabled: true,
              preset: 'custom',
              points: [
                { time: 0, speed: 1 },
                { time: 1, speed: 1 },
              ],
            };
            return { ...c, speedRamp: { ...base, ...action.patch } };
          }),
        }),
        false
      );
    }

    case 'ADD_AUDIO_KEYFRAME': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const existing = c.audio.volumeKeyframes || [];
            const snappedT = snapToFrame(clamp(action.localTime, 0, c.duration), p.fps);
            const clampedVal = clamp(action.value, -60, 12);
            const hitIdx = existing.findIndex((k) => Math.abs(k.time - snappedT) < 0.05);
            const nextList =
              hitIdx >= 0
                ? existing.map((k, idx) =>
                    idx === hitIdx
                      ? { ...k, time: snappedT, value: clampedVal, easing: action.easing ?? k.easing }
                      : k
                  )
                : [
                    ...existing,
                    { time: snappedT, value: clampedVal, easing: action.easing },
                  ].sort((a, b) => a.time - b.time);
            return {
              ...c,
              audio: { ...c.audio, volumeKeyframes: nextList },
            };
          }),
        }),
        true,
        'Add Audio Keyframe'
      );
    }

    case 'UPDATE_AUDIO_KEYFRAME': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const list = [...(c.audio.volumeKeyframes || [])];
            if (!list[action.index]) return c;
            const next = { ...list[action.index], ...action.patch };
            if (next.time !== undefined) next.time = clamp(next.time, 0, c.duration);
            if (next.value !== undefined) next.value = clamp(next.value, -60, 12);
            list[action.index] = next;
            list.sort((a, b) => a.time - b.time);
            return {
              ...c,
              audio: { ...c.audio, volumeKeyframes: list },
            };
          }),
        }),
        false
      );
    }

    case 'DELETE_AUDIO_KEYFRAME': {
      return updateProjectWithHistory(
        state,
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== action.clipId) return c;
            const list = [...(c.audio.volumeKeyframes || [])];
            if (action.index < 0 || action.index >= list.length) return c;
            list.splice(action.index, 1);
            return {
              ...c,
              audio: { ...c.audio, volumeKeyframes: list },
            };
          }),
        }),
        true,
        'Delete Audio Keyframe'
      );
    }

    case 'INSERT_FREEZE_FRAME': {
      const proj = getActiveProject(state);
      const t = state.playhead;
      const target =
        (action.clipId ? proj.clips.find((c) => c.id === action.clipId) : null) ||
        proj.clips.find(
          (c) =>
            state.selectedClipIds.includes(c.id) &&
            t >= c.startTime &&
            t <= c.startTime + c.duration
        ) ||
        proj.clips.find((c) => c.lane === 0 && t >= c.startTime && t <= c.startTime + c.duration);
      if (!target || isLaneLocked(proj, target.lane)) return state;

      const freezeDur = Math.max(0.2, action.duration ?? state.settings.defaultStillDuration ?? 2.0);
      const localOffset = clamp(t - target.startTime, 0, target.duration);
      const frozenSourceIn = clamp(
        target.sourceIn + localOffset * (target.speed || 1),
        0,
        target.sourceDuration
      );
      let createdId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const freezeClip: TimelineClip = {
            ...JSON.parse(JSON.stringify(target)),
            id: uid('freeze'),
            name: `${target.name} (Freeze)`,
            sourceIn: frozenSourceIn,
            duration: snapToFrame(freezeDur, p.fps),
            speed: 1,
            reversed: false,
            freezeFrame: true,
            audio: { ...createDefaultAudioSettings(), muted: true },
          };
          createdId = freezeClip.id;

          if (target.lane === 0) {
            const primaries = p.clips
              .filter((c) => c.lane === 0)
              .sort((a, b) => a.startTime - b.startTime);
            const others = p.clips.filter((c) => c.lane !== 0);
            const rebuilt: TimelineClip[] = [];
            for (const c of primaries) {
              if (c.id !== target.id) {
                rebuilt.push(c);
                continue;
              }
              if (localOffset > 0.08 && localOffset < c.duration - 0.08) {
                const leftDur = snapToFrame(localOffset, p.fps);
                const rightDur = snapToFrame(c.duration - leftDur, p.fps);
                rebuilt.push(
                  { ...c, duration: leftDur },
                  freezeClip,
                  {
                    ...c,
                    id: uid('clip'),
                    startTime: c.startTime + leftDur + freezeClip.duration,
                    sourceIn: c.sourceIn + leftDur * (c.speed || 1),
                    duration: rightDur,
                  }
                );
              } else if (localOffset <= 0.08) {
                rebuilt.push(freezeClip, c);
              } else {
                rebuilt.push(c, freezeClip);
              }
            }
            let cursor = 0;
            const ordered = rebuilt.map((c) => {
              const out = { ...c, startTime: cursor };
              cursor += c.duration;
              return out;
            });
            return { ...p, clips: [...ordered, ...others] };
          }

          const lane = findFreeLane(p, t, freezeClip.duration, 1);
          const anchor = findPrimaryUnderTime(p, t);
          freezeClip.lane = lane;
          freezeClip.startTime = snapToFrame(t, p.fps);
          freezeClip.anchorClipId = anchor?.id;
          freezeClip.anchorOffset = anchor ? snapToFrame(t - anchor.startTime, p.fps) : 0;
          return { ...p, clips: [...p.clips, freezeClip] };
        },
        true,
        'Insert Freeze Frame'
      );

      return { ...next, selectedClipIds: createdId ? [createdId] : state.selectedClipIds };
    }

    case 'INSERT_HOLD_SEGMENT': {
      const proj = getActiveProject(state);
      const t = state.playhead;
      const target =
        (action.clipId ? proj.clips.find((c) => c.id === action.clipId) : null) ||
        proj.clips.find(
          (c) =>
            state.selectedClipIds.includes(c.id) &&
            t > c.startTime + 0.08 &&
            t < c.startTime + c.duration - 0.08
        ) ||
        proj.clips.find(
          (c) => c.lane === 0 && t > c.startTime + 0.08 && t < c.startTime + c.duration - 0.08
        );
      if (!target || isLaneLocked(proj, target.lane)) return state;

      const holdDur = Math.max(0.2, action.duration ?? 2.0);
      const localOffset = clamp(t - target.startTime, 0.08, target.duration - 0.08);
      const holdSourceIn = clamp(
        target.sourceIn + localOffset * (target.speed || 1),
        0,
        target.sourceDuration
      );
      let holdId = '';

      const next = updateProjectWithHistory(
        state,
        (p) => {
          const leftDur = snapToFrame(localOffset, p.fps);
          const rightDur = snapToFrame(target.duration - leftDur, p.fps);
          const holdClip: TimelineClip = {
            ...JSON.parse(JSON.stringify(target)),
            id: uid('hold'),
            name: `${target.name} (Hold)`,
            sourceIn: holdSourceIn,
            duration: snapToFrame(holdDur, p.fps),
            speed: 1,
            reversed: false,
            freezeFrame: true,
            audio: { ...createDefaultAudioSettings(), muted: true },
          };
          holdId = holdClip.id;

          const leftClip: TimelineClip = { ...target, duration: leftDur };
          const rightClip: TimelineClip = {
            ...target,
            id: uid('clip'),
            startTime: snapToFrame(target.startTime + leftDur + holdClip.duration, p.fps),
            sourceIn: target.sourceIn + leftDur * (target.speed || 1),
            duration: rightDur,
          };

          if (target.lane === 0) {
            const primaries = p.clips
              .filter((c) => c.lane === 0)
              .sort((a, b) => a.startTime - b.startTime)
              .flatMap((c) => (c.id === target.id ? [leftClip, holdClip, rightClip] : [c]));
            const others = p.clips.filter((c) => c.lane !== 0);
            let cursor = 0;
            const ordered = primaries.map((c) => {
              const out = { ...c, startTime: cursor };
              cursor += c.duration;
              return out;
            });
            return { ...p, clips: [...ordered, ...others] };
          }

          holdClip.startTime = snapToFrame(target.startTime + leftDur, p.fps);
          return {
            ...p,
            clips: p.clips.flatMap((c) =>
              c.id === target.id ? [leftClip, holdClip, rightClip] : [c]
            ),
          };
        },
        true,
        'Insert Hold Segment'
      );

      return { ...next, selectedClipIds: holdId ? [holdId] : state.selectedClipIds };
    }

    case 'PLAY_AROUND_EDIT': {
      const center = action.aroundTime ?? state.playhead;
      const preRoll = Math.max(0, state.settings.preRollSeconds ?? 2);
      return {
        ...state,
        playhead: Math.max(0, center - preRoll),
        isPlaying: true,
        playbackRate: 1,
      };
    }

    case 'SET_EDIT_INSERT_MODE': {
      const normalized = normalizeEditInsertMode(action.mode);
      return {
        ...state,
        editInsertMode: normalized,
        settings: { ...state.settings, defaultEditMode: normalized },
      };
    }

    case 'UPDATE_ASSET_META': {
      return {
        ...state,
        assets: state.assets.map((a) =>
          a.id === action.assetId ? { ...a, ...action.patch } : a
        ),
      };
    }

    case 'NUDGE_CLIPS': {
      const proj = getActiveProject(state);
      const targetIds = new Set(
        action.clipIds && action.clipIds.length > 0 ? action.clipIds : state.selectedClipIds
      );
      if (targetIds.size === 0) return state;

      const defaultFrames = state.settings.nudgeFrames || 1;
      const frameDelta =
        action.frames !== undefined
          ? action.frames
          : action.direction === 'left'
            ? -defaultFrames
            : defaultFrames;
      if (frameDelta === 0) return state;

      const deltaSec = frameDelta / (proj.fps || 30);

      return updateProjectWithHistory(
        state,
        (p) => {
          const updatedClips = p.clips.map((c) => {
            if (!targetIds.has(c.id)) return c;
            if (isLaneLocked(p, c.lane)) return c;
            if (c.lane !== 0) {
              const nextStart = Math.max(0, snapToFrame(c.startTime + deltaSec, p.fps));
              const anchor = findPrimaryUnderTime(p, nextStart);
              return {
                ...c,
                startTime: nextStart,
                anchorClipId: anchor?.id,
                anchorOffset: anchor ? snapToFrame(nextStart - anchor.startTime, p.fps) : 0,
              };
            }
            return c;
          });
          return { ...p, clips: updatedClips };
        },
        true,
        `Nudge Clips (${frameDelta > 0 ? '+' : ''}${frameDelta}f)`
      );
    }

    case 'SAVE_SNAPSHOT': {
      const proj = getActiveProject(state);
      const existing = getProjectSnapshots(proj.id);
      const snapshot: ProjectSnapshot = {
        id: uid('snap'),
        name: action.name.trim() || `Snapshot ${existing.length + 1}`,
        timestamp: Date.now(),
        project: JSON.parse(JSON.stringify(proj)),
      };
      saveProjectSnapshots(proj.id, [snapshot, ...existing].slice(0, 30));
      return state;
    }

    case 'RESTORE_SNAPSHOT': {
      const proj = getActiveProject(state);
      const existing = getProjectSnapshots(proj.id);
      const found = existing.find((s) => s.id === action.snapshotId);
      if (!found) return state;
      return updateProjectWithHistory(
        state,
        () => JSON.parse(JSON.stringify(found.project)) as FcpProject,
        true,
        `Restore Snapshot: ${found.name}`
      );
    }

    case 'DELETE_SNAPSHOT': {
      const proj = getActiveProject(state);
      const existing = getProjectSnapshots(proj.id);
      saveProjectSnapshots(
        proj.id,
        existing.filter((s) => s.id !== action.snapshotId)
      );
      return state;
    }

    case 'RESET_DEMO_PROJECT': {
      try {
        localStorage.removeItem(AUTOSAVE_KEY);
      } catch {
        // ignore
      }
      const fresh = createInitialState();
      return {
        ...fresh,
        settings: state.settings,
        editInsertMode: state.settings.defaultEditMode,
      };
    }

    default:
      return state;
  }
}

interface EditorContextValue {
  state: EditorState;
  dispatch: React.Dispatch<EditorAction>;
  activeProject: FcpProject;
  selectedClip: TimelineClip | null;
  selectedAsset: MediaAsset | null;
}

const EditorContext = createContext<EditorContextValue | null>(null);

const AUTOSAVE_KEY = 'action_autosave_projects_v1';
const AUTOSAVE_ASSETS_KEY = 'action_autosave_assets_v1';
const SETTINGS_KEY = 'action_editor_settings_v1';

export const EditorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(editorReducer, undefined, () => {
    const base = createInitialState();
    let settings = base.settings;
    try {
      const sRaw = localStorage.getItem(SETTINGS_KEY);
      if (sRaw) {
        settings = { ...settings, ...(JSON.parse(sRaw) as Partial<EditorSettings>) };
      }
    } catch {
      // ignore
    }

    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { projects?: FcpProject[]; activeProjectId?: string };
        if (Array.isArray(saved.projects) && saved.projects.length > 0) {
          const normalized = saved.projects.map((p) =>
            recomputeMagneticTimeline({
              ...p,
              clips: p.clips.map((c) => ({
                ...c,
                speed: c.speed ?? 1,
                reversed: c.reversed ?? false,
              })),
            })
          );
          return {
            ...base,
            settings,
            editInsertMode: settings.defaultEditMode,
            projects: normalized,
            activeProjectId:
              saved.activeProjectId && normalized.some((p) => p.id === saved.activeProjectId)
                ? saved.activeProjectId
                : normalized[0].id,
          };
        }
      }
    } catch {
      // ignore corrupted autosave
    }
    return { ...base, settings, editInsertMode: settings.defaultEditMode };
  });

  // Hydrate persisted imported media assets from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = localStorage.getItem(AUTOSAVE_ASSETS_KEY);
        if (!raw) return;
        const savedAssets = JSON.parse(raw) as MediaAsset[];
        if (!Array.isArray(savedAssets) || savedAssets.length === 0) return;
        const hydrated: MediaAsset[] = [];
        for (const asset of savedAssets) {
          if (!asset.persisted) continue;
          const blob = await loadMediaBlob(asset.id);
          if (blob) {
            hydrated.push({
              ...asset,
              srcUrl: URL.createObjectURL(blob),
            });
          }
        }
        if (!cancelled && hydrated.length > 0) {
          dispatch({ type: 'HYDRATE_PERSISTED_ASSETS', assets: hydrated });
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist imported asset metadata whenever assets change
  useEffect(() => {
    const persistedOnly = state.assets
      .filter((a) => a.persisted)
      .map((a) => ({ ...a, srcUrl: undefined }));
    if (persistedOnly.length === 0) return;
    try {
      localStorage.setItem(AUTOSAVE_ASSETS_KEY, JSON.stringify(persistedOnly));
    } catch {
      // ignore storage quota
    }
  }, [state.assets]);

  // Sync Material You theme, UI density, color working space, live audio monitoring & persist settings
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    document.documentElement.setAttribute('data-density', state.settings.uiDensity);
    document.documentElement.setAttribute('data-colorspace', state.settings.colorSpace);
    audioEngine.setMonitoringOptions({
      monitorDim: state.settings.monitorDimEnabled,
      monitorMono: state.settings.monitoringMode === 'mono',
    });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch {
      // ignore
    }
  }, [state.settings]);

  // Auto-save whenever projects change, honoring autoSaveEnabled & autoSaveIntervalSec
  useEffect(() => {
    if (!state.settings.autoSaveEnabled) return;
    const delayMs = Math.max(500, (state.settings.autoSaveIntervalSec || 2) * 1000);
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          AUTOSAVE_KEY,
          JSON.stringify({ projects: state.projects, activeProjectId: state.activeProjectId })
        );
      } catch {
        // ignore storage quota
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    state.projects,
    state.activeProjectId,
    state.settings.autoSaveEnabled,
    state.settings.autoSaveIntervalSec,
  ]);

  const activeProject = useMemo(
    () => state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0],
    [state.projects, state.activeProjectId]
  );

  const selectedClip = useMemo(() => {
    if (state.selectedClipIds.length === 0) return null;
    return activeProject.clips.find((c) => c.id === state.selectedClipIds[0]) || null;
  }, [activeProject.clips, state.selectedClipIds]);

  const selectedAsset = useMemo(
    () => state.assets.find((a) => a.id === state.selectedAssetId) || null,
    [state.assets, state.selectedAssetId]
  );

  const value = useMemo(
    () => ({ state, dispatch, activeProject, selectedClip, selectedAsset }),
    [state, activeProject, selectedClip, selectedAsset]
  );

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
};

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used inside EditorProvider');
  return ctx;
}
