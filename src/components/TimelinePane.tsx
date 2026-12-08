import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRightToLine,
  Bookmark,
  ChevronDown,
  Columns2,
  CornerRightUp,
  Gauge,
  Hand,
  Headphones,
  Layers,
  ListTree,
  Lock,
  Magnet,
  MousePointer2,
  MoveHorizontal,
  ScanLine,
  Scissors,
  Search,
  Sparkles,
  SquareSplitHorizontal,
  Subtitles,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { WaveformCanvas } from './WaveformCanvas';
import { ProSlider } from './ProSlider';
import { PresetPreviewThumb } from './PresetPreviewThumb';
import {
  EFFECT_CATEGORIES,
  EFFECTS_CATALOG,
  TRANSITION_CATEGORIES,
  TRANSITIONS_CATALOG,
} from '../utils/catalog';
import { importLocalFile } from '../utils/demoMedia';
import { getProjectDuration } from '../engine/exporter';
import { transcribeTimelineToCaptions, type TranscribeProgress } from '../engine/transcriber';
import { parseSrt, serializeSrt } from '../utils/srt';
import { clamp, formatTimecode } from '../utils/timecode';
import type {
  ClipRole,
  KeyframeEasing,
  LaneState,
  TimelineClip,
  TimelineTool,
} from '../types/editor';

const HEADER_W = 0;
const CAPTIONS_LANE_KEY = 999;

const TOOLS: { id: TimelineTool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'A', icon: <MousePointer2 size={12} /> },
  { id: 'trim', label: 'Trim', key: 'T', icon: <MoveHorizontal size={12} /> },
  { id: 'position', label: 'Position', key: 'P', icon: <ArrowDownToLine size={12} /> },
  { id: 'range', label: 'Range Selection', key: 'R', icon: <ScanLine size={12} /> },
  { id: 'blade', label: 'Blade', key: 'B', icon: <Scissors size={12} /> },
  { id: 'zoom', label: 'Zoom', key: 'Z', icon: <ZoomIn size={12} /> },
  { id: 'hand', label: 'Hand', key: 'H', icon: <Hand size={12} /> },
];

const ROLE_META: Record<ClipRole, { label: string; short: string; color: string; bg: string }> = {
  dialogue: { label: 'Dialogue', short: 'DLG', color: '#60a5fa', bg: 'rgba(59, 130, 246, 0.28)' },
  music: { label: 'Music', short: 'MUS', color: '#4ade80', bg: 'rgba(34, 197, 94, 0.28)' },
  effects: { label: 'SFX', short: 'SFX', color: '#2dd4bf', bg: 'rgba(20, 184, 166, 0.28)' },
  video: { label: 'Video', short: 'VID', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.28)' },
  titles: { label: 'Titles', short: 'TTL', color: '#a78bfa', bg: 'rgba(139, 92, 246, 0.28)' },
};

const ALL_ROLES: ClipRole[] = ['video', 'dialogue', 'music', 'effects', 'titles'];

function getEffectiveRole(clip: TimelineClip): ClipRole {
  if (clip.role) return clip.role;
  if (clip.kind === 'audio') return 'music';
  if (clip.kind === 'title') return 'titles';
  return 'video';
}

type ExtendedLaneState = LaneState & { syncLocked?: boolean };

interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const TimelinePane: React.FC = () => {
  const { state, dispatch, activeProject, selectedAsset, selectedClip } = useEditor();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [indexTab, setIndexTab] = useState<'clips' | 'tags' | 'roles'>('clips');
  const [indexSearch, setIndexSearch] = useState('');

  const [dragHoverClipId, setDragHoverClipId] = useState<string | null>(null);
  const [isTimelineDragOver, setIsTimelineDragOver] = useState(false);
  const [draggingPrimaryId, setDraggingPrimaryId] = useState<string | null>(null);
  const [magneticInsertTime, setMagneticInsertTime] = useState<number | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);

  const [retimeMenuOpen, setRetimeMenuOpen] = useState(false);
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [captionsMenuOpen, setCaptionsMenuOpen] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState<TranscribeProgress | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clip: TimelineClip } | null>(null);
  const [viewportW, setViewportW] = useState<number>(1600);

  // Effects & Transitions Drawer search & category filters
  const [drawerSearch, setDrawerSearch] = useState('');
  const [drawerCategory, setDrawerCategory] = useState<string>('All');

  // Reset category pill when switching Effects <-> Transitions tab
  useEffect(() => {
    setDrawerCategory('All');
  }, [state.effectsDrawerTab]);

  // Auto-dismiss timeline toolbar popovers on outside pointerdown or Escape
  useEffect(() => {
    if (!toolMenuOpen && !retimeMenuOpen && !captionsMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setToolMenuOpen(false);
        setRetimeMenuOpen(false);
        setCaptionsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolMenuOpen(false);
        setRetimeMenuOpen(false);
        setCaptionsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toolMenuOpen, retimeMenuOpen, captionsMenuOpen]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => setViewportW(Math.max(600, el.clientWidth - HEADER_W));
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeToolDef = TOOLS.find((t) => t.id === state.activeTool) || TOOLS[0];

  const pxPerSec = state.timelineZoom;
  const clipH = state.clipHeight;
  const connectedH = Math.max(40, Math.round(clipH * 0.74));
  const laneGap = 12;

  const projectDuration = getProjectDuration(activeProject);
  const minVisibleSec = Math.ceil(viewportW / Math.max(10, pxPerSec)) + 2;
  const totalSeconds = Math.max(30, Math.ceil(projectDuration + 12), minVisibleSec);
  const timelineWidth = Math.max(viewportW, Math.round(totalSeconds * pxPerSec));

  const primaryClips = useMemo(
    () => activeProject.clips.filter((c) => c.lane === 0).sort((a, b) => a.startTime - b.startTime),
    [activeProject.clips]
  );

  const maxPositiveLane = useMemo(
    () => Math.max(1, ...activeProject.clips.filter((c) => c.lane > 0).map((c) => c.lane)),
    [activeProject.clips]
  );
  const maxNegativeLane = useMemo(
    () => Math.max(1, ...activeProject.clips.filter((c) => c.lane < 0).map((c) => Math.abs(c.lane))),
    [activeProject.clips]
  );

  const hasCaptions = (activeProject.captions?.length ?? 0) > 0;
  const captionsBandH = hasCaptions ? 34 : 0;

  const primaryTop = 14 + captionsBandH + maxPositiveLane * (connectedH + laneGap);
  const totalHeight = primaryTop + clipH + 26 + maxNegativeLane * (connectedH + laneGap) + 40;

  const getLaneTop = (lane: number) => {
    if (lane === 0) return primaryTop;
    if (lane > 0) return primaryTop - lane * (connectedH + laneGap);
    return primaryTop + clipH + 16 + (Math.abs(lane) - 1) * (connectedH + laneGap);
  };

  const getLaneHeight = (lane: number) => (lane === 0 ? clipH : connectedH);

  // Visible lane descriptor list for sticky 148px track headers
  const visibleLanes = useMemo(() => {
    const list: { lane: number; label: string; top: number; height: number; isVideo: boolean; isCaption?: boolean; dotColor: string }[] = [];
    if (hasCaptions) {
      list.push({
        lane: CAPTIONS_LANE_KEY,
        label: 'Captions',
        top: 6,
        height: 26,
        isVideo: true,
        isCaption: true,
        dotColor: '#fbbc05',
      });
    }
    for (let l = maxPositiveLane; l >= 1; l--) {
      const laneClips = activeProject.clips.filter((c) => c.lane === l);
      const hasTitle = laneClips.some((c) => c.kind === 'title');
      list.push({
        lane: l,
        label: `V${l + 1}`,
        top: getLaneTop(l),
        height: connectedH,
        isVideo: true,
        dotColor: hasTitle ? '#c084fc' : '#60a5fa',
      });
    }
    list.push({
      lane: 0,
      label: 'V1 Primary',
      top: primaryTop,
      height: clipH,
      isVideo: true,
      dotColor: '#3b82f6',
    });
    for (let l = 1; l <= maxNegativeLane; l++) {
      const negLane = -l;
      const laneClips = activeProject.clips.filter((c) => c.lane === negLane);
      const firstRole = laneClips[0] ? getEffectiveRole(laneClips[0]) : 'music';
      list.push({
        lane: negLane,
        label: `A${l}`,
        top: getLaneTop(negLane),
        height: connectedH,
        isVideo: false,
        dotColor: ROLE_META[firstRole]?.color || '#4ade80',
      });
    }
    return list;
  }, [hasCaptions, maxPositiveLane, maxNegativeLane, primaryTop, clipH, connectedH, activeProject.clips]);

  // Playhead Auto-Scroll during playback
  useEffect(() => {
    if (!state.isPlaying) return;
    const mode = state.settings.timelineAutoScroll || 'page';
    if (mode === 'off') return;
    const el = scrollRef.current;
    if (!el) return;

    const visibleW = Math.max(100, el.clientWidth - HEADER_W);
    const playheadPx = state.playhead * pxPerSec;

    if (mode === 'smooth') {
      const target = Math.max(0, playheadPx - visibleW * 0.5);
      if (Math.abs(el.scrollLeft - target) > 4) {
        el.scrollLeft = target;
      }
    } else if (mode === 'page') {
      const rightEdge = el.scrollLeft + visibleW - 24;
      const leftEdge = el.scrollLeft + 12;
      if (playheadPx > rightEdge) {
        el.scrollLeft = Math.max(0, playheadPx - 48);
      } else if (playheadPx < leftEdge && el.scrollLeft > 0) {
        el.scrollLeft = Math.max(0, playheadPx - visibleW + 48);
      }
    }
  }, [state.playhead, state.isPlaying, state.settings.timelineAutoScroll, pxPerSec]);

  // Magnetic snap points (playhead + all clip edges + markers)
  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, state.playhead]);
    activeProject.clips.forEach((c) => {
      pts.add(c.startTime);
      pts.add(c.startTime + c.duration);
    });
    activeProject.markers.forEach((m) => pts.add(m.time));
    return Array.from(pts);
  }, [activeProject.clips, activeProject.markers, state.playhead]);

  const snapThresholdSec = Math.max(1, state.settings.snapThresholdPx ?? 10) / Math.max(10, pxPerSec);

  const findSnapMatch = (rawTime: number, excludeTimes?: number[]): { time: number; snappedTo: number | null } => {
    const safeRaw = Math.max(0, rawTime);
    if (!state.snappingEnabled) return { time: safeRaw, snappedTo: null };
    let bestDist = snapThresholdSec;
    let bestPt: number | null = null;
    for (const pt of snapPoints) {
      if (excludeTimes && excludeTimes.some((ex) => Math.abs(ex - pt) < 0.002)) continue;
      const d = Math.abs(pt - safeRaw);
      if (d <= bestDist) {
        bestDist = d;
        bestPt = pt;
      }
    }
    if (bestPt !== null) return { time: bestPt, snappedTo: bestPt };
    return { time: safeRaw, snappedTo: null };
  };

  const snapTime = (rawTime: number): number => findSnapMatch(rawTime).time;

  // Accurate clientX -> timeline seconds using canvasRef (immune to sticky header & resize)
  const clientXToTime = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      return Math.max(0, (clientX - rect.left) / pxPerSec);
    }
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - HEADER_W;
    return Math.max(0, x / pxPerSec);
  };

  // Through-edit seams detection: adjacent clips on same lane sharing assetId & continuous source timecode
  const throughEditSeams = useMemo(() => {
    const seams: { leftClip: TimelineClip; rightClip: TimelineClip; time: number; lane: number }[] = [];
    const byLane = new Map<number, TimelineClip[]>();
    for (const c of activeProject.clips) {
      if (c.kind === 'gap') continue;
      const arr = byLane.get(c.lane) || [];
      arr.push(c);
      byLane.set(c.lane, arr);
    }
    byLane.forEach((clips, lane) => {
      const sorted = clips.slice().sort((a, b) => a.startTime - b.startTime);
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (a.assetId !== b.assetId) continue;
        const gap = Math.abs(a.startTime + a.duration - b.startTime);
        if (gap > 0.04) continue;
        const expectedSrcIn = a.sourceIn + a.duration * (a.speed || 1);
        if (Math.abs(expectedSrcIn - b.sourceIn) < 0.09) {
          seams.push({ leftClip: a, rightClip: b, time: b.startTime, lane });
        }
      }
    });
    return seams;
  }, [activeProject.clips]);

  // Ruler scrubbing
  const handleRulerMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const seek = (cx: number) => {
      const match = findSnapMatch(clientXToTime(cx));
      setSnapGuideTime(match.snappedTo);
      dispatch({ type: 'SET_PLAYHEAD', time: match.time });
    };
    seek(e.clientX);
    const onMove = (ev: MouseEvent) => seek(ev.clientX);
    const onUp = () => {
      setSnapGuideTime(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Timeline skimming
  const handleTimelineMouseMove = (e: React.MouseEvent) => {
    if (!state.skimmingEnabled) return;
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      if (e.clientX < rect.left) return;
    }
    const t = clientXToTime(e.clientX);
    dispatch({ type: 'SET_SKIMMER', source: 'timeline', time: t });
  };

  const handleTimelineMouseLeave = () => {
    if (state.skimmerSource === 'timeline') {
      dispatch({ type: 'SET_SKIMMER', source: 'none', time: 0 });
    }
  };

  // Clip edge trim (or Roll Edit when Trim Tool 'T' is active on a cut between adjacent primary clips)
  const startTrimDrag = (e: React.MouseEvent, clip: TimelineClip, edge: 'left' | 'right') => {
    e.stopPropagation();
    e.preventDefault();
    if (activeProject.lanes?.[clip.lane]?.locked) return;

    dispatch({ type: 'PUSH_HISTORY' });
    let prevX = e.clientX;
    let accumEdgeTime = edge === 'left' ? clip.startTime : clip.startTime + clip.duration;
    const isRollMode = state.activeTool === 'trim' && clip.lane === 0;
    const pIdx = isRollMode ? primaryClips.findIndex((c) => c.id === clip.id) : -1;
    const adjacentClip =
      isRollMode && pIdx !== -1
        ? edge === 'right'
          ? primaryClips[pIdx + 1]
          : primaryClips[pIdx - 1]
        : undefined;

    const excludeOwn = [accumEdgeTime];

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - prevX;
      let dt = dx / pxPerSec;
      const rawNextEdge = accumEdgeTime + dt;
      const snap = findSnapMatch(rawNextEdge, excludeOwn);
      if (snap.snappedTo !== null) {
        dt = snap.snappedTo - accumEdgeTime;
        setSnapGuideTime(snap.snappedTo);
      } else {
        setSnapGuideTime(null);
      }

      if (Math.abs(dt) >= 1 / activeProject.fps) {
        if (isRollMode && adjacentClip) {
          dispatch({
            type: 'ROLL_EDIT',
            leftClipId: edge === 'right' ? clip.id : adjacentClip.id,
            rightClipId: edge === 'right' ? adjacentClip.id : clip.id,
            deltaSec: dt,
          });
        } else {
          dispatch({ type: 'TRIM_CLIP', clipId: clip.id, edge, deltaSeconds: dt });
        }
        accumEdgeTime += dt;
        prevX = ev.clientX;
      }
    };
    const onUp = () => {
      setSnapGuideTime(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // On-Device Whisper AI Auto-Transcribe handler
  const handleAutoTranscribe = async () => {
    setCaptionsMenuOpen(false);
    setTranscribeError(null);
    setTranscribeProgress({ stage: 'preparing', progress: 0.05, message: 'Preparing audio…' });
    try {
      const cues = await transcribeTimelineToCaptions(
        activeProject,
        state.assets,
        (p) => setTranscribeProgress(p),
        undefined,
        state.settings.whisperModel || 'base'
      );
      if (cues.length > 0) {
        dispatch({ type: 'IMPORT_CAPTIONS', cues, replace: false });
      }
      setTimeout(() => setTranscribeProgress(null), 2600);
    } catch (err) {
      setTranscribeProgress(null);
      setTranscribeError(err instanceof Error ? err.message : 'Transcription failed');
      setTimeout(() => setTranscribeError(null), 5000);
    }
  };

  const handleExportSrt = () => {
    setCaptionsMenuOpen(false);
    const cues = activeProject.captions || [];
    if (cues.length === 0) return;
    const srtText = serializeSrt(cues);
    const blob = new Blob([srtText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'captions'}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Direct on-clip Audio Volume Bar drag (or Option/Alt-click to insert volume keyframe)
  const startVolumeDrag = (
    e: React.MouseEvent,
    clip: TimelineClip,
    stripHeight: number,
    clipWidthPx: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (activeProject.lanes?.[clip.lane]?.locked) return;

    if (e.altKey) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = clamp(e.clientX - rect.left, 0, Math.max(1, clipWidthPx));
      const relY = clamp(e.clientY - rect.top, 0, Math.max(1, stripHeight));
      const localTime = clamp((relX / Math.max(1, clipWidthPx)) * clip.duration, 0, clip.duration);
      const db = clamp(Math.round(((1 - relY / Math.max(1, stripHeight)) * 72 - 60) * 2) / 2, -60, 12);
      dispatch({ type: 'ADD_AUDIO_KEYFRAME', clipId: clip.id, localTime, value: db });
      return;
    }

    dispatch({ type: 'PUSH_HISTORY' });
    const startY = e.clientY;
    const startDb = clip.audio.volumeDb;
    const onMove = (ev: MouseEvent) => {
      const dy = startY - ev.clientY;
      const nextDb = clamp(Math.round((startDb + dy * 0.45) * 2) / 2, -60, 12);
      dispatch({ type: 'UPDATE_CLIP_AUDIO', clipId: clip.id, patch: { volumeDb: nextDb } });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Direct on-clip Audio Volume Keyframe Diamond drag
  const startAudioKeyframeDrag = (
    e: React.MouseEvent,
    clip: TimelineClip,
    kfIndex: number,
    origTime: number,
    origDb: number,
    stripHeight: number
  ) => {
    if (e.button === 2) return;
    e.stopPropagation();
    e.preventDefault();
    if (activeProject.lanes?.[clip.lane]?.locked) return;

    dispatch({ type: 'PUSH_HISTORY', label: 'Move Audio Keyframe' });
    const startX = e.clientX;
    const startY = e.clientY;
    const dbPerPx = 72 / Math.max(14, stripHeight);

    const onMove = (ev: MouseEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      const dDb = (startY - ev.clientY) * dbPerPx;
      const nextTime = clamp(origTime + dt, 0, clip.duration);
      const nextDb = clamp(Math.round((origDb + dDb) * 2) / 2, -60, 12);
      dispatch({
        type: 'UPDATE_AUDIO_KEYFRAME',
        clipId: clip.id,
        index: kfIndex,
        patch: { time: nextTime, value: nextDb },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Direct on-clip Fade In / Fade Out corner handle drag
  const startFadeDrag = (e: React.MouseEvent, clip: TimelineClip, edge: 'in' | 'out') => {
    e.stopPropagation();
    e.preventDefault();
    if (activeProject.lanes?.[clip.lane]?.locked) return;

    dispatch({ type: 'PUSH_HISTORY' });
    const startX = e.clientX;
    const origFade = edge === 'in' ? clip.audio.fadeIn : clip.audio.fadeOut;
    const maxFade = Math.min(5, clip.duration / 2);
    const onMove = (ev: MouseEvent) => {
      const dx = edge === 'in' ? ev.clientX - startX : startX - ev.clientX;
      const nextFade = clamp(Math.round((origFade + dx / pxPerSec) * 10) / 10, 0, maxFade);
      dispatch({
        type: 'UPDATE_CLIP_AUDIO',
        clipId: clip.id,
        patch: edge === 'in' ? { fadeIn: nextFade } : { fadeOut: nextFade },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Timeline background click, Range Selection (R tool), Hand (H tool), or Marquee Lasso Multi-Selection
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;

    if (state.activeTool === 'hand') {
      const el = scrollRef.current;
      if (!el) return;
      const startX = e.clientX;
      const startScroll = el.scrollLeft;
      const onMove = (ev: MouseEvent) => {
        el.scrollLeft = startScroll - (ev.clientX - startX);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (state.activeTool === 'range') {
      const anchorT = snapTime(clientXToTime(e.clientX));
      dispatch({ type: 'SET_TIMELINE_RANGE', range: { start: anchorT, end: anchorT } });
      const onMove = (ev: MouseEvent) => {
        const match = findSnapMatch(clientXToTime(ev.clientX));
        setSnapGuideTime(match.snappedTo);
        dispatch({
          type: 'SET_TIMELINE_RANGE',
          range: { start: Math.min(anchorT, match.time), end: Math.max(anchorT, match.time) },
        });
      };
      const onUp = () => {
        setSnapGuideTime(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Pure-math Marquee Lasso Multi-Selection on empty timeline canvas
    const canvas = canvasRef.current;
    if (!canvas) return;
    const startRect = canvas.getBoundingClientRect();
    const startX = e.clientX - startRect.left;
    const startY = e.clientY - startRect.top;
    const additive = e.shiftKey;
    const baseSelection = additive ? state.selectedClipIds : [];
    let isDraggingMarquee = false;

    const onMove = (ev: MouseEvent) => {
      const curRect = canvas.getBoundingClientRect();
      const curX = clamp(ev.clientX - curRect.left, 0, timelineWidth);
      const curY = clamp(ev.clientY - curRect.top, 0, totalHeight);
      if (!isDraggingMarquee && Math.hypot(curX - startX, curY - startY) < 4) return;
      isDraggingMarquee = true;

      setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });

      const minX = Math.min(startX, curX);
      const maxX = Math.max(startX, curX);
      const minY = Math.min(startY, curY);
      const maxY = Math.max(startY, curY);

      const hitIds: string[] = [];
      for (const c of activeProject.clips) {
        const cLeft = c.startTime * pxPerSec;
        const cRight = cLeft + Math.max(18, c.duration * pxPerSec);
        const cTop = getLaneTop(c.lane);
        const cBottom = cTop + getLaneHeight(c.lane);
        if (cLeft <= maxX && cRight >= minX && cTop <= maxY && cBottom >= minY) {
          hitIds.push(c.id);
        }
      }
      const nextIds = additive ? Array.from(new Set([...baseSelection, ...hitIds])) : hitIds;
      dispatch({ type: 'SELECT_CLIPS', clipIds: nextIds });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setMarquee(null);
      if (!isDraggingMarquee) {
        dispatch({ type: 'SELECT_CLIPS', clipIds: [] });
        dispatch({ type: 'SELECT_TRANSITION', transitionId: null });
        dispatch({ type: 'SET_TIMELINE_RANGE', range: null });
        dispatch({ type: 'SET_PLAYHEAD', time: snapTime(clientXToTime(ev.clientX)) });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Clip click / blade / range / magnetic drag move
  const handleClipMouseDown = (e: React.MouseEvent, clip: TimelineClip) => {
    if (state.activeTool === 'range' || state.activeTool === 'hand') {
      handleCanvasMouseDown(e);
      return;
    }

    e.stopPropagation();
    const clickTime = clientXToTime(e.clientX);

    if (state.activeTool === 'blade') {
      if (activeProject.lanes?.[clip.lane]?.locked) return;
      dispatch({ type: 'BLADE_AT', time: snapTime(clickTime), clipId: clip.id });
      return;
    }

    if (state.activeTool === 'zoom') {
      dispatch({
        type: 'SET_ZOOM',
        zoom: e.altKey ? state.timelineZoom / 1.35 : state.timelineZoom * 1.35,
      });
      return;
    }

    // Select clip
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      const next = state.selectedClipIds.includes(clip.id)
        ? state.selectedClipIds.filter((id) => id !== clip.id)
        : [...state.selectedClipIds, clip.id];
      dispatch({ type: 'SELECT_CLIPS', clipIds: next });
    } else {
      dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
    }

    if (activeProject.lanes?.[clip.lane]?.locked) return;

    const startX = e.clientX;
    const origStart = clip.startTime;
    const excludeOwn = [clip.startTime, clip.startTime + clip.duration];
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) {
        moved = true;
        if (clip.lane !== 0) {
          dispatch({ type: 'PUSH_HISTORY' });
        } else {
          setDraggingPrimaryId(clip.id);
        }
      }

      if (clip.lane !== 0) {
        const rawStart = Math.max(0, origStart + dx / pxPerSec);
        const startSnap = findSnapMatch(rawStart, excludeOwn);
        const endSnap = findSnapMatch(rawStart + clip.duration, excludeOwn);
        let nextStart = rawStart;
        if (startSnap.snappedTo !== null) {
          nextStart = startSnap.snappedTo;
          setSnapGuideTime(startSnap.snappedTo);
        } else if (endSnap.snappedTo !== null) {
          nextStart = Math.max(0, endSnap.snappedTo - clip.duration);
          setSnapGuideTime(endSnap.snappedTo);
        } else {
          setSnapGuideTime(null);
        }
        dispatch({ type: 'MOVE_CONNECTED_CLIP', clipId: clip.id, newStartTime: nextStart });
      } else {
        // Compute live magnetic insertion beam position!
        const dropTime = clientXToTime(ev.clientX);
        let beamTime = primaryClips.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
        for (let i = 0; i < primaryClips.length; i++) {
          const mid = primaryClips[i].startTime + primaryClips[i].duration / 2;
          if (dropTime < mid) {
            beamTime = primaryClips[i].startTime;
            break;
          }
        }
        setMagneticInsertTime(beamTime);
        setSnapGuideTime(beamTime);
      }
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraggingPrimaryId(null);
      setMagneticInsertTime(null);
      setSnapGuideTime(null);

      if (moved && clip.lane === 0) {
        const dropTime = clientXToTime(ev.clientX);
        let targetIdx = primaryClips.length - 1;
        for (let i = 0; i < primaryClips.length; i++) {
          const mid = primaryClips[i].startTime + primaryClips[i].duration / 2;
          if (dropTime < mid) {
            targetIdx = i;
            break;
          }
        }
        dispatch({ type: 'REORDER_PRIMARY_CLIP', clipId: clip.id, targetIndex: targetIdx });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Drag & Drop from Browser, Titles/Effects/Transitions Drawers, or OS Files
  const handleTimelineDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsTimelineDragOver(false);
    const dropTime = snapTime(clientXToTime(e.clientX));

    // 1. Direct OS / Finder / Explorer file drop onto Timeline
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const imported = [];
      for (const file of Array.from(e.dataTransfer.files)) {
        try {
          const asset = await importLocalFile(file, state.activeEventId);
          imported.push(asset);
        } catch {
          // skip unreadable file
        }
      }
      if (imported.length > 0) {
        dispatch({ type: 'ADD_ASSETS', assets: imported });
        for (const asset of imported) {
          dispatch({ type: 'EDIT_APPEND', assetId: asset.id });
        }
      }
      return;
    }

    // 2. Browser MediaAsset clip drop (with text/plain fallback)
    const rawPlain = e.dataTransfer.getData('text/plain');
    const assetId =
      e.dataTransfer.getData('application/x-fcp-asset') ||
      (rawPlain.startsWith('fcp-asset:') ? rawPlain.slice('fcp-asset:'.length) : '');
    if (assetId) {
      if (primaryClips.length === 0) {
        dispatch({ type: 'EDIT_APPEND', assetId });
        return;
      }
      const canvasRect = canvasRef.current?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
      const relY = e.clientY - canvasRect.top;
      if (Math.abs(relY - (primaryTop + clipH / 2)) < clipH * 0.85) {
        dispatch({ type: 'EDIT_INSERT', assetId, atTime: dropTime });
      } else {
        dispatch({ type: 'EDIT_CONNECT', assetId, atTime: dropTime });
      }
      return;
    }

    const titleId = e.dataTransfer.getData('application/x-fcp-title');
    if (titleId) {
      dispatch({ type: 'ADD_TITLE_CLIP', presetId: titleId, atTime: dropTime });
      return;
    }

    const genId = e.dataTransfer.getData('application/x-fcp-generator');
    if (genId) {
      dispatch({ type: 'ADD_GENERATOR_CLIP', presetId: genId, atTime: dropTime, lane: 0 });
      return;
    }

    const trType = e.dataTransfer.getData('application/x-fcp-transition');
    if (trType) {
      let bestId: string | undefined;
      let bestDist = Infinity;
      for (let i = 0; i < primaryClips.length - 1; i++) {
        const cut = primaryClips[i].startTime + primaryClips[i].duration;
        const d = Math.abs(cut - dropTime);
        if (d < bestDist) {
          bestDist = d;
          bestId = primaryClips[i].id;
        }
      }
      dispatch({ type: 'ADD_TRANSITION', transitionType: trType as never, afterClipId: bestId });
    }
  };

  const handleZoomToFit = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dur = Math.max(4, projectDuration + 2);
    const fit = clamp((el.clientWidth - HEADER_W - 40) / dur, 14, 180);
    dispatch({ type: 'SET_ZOOM', zoom: fit });
  };

  const assetMap = useMemo(() => new Map(state.assets.map((a) => [a.id, a])), [state.assets]);

  const tickStep = pxPerSec >= 110 ? 1 : pxPerSec >= 45 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= totalSeconds; s += tickStep) ticks.push(s);

  // Filtered Effects & Transitions for right-hand drawer
  const filteredEffects = useMemo(() => {
    const q = drawerSearch.trim().toLowerCase();
    return EFFECTS_CATALOG.filter((fx) => {
      if (drawerCategory !== 'All' && fx.category !== drawerCategory) return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        fx.category.toLowerCase().includes(q) ||
        fx.description.toLowerCase().includes(q)
      );
    });
  }, [drawerSearch, drawerCategory]);

  const filteredTransitions = useMemo(() => {
    const q = drawerSearch.trim().toLowerCase();
    return TRANSITIONS_CATALOG.filter((tr) => {
      if (drawerCategory !== 'All' && tr.category !== drawerCategory) return false;
      if (!q) return true;
      return (
        tr.name.toLowerCase().includes(q) ||
        tr.category.toLowerCase().includes(q) ||
        tr.description.toLowerCase().includes(q)
      );
    });
  }, [drawerSearch, drawerCategory]);

  const captionsHidden = Boolean(activeProject.lanes?.[CAPTIONS_LANE_KEY]?.hidden);

  return (
    <section className="fcp-lower-workspace">
      {/* Authentic FCP Timeline Toolbar */}
      <div ref={toolbarRef} className="fcp-timeline-toolbar">
        {/* Left: Timeline Index + Q/W/E/D Edit Buttons + Tool Picker + Precision Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, position: 'relative' }}>
          <button
            id="btn-timeline-index"
            className={`fcp-icon-btn ${state.showTimelineIndex ? 'active' : ''}`}
            title="Show/Hide Timeline Index (⇧⌘2)"
            onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'timelineIndex' })}
          >
            <ListTree size={13} />
            <span>Index</span>
          </button>

          <div className="fcp-segmented" title="Final Cut Pro Edit Commands">
            <button
              id="btn-edit-connect"
              title="Connect to Primary Storyline (Q)"
              disabled={!selectedAsset}
              onClick={() => selectedAsset && dispatch({ type: 'EDIT_CONNECT', assetId: selectedAsset.id })}
            >
              <CornerRightUp size={11} /> Q
            </button>
            <button
              id="btn-edit-insert"
              title="Insert into Primary Storyline (W)"
              disabled={!selectedAsset}
              onClick={() => selectedAsset && dispatch({ type: 'EDIT_INSERT', assetId: selectedAsset.id })}
            >
              <ArrowDownToLine size={11} /> W
            </button>
            <button
              id="btn-edit-append"
              title="Append to Primary Storyline (E)"
              disabled={!selectedAsset}
              onClick={() => selectedAsset && dispatch({ type: 'EDIT_APPEND', assetId: selectedAsset.id })}
            >
              <ArrowRightToLine size={11} /> E
            </button>
            <button
              id="btn-edit-overwrite"
              title="Overwrite Primary Storyline (D)"
              disabled={!selectedAsset}
              onClick={() => selectedAsset && dispatch({ type: 'EDIT_OVERWRITE', assetId: selectedAsset.id })}
            >
              <Layers size={11} /> D
            </button>
          </div>

          {/* Authentic FCP Single Tool Picker Dropdown */}
          <div style={{ position: 'relative' }}>
            <button
              id="btn-tool-picker"
              className="fcp-icon-btn active"
              style={{ height: 28, padding: '0 10px', gap: 5 }}
              title="Timeline Tool Picker (A, T, P, R, B, Z, H)"
              onClick={() => {
                setToolMenuOpen((v) => !v);
                setRetimeMenuOpen(false);
                setCaptionsMenuOpen(false);
              }}
            >
              {activeToolDef.icon}
              <span>{activeToolDef.label}</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, opacity: 0.7 }}>
                {activeToolDef.key}
              </span>
              <ChevronDown size={11} style={{ opacity: 0.7 }} />
            </button>
            {toolMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 34,
                  left: 0,
                  width: 184,
                  background: 'var(--md-sys-color-surface-container-high)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                  borderRadius: 14,
                  padding: 5,
                  boxShadow: '0 14px 36px rgba(0,0,0,0.65)',
                  zIndex: 60,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  animation: 'm3-dialog-enter 0.18s var(--md-spring-default-spatial) both',
                }}
              >
                {TOOLS.map((tool) => (
                  <button
                    key={tool.id}
                    id={`btn-tool-${tool.id}`}
                    className={`fcp-tree-item ${state.activeTool === tool.id ? 'active' : ''}`}
                    onClick={() => {
                      dispatch({ type: 'SET_TOOL', tool: tool.id });
                      setToolMenuOpen(false);
                    }}
                  >
                    {tool.icon}
                    <span style={{ flex: 1 }}>{tool.label}</span>
                    <span className="fcp-kbd">{tool.key}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="fcp-toolbar-divider" />

          <button
            className="fcp-icon-btn"
            title="Blade at Playhead (⌘B) — Shift+⌘B Blade All"
            onClick={() => dispatch({ type: 'BLADE_AT', time: state.playhead })}
          >
            <Scissors size={12} />
          </button>

          {/* Retime / Speed Popover (⌘R) */}
          <div style={{ position: 'relative' }}>
            <button
              id="btn-retime-menu"
              className={`fcp-icon-btn ${retimeMenuOpen ? 'active' : ''}`}
              title="Retime / Speed Controls (⌘R)"
              disabled={!selectedClip}
              onClick={() => {
                setRetimeMenuOpen((v) => !v);
                setToolMenuOpen(false);
                setCaptionsMenuOpen(false);
              }}
            >
              <Gauge size={13} />
              {selectedClip && (selectedClip.speed !== 1 || selectedClip.reversed) && (
                <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)' }}>
                  {Math.round(selectedClip.speed * 100)}%
                </span>
              )}
            </button>
            {retimeMenuOpen && selectedClip && (
              <div
                style={{
                  position: 'absolute',
                  top: 38,
                  left: 0,
                  width: 172,
                  background: 'var(--md-sys-color-surface-container-high)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                  borderRadius: 16,
                  padding: 6,
                  boxShadow: '0 14px 36px rgba(0,0,0,0.65)',
                  zIndex: 60,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  animation: 'm3-dialog-enter 0.22s var(--md-spring-fast-spatial) both',
                }}
              >
                {[
                  { label: 'Slow — 25%', speed: 0.25 },
                  { label: 'Slow — 50%', speed: 0.5 },
                  { label: 'Normal — 100%', speed: 1 },
                  { label: 'Fast — 2× (200%)', speed: 2 },
                  { label: 'Fast — 4× (400%)', speed: 4 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    className={`fcp-tree-item ${selectedClip.speed === opt.speed ? 'active' : ''}`}
                    onClick={() => {
                      dispatch({ type: 'SET_CLIP_SPEED', clipId: selectedClip.id, speed: opt.speed });
                      setRetimeMenuOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
                <button
                  className={`fcp-tree-item ${selectedClip.reversed ? 'active' : ''}`}
                  onClick={() => {
                    dispatch({
                      type: 'SET_CLIP_SPEED',
                      clipId: selectedClip.id,
                      reversed: !selectedClip.reversed,
                    });
                    setRetimeMenuOpen(false);
                  }}
                >
                  <span>Reverse Clip</span>
                </button>
              </div>
            )}
          </div>

          <button
            className="fcp-icon-btn"
            title="Add Marker at Playhead (M)"
            onClick={() => dispatch({ type: 'ADD_MARKER' })}
          >
            <Bookmark size={12} />
          </button>
          <button
            className="fcp-icon-btn"
            title="Add Default Cross Dissolve (⌘T)"
            onClick={() => dispatch({ type: 'ADD_TRANSITION', transitionType: 'cross-dissolve' })}
          >
            <Columns2 size={12} />
          </button>

          {/* Captions & On-Device Whisper AI Menu */}
          <div style={{ position: 'relative' }}>
            <button
              id="btn-captions-menu"
              className={`fcp-icon-btn ${captionsMenuOpen || hasCaptions ? 'active' : ''}`}
              title="Captions & On-Device Whisper AI"
              onClick={() => {
                setCaptionsMenuOpen((v) => !v);
                setToolMenuOpen(false);
                setRetimeMenuOpen(false);
              }}
            >
              <Subtitles size={13} />
              {hasCaptions && (
                <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)' }}>
                  {activeProject.captions!.length}
                </span>
              )}
            </button>
            <input
              ref={srtInputRef}
              type="file"
              accept=".srt,text/plain"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const text = await file.text();
                const cues = parseSrt(text);
                if (cues.length > 0) {
                  dispatch({ type: 'IMPORT_CAPTIONS', cues, replace: false });
                }
              }}
            />
            {captionsMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 38,
                  left: 0,
                  width: 238,
                  background: 'var(--md-sys-color-surface-container-high)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                  borderRadius: 14,
                  padding: 6,
                  boxShadow: '0 14px 36px rgba(0,0,0,0.65)',
                  zIndex: 65,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <button className="fcp-tree-item" onClick={handleAutoTranscribe}>
                  <Sparkles size={13} color="var(--md-sys-color-primary)" />
                  <span style={{ flex: 1 }}>Auto-Transcribe (On-Device AI)</span>
                </button>
                <button
                  className="fcp-tree-item"
                  onClick={() => {
                    dispatch({ type: 'ADD_CAPTION' });
                    setCaptionsMenuOpen(false);
                  }}
                >
                  <Subtitles size={13} />
                  <span style={{ flex: 1 }}>Add Caption at Playhead</span>
                </button>
                <div style={{ height: 1, background: 'var(--md-sys-color-outline-variant)', margin: '3px 6px' }} />
                <button
                  className="fcp-tree-item"
                  onClick={() => {
                    setCaptionsMenuOpen(false);
                    srtInputRef.current?.click();
                  }}
                >
                  <span style={{ flex: 1 }}>Import .srt Subtitles…</span>
                </button>
                <button
                  className="fcp-tree-item"
                  disabled={!hasCaptions}
                  onClick={handleExportSrt}
                >
                  <span style={{ flex: 1 }}>Export .srt Subtitles</span>
                </button>
              </div>
            )}
          </div>

          {transcribeProgress && (
            <span
              style={{
                fontSize: 10,
                fontFamily: 'var(--font-mono)',
                color: 'var(--md-sys-color-primary)',
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--md-sys-color-surface-container-highest)',
                whiteSpace: 'nowrap',
              }}
            >
              {transcribeProgress.message}
            </span>
          )}
          {transcribeError && (
            <span
              style={{
                fontSize: 10,
                color: '#ff7b7b',
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(255,107,107,0.14)',
                whiteSpace: 'nowrap',
              }}
            >
              {transcribeError}
            </span>
          )}
        </div>

        {/* Right: Skimming, Solo, Snapping, Zoom, Effects/Transitions Drawer */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            id="btn-toggle-skimming"
            className={`fcp-icon-btn ${state.skimmingEnabled ? 'active' : ''}`}
            title="Video & Audio Skimming (S)"
            onClick={() => dispatch({ type: 'TOGGLE_SKIMMING' })}
          >
            <SquareSplitHorizontal size={13} />
          </button>
          <button
            id="btn-toggle-solo"
            className={`fcp-icon-btn ${state.soloEnabled ? 'active' : ''}`}
            title="Solo Selected Clips (⌥S)"
            onClick={() => dispatch({ type: 'TOGGLE_SOLO' })}
          >
            <Headphones size={13} />
          </button>
          <button
            id="btn-toggle-snapping"
            className={`fcp-icon-btn ${state.snappingEnabled ? 'active' : ''}`}
            title="Snapping (N)"
            onClick={() => dispatch({ type: 'TOGGLE_SNAPPING' })}
          >
            <Magnet size={13} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
            <button
              className="fcp-icon-btn"
              title="Zoom Out (⌘-)"
              onClick={() => dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom / 1.25 })}
            >
              <ZoomOut size={12} />
            </button>
            <ProSlider
              style={{ width: 82 }}
              min={14}
              max={220}
              defaultValue={52}
              value={state.timelineZoom}
              onChange={(zoom) => dispatch({ type: 'SET_ZOOM', zoom })}
              title="Timeline Zoom (Double-click to reset)"
            />
            <button
              className="fcp-icon-btn"
              title="Zoom In (⌘+)"
              onClick={() => dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom * 1.25 })}
            >
              <ZoomIn size={12} />
            </button>
            <button
              className="fcp-icon-btn"
              title="Zoom to Fit (⇧Z)"
              onClick={handleZoomToFit}
              style={{ fontSize: 10 }}
            >
              Fit
            </button>
          </div>

          <div className="fcp-segmented" style={{ marginLeft: 4 }}>
            <button
              id="btn-drawer-effects"
              className={state.showEffectsDrawer && state.effectsDrawerTab === 'effects' ? 'active' : ''}
              title="Effects Browser (⌘5)"
              onClick={() =>
                dispatch({
                  type: 'SET_EFFECTS_DRAWER_TAB',
                  tab: 'effects',
                  open: !(state.showEffectsDrawer && state.effectsDrawerTab === 'effects'),
                })
              }
            >
              <Sparkles size={11} /> Effects
            </button>
            <button
              id="btn-drawer-transitions"
              className={state.showEffectsDrawer && state.effectsDrawerTab === 'transitions' ? 'active' : ''}
              title="Transitions Browser (⌃⌘5)"
              onClick={() =>
                dispatch({
                  type: 'SET_EFFECTS_DRAWER_TAB',
                  tab: 'transitions',
                  open: !(state.showEffectsDrawer && state.effectsDrawerTab === 'transitions'),
                })
              }
            >
              <Columns2 size={11} /> Transitions
            </button>
          </div>
        </div>
      </div>

      {/* Timeline Main Area */}
      <div className="fcp-timeline-main">
        {state.showTimelineIndex && (
          <aside className="fcp-timeline-index" style={{ width: 236, minWidth: 236 }}>
            <div className="fcp-pane-header" style={{ padding: '0 8px', gap: 4 }}>
              <div style={{ display: 'flex', gap: 2, flex: 1 }}>
                {(['clips', 'tags', 'roles'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setIndexTab(tab)}
                    style={{
                      flex: 1,
                      height: 22,
                      borderRadius: 5,
                      border: 'none',
                      background:
                        indexTab === tab
                          ? 'var(--md-sys-color-primary)'
                          : 'transparent',
                      color:
                        indexTab === tab
                          ? 'var(--md-sys-color-on-primary)'
                          : 'var(--fcp-text-secondary)',
                      fontSize: 10.5,
                      fontWeight: 600,
                      textTransform: 'capitalize',
                      cursor: 'pointer',
                    }}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {indexTab === 'clips' && (
              <>
                <div style={{ padding: '6px 8px 4px' }}>
                  <input
                    className="fcp-search-input"
                    value={indexSearch}
                    onChange={(e) => setIndexSearch(e.target.value)}
                    placeholder="Search clips…"
                    style={{ width: '100%', height: 24, fontSize: 11 }}
                  />
                </div>
                <div style={{ flex: 1, overflowY: 'auto', padding: '2px 6px 8px' }}>
                  {activeProject.clips
                    .slice()
                    .sort((a, b) => a.startTime - b.startTime)
                    .filter((c) => !indexSearch.trim() || c.name.toLowerCase().includes(indexSearch.toLowerCase()))
                    .map((clip) => {
                      const role = getEffectiveRole(clip);
                      return (
                        <button
                          key={clip.id}
                          className={`fcp-tree-item ${state.selectedClipIds.includes(clip.id) ? 'active' : ''}`}
                          onClick={() => {
                            dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
                            dispatch({ type: 'SET_PLAYHEAD', time: clip.startTime });
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: ROLE_META[role].color,
                              flexShrink: 0,
                            }}
                          />
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, opacity: 0.7, flexShrink: 0 }}>
                            {formatTimecode(clip.startTime, activeProject.fps).slice(3)}
                          </span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {clip.name}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </>
            )}

            {indexTab === 'tags' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 6 }}>
                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--fcp-text-muted)', padding: '4px 6px' }}>
                  Markers ({activeProject.markers.length})
                </div>
                {activeProject.markers.length === 0 ? (
                  <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)', padding: '4px 8px' }}>
                    Press M to add a marker.
                  </div>
                ) : (
                  activeProject.markers.map((m) => (
                    <button
                      key={m.id}
                      className="fcp-tree-item"
                      onClick={() => dispatch({ type: 'SET_PLAYHEAD', time: m.time })}
                    >
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, opacity: 0.7 }}>
                        {formatTimecode(m.time, activeProject.fps).slice(3)}
                      </span>
                      <span>{m.label}</span>
                    </button>
                  ))
                )}
                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--fcp-text-muted)', padding: '10px 6px 4px' }}>
                  Captions ({(activeProject.captions || []).length})
                </div>
                {(activeProject.captions || []).map((cap) => (
                  <button
                    key={cap.id}
                    className="fcp-tree-item"
                    onClick={() => dispatch({ type: 'SET_PLAYHEAD', time: cap.startTime })}
                  >
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, opacity: 0.7 }}>
                      {formatTimecode(cap.startTime, activeProject.fps).slice(3)}
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {cap.text}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {indexTab === 'roles' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 10, color: 'var(--fcp-text-muted)', padding: '2px 4px 4px' }}>
                  Storyline &amp; Role Lanes (FCP Trackless)
                </div>
                {visibleLanes.map((laneInfo) => {
                  const lState = (activeProject.lanes?.[laneInfo.lane] || {}) as ExtendedLaneState;
                  const isMuted = Boolean(lState.muted);
                  const isSolo = Boolean(lState.solo);
                  const isLocked = Boolean(lState.locked);
                  const isHidden = Boolean(lState.hidden);
                  return (
                    <div
                      key={`idx-lane-${laneInfo.lane}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '5px 7px',
                        borderRadius: 6,
                        background: 'var(--md-sys-color-surface-container)',
                        border: '1px solid var(--md-sys-color-outline-variant)',
                        opacity: isHidden ? 0.55 : 1,
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, cursor: 'pointer', flex: 1 }}>
                        <input
                          type="checkbox"
                          checked={!isHidden && !isMuted}
                          onChange={() =>
                            dispatch({
                              type: 'UPDATE_LANE_STATE',
                              lane: laneInfo.lane,
                              patch: laneInfo.isVideo ? { hidden: !isHidden } : { muted: !isMuted },
                            })
                          }
                          style={{ accentColor: 'var(--md-sys-color-primary)', margin: 0 }}
                        />
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: laneInfo.dotColor,
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontSize: 10.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {lState.name || laneInfo.label}
                        </span>
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                        {!laneInfo.isCaption && (
                          <button
                            title={`Solo ${laneInfo.label}`}
                            onClick={() =>
                              dispatch({
                                type: 'UPDATE_LANE_STATE',
                                lane: laneInfo.lane,
                                patch: { solo: !isSolo },
                              })
                            }
                            style={{
                              width: 19,
                              height: 18,
                              borderRadius: 5,
                              border: '1px solid var(--md-sys-color-outline-variant)',
                              background: isSolo ? 'rgba(245, 196, 61, 0.28)' : 'var(--md-sys-color-surface-container-low)',
                              color: isSolo ? '#f5c43d' : 'var(--fcp-text-muted)',
                              fontSize: 9,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            S
                          </button>
                        )}
                        <button
                          title={isLocked ? `Unlock ${laneInfo.label}` : `Lock ${laneInfo.label}`}
                          onClick={() =>
                            dispatch({
                              type: 'UPDATE_LANE_STATE',
                              lane: laneInfo.lane,
                              patch: { locked: !isLocked },
                            })
                          }
                          style={{
                            width: 19,
                            height: 18,
                            borderRadius: 5,
                            border: '1px solid var(--md-sys-color-outline-variant)',
                            background: isLocked ? 'rgba(251, 146, 60, 0.25)' : 'var(--md-sys-color-surface-container-low)',
                            color: isLocked ? '#fdba74' : 'var(--fcp-text-muted)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          {isLocked ? <Lock size={10} /> : <Unlock size={10} />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        {/* Authentic Final Cut Pro Edge-to-Edge Trackless Magnetic Timeline */}
        <div
          ref={scrollRef}
          className="fcp-timeline-scroll"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (!isTimelineDragOver) setIsTimelineDragOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsTimelineDragOver(false);
            }
          }}
          onDrop={handleTimelineDrop}
          style={{
            cursor:
              state.activeTool === 'blade'
                ? 'crosshair'
                : state.activeTool === 'range'
                ? 'col-resize'
                : state.activeTool === 'hand'
                ? 'grab'
                : 'default',
          }}
          onMouseMove={handleTimelineMouseMove}
          onMouseLeave={handleTimelineMouseLeave}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
              dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom * factor });
            }
          }}
        >
          {/* Sticky Timecode Ruler (Full Edge-to-Edge Width) */}
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 25,
              display: 'flex',
              width: timelineWidth,
              height: 26,
            }}
          >
            <div
              className="fcp-ruler"
              style={{
                position: 'relative',
                top: 'auto',
                width: timelineWidth,
                flexShrink: 0,
              }}
              onMouseDown={handleRulerMouseDown}
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{
                    position: 'absolute',
                    left: sec * pxPerSec,
                    top: 0,
                    bottom: 0,
                    borderLeft: '1px solid rgba(255,255,255,0.14)',
                    paddingLeft: 4,
                    fontSize: 9.5,
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--fcp-text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  {formatTimecode(sec, activeProject.fps).slice(3)}
                </div>
              ))}

              {activeProject.markers.map((m) => (
                <div
                  key={m.id}
                  title={`${m.label} (${formatTimecode(m.time, activeProject.fps)}) — Double-click to remove`}
                  onClick={(e) => {
                    e.stopPropagation();
                    dispatch({ type: 'SET_PLAYHEAD', time: m.time });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    dispatch({ type: 'REMOVE_MARKER', markerId: m.id });
                  }}
                  style={{
                    position: 'absolute',
                    left: m.time * pxPerSec - 5,
                    top: 3,
                    width: 10,
                    height: 15,
                    background:
                      m.color === 'green'
                        ? '#6dd58c'
                        : m.color === 'red'
                        ? '#ff5c62'
                        : m.color === 'orange'
                        ? '#fb923c'
                        : '#0a84ff',
                    clipPath: 'polygon(0 0, 100% 0, 100% 65%, 50% 100%, 0 65%)',
                    cursor: 'pointer',
                    zIndex: 18,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Magnetic Storyline & Connected Clips Canvas (Edge-to-Edge, No Track Headers) */}
          <div
            style={{
              display: 'flex',
              width: timelineWidth,
              minHeight: totalHeight,
              position: 'relative',
            }}
          >
            <div
              ref={canvasRef}
              className="fcp-timeline-canvas-area"
              style={{
                width: timelineWidth,
                height: totalHeight,
                flexShrink: 0,
                padding: 0,
              }}
              onMouseDown={handleCanvasMouseDown}
            >
              {/* Primary Storyline Magnetic Rail */}
              <div
                className="fcp-storyline-rail"
                style={{
                  top: primaryTop - 4,
                  height: clipH + 8,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderColor: isTimelineDragOver ? 'var(--md-sys-color-primary)' : undefined,
                  boxShadow: isTimelineDragOver
                    ? 'inset 0 0 0 1.5px var(--md-sys-color-primary), 0 0 16px rgba(138, 180, 248, 0.2)'
                    : undefined,
                }}
              >
                {activeProject.clips.length === 0 && (
                  <span
                    style={{
                      fontSize: 11.5,
                      color: 'var(--fcp-text-muted)',
                      pointerEvents: 'none',
                      letterSpacing: '0.01em',
                    }}
                  >
                    Drag media here or double-click a clip in Browser to start editing
                  </span>
                )}
              </div>

              {/* Live Magnetic Reorder Insertion Beam */}
              {magneticInsertTime !== null && (
                <div
                  style={{
                    position: 'absolute',
                    left: magneticInsertTime * pxPerSec - 1.5,
                    top: primaryTop - 10,
                    height: clipH + 20,
                    width: 3,
                    borderRadius: 999,
                    background: '#f7c948',
                    boxShadow: '0 0 12px rgba(247, 201, 72, 0.9)',
                    zIndex: 25,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Gold Magnetic Snap Guide Line (#f7c948) */}
              {snapGuideTime !== null && (
                <div
                  style={{
                    position: 'absolute',
                    left: snapGuideTime * pxPerSec,
                    top: 0,
                    bottom: 0,
                    width: 1,
                    background: '#f7c948',
                    boxShadow: '0 0 8px rgba(247, 201, 72, 0.9)',
                    zIndex: 26,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Pure-Math Marquee Lasso Multi-Selection Rectangle */}
              {marquee && (
                <div
                  style={{
                    position: 'absolute',
                    left: Math.min(marquee.x1, marquee.x2),
                    top: Math.min(marquee.y1, marquee.y2),
                    width: Math.abs(marquee.x2 - marquee.x1),
                    height: Math.abs(marquee.y2 - marquee.y1),
                    border: '1.5px solid var(--md-sys-color-primary)',
                    background: 'rgba(138, 180, 248, 0.16)',
                    borderRadius: 4,
                    zIndex: 24,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Yellow Timeline Range Selection Box (R Tool) */}
              {state.timelineRange && state.timelineRange.end - state.timelineRange.start > 0.03 && (
                <div
                  style={{
                    position: 'absolute',
                    left: state.timelineRange.start * pxPerSec,
                    width: (state.timelineRange.end - state.timelineRange.start) * pxPerSec,
                    top: primaryTop - 6,
                    height: clipH + 12,
                    border: '2px solid #f7c948',
                    borderRadius: 8,
                    background: 'rgba(247, 201, 72, 0.16)',
                    zIndex: 17,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Connection Stems pinning Connected Clips to Primary Storyline */}
              {activeProject.clips
                .filter((c) => c.lane !== 0)
                .map((clip) => {
                  const clipTop = getLaneTop(clip.lane);
                  const stemX = clip.startTime * pxPerSec + 12;
                  const isAbove = clip.lane > 0;
                  const y1 = isAbove ? clipTop + connectedH : primaryTop + clipH;
                  const y2 = isAbove ? primaryTop : clipTop;
                  return (
                    <div
                      key={`stem_${clip.id}`}
                      className="fcp-connection-stem"
                      style={{
                        left: stemX,
                        top: Math.min(y1, y2),
                        height: Math.max(4, Math.abs(y2 - y1)),
                      }}
                    >
                      <div
                        className="fcp-connection-dot"
                        style={{ top: isAbove ? Math.abs(y2 - y1) : 0 }}
                      />
                    </div>
                  );
                })}

              {/* Timeline Clips */}
              {activeProject.clips.map((clip) => {
                const asset = assetMap.get(clip.assetId);
                const isSelected = state.selectedClipIds.includes(clip.id);
                const left = clip.startTime * pxPerSec;
                const width = Math.max(18, clip.duration * pxPerSec);
                const top = getLaneTop(clip.lane);
                const height = getLaneHeight(clip.lane);
                const laneState = activeProject.lanes?.[clip.lane];
                const isLaneHidden = Boolean(laneState?.hidden);
                const isLaneMuted = Boolean(laneState?.muted);
                const hasKeyframes = Object.values(clip.transform.keyframes).some(
                  (arr) => arr && arr.length > 0
                );
                const isRetimed = clip.speed !== 1 || clip.reversed;
                const hasAudioStrip = Boolean(
                  asset && asset.waveform.length > 0 && state.settings.showClipWaveforms
                );
                const stripHeight =
                  clip.kind === 'audio'
                    ? Math.max(20, height - (isRetimed ? 33 : 20))
                    : Math.max(14, Math.round((height - (isRetimed ? 33 : 20)) * 0.38));

                const fadeInPx = clamp(clip.audio.fadeIn * pxPerSec, 0, width / 2);
                const fadeOutPx = clamp(clip.audio.fadeOut * pxPerSec, 0, width / 2);
                const role = getEffectiveRole(clip);
                const roleMeta = ROLE_META[role];

                const volKeyframes = clip.audio.volumeKeyframes || [];
                const dbToY = (db: number) =>
                  clamp(stripHeight * (1 - (db + 60) / 72), 4, Math.max(4, stripHeight - 4));
                const baseVolY = dbToY(clip.audio.volumeDb);

                const volPolylinePoints = (() => {
                  if (volKeyframes.length === 0) {
                    return `0,${baseVolY} ${width},${baseVolY}`;
                  }
                  const pts: string[] = [];
                  const firstY = dbToY(volKeyframes[0].value);
                  pts.push(`0,${firstY}`);
                  for (const kf of volKeyframes) {
                    const kx = clamp((kf.time / Math.max(0.01, clip.duration)) * width, 2, width - 2);
                    pts.push(`${kx.toFixed(1)},${dbToY(kf.value).toFixed(1)}`);
                  }
                  const lastY = dbToY(volKeyframes[volKeyframes.length - 1].value);
                  pts.push(`${width},${lastY}`);
                  return pts.join(' ');
                })();

                return (
                  <div
                    key={clip.id}
                    className={`fcp-tl-clip ${clip.kind} ${isSelected ? 'selected' : ''} ${
                      clip.disabled || isLaneHidden ? 'disabled' : ''
                    }`}
                    style={{
                      left,
                      top,
                      width,
                      height,
                      opacity: draggingPrimaryId === clip.id ? 0.6 : undefined,
                      transform: draggingPrimaryId === clip.id ? 'scale(0.98)' : undefined,
                      outline: dragHoverClipId === clip.id ? '2px dashed var(--md-sys-color-primary)' : undefined,
                      backgroundImage:
                        clip.kind === 'gap'
                          ? 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 6px, transparent 6px, transparent 12px)'
                          : undefined,
                    }}
                    onMouseDown={(e) => handleClipMouseDown(e, clip)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
                      setCtxMenu({
                        x: Math.max(8, Math.min(window.innerWidth - 236, e.clientX)),
                        y: Math.max(8, Math.min(window.innerHeight - 470, e.clientY)),
                        clip,
                      });
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (e.dataTransfer.types.includes('application/x-fcp-effect')) {
                        setDragHoverClipId(clip.id);
                      }
                    }}
                    onDragLeave={() => setDragHoverClipId(null)}
                    onDrop={(e) => {
                      const fxType = e.dataTransfer.getData('application/x-fcp-effect');
                      if (fxType) {
                        e.stopPropagation();
                        e.preventDefault();
                        setDragHoverClipId(null);
                        dispatch({ type: 'ADD_EFFECT', clipId: clip.id, effectType: fxType as never });
                        dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
                      }
                    }}
                  >
                    {/* Authentic FCP Retime Bar when clip speed != 100% or reversed */}
                    {isRetimed && (
                      <div
                        style={{
                          height: 13,
                          minHeight: 13,
                          padding: '0 6px',
                          fontSize: 8.5,
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          color: '#0e1015',
                          background: clip.reversed
                            ? '#c084fc'
                            : clip.speed > 1
                            ? '#6dd58c'
                            : '#fb923c',
                        }}
                      >
                        <span>
                          {clip.reversed
                            ? `Reverse ${Math.round(clip.speed * 100)}%`
                            : clip.speed > 1
                            ? `Fast ${Math.round(clip.speed * 100)}%`
                            : `Slow ${Math.round(clip.speed * 100)}%`}
                        </span>
                      </div>
                    )}

                    {/* Header Strip */}
                    <div className="fcp-tl-clip-header" style={{ gap: 5 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flex: 1 }}>
                        {state.settings.showClipRoleBadges && clip.kind !== 'gap' && width >= 64 && (
                          <span
                            style={{
                              fontSize: 8,
                              fontWeight: 700,
                              padding: '1px 4px',
                              borderRadius: 4,
                              background: roleMeta.bg,
                              color: roleMeta.color,
                              border: `1px solid ${roleMeta.color}55`,
                              lineHeight: 1.15,
                              flexShrink: 0,
                              letterSpacing: '0.03em',
                            }}
                          >
                            {roleMeta.short}
                          </span>
                        )}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {clip.kind === 'title' && clip.title
                            ? `T: ${clip.title.text}`
                            : clip.kind === 'gap'
                            ? 'Gap'
                            : clip.name}
                        </span>
                      </div>
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 9,
                          opacity: 0.9,
                          flexShrink: 0,
                        }}
                      >
                        {clip.effects.length > 0 && <span>FX:{clip.effects.length}</span>}
                        {(hasKeyframes || volKeyframes.length > 0) && (
                          <span style={{ color: '#f7c948' }}>◆</span>
                        )}
                        {width >= 96 && (
                          <span style={{ fontFamily: 'var(--font-mono)', opacity: 0.78 }}>
                            {clip.duration.toFixed(1)}s
                          </span>
                        )}
                      </span>
                    </div>

                    {/* Gap Clip Body */}
                    {clip.kind === 'gap' && (
                      <div
                        style={{
                          flex: 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 9.5,
                          fontWeight: 600,
                          letterSpacing: '0.08em',
                          color: 'rgba(255,255,255,0.34)',
                          pointerEvents: 'none',
                        }}
                      >
                        GAP
                      </div>
                    )}

                    {/* Body: Filmstrip Thumbnails & Interactive Audio Waveform */}
                    {clip.kind !== 'gap' && (
                      <div
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          overflow: 'hidden',
                          position: 'relative',
                        }}
                      >
                        {state.settings.showClipFilmstrips &&
                          asset &&
                          asset.thumbnails.length > 0 &&
                          clip.kind !== 'audio' && (
                            <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
                              {asset.thumbnails.map((src, idx) => (
                                <img
                                  key={idx}
                                  src={src}
                                  alt=""
                                  style={{
                                    flex: 1,
                                    height: '100%',
                                    objectFit: 'cover',
                                    minWidth: 0,
                                    opacity: 0.88,
                                    pointerEvents: 'none',
                                  }}
                                />
                              ))}
                            </div>
                          )}

                        {hasAudioStrip && asset && (
                          <div
                            style={{
                              position: 'relative',
                              height: clip.kind === 'audio' ? '100%' : '38%',
                              background: 'rgba(13, 52, 34, 0.92)',
                              overflow: 'hidden',
                            }}
                          >
                            <WaveformCanvas
                              peaks={asset.waveform}
                              widthPx={width}
                              heightPx={stripHeight}
                              volumeDb={clip.audio.volumeDb}
                              fadeInSec={clip.audio.fadeIn}
                              fadeOutSec={clip.audio.fadeOut}
                              durationSec={clip.duration}
                              sourceInSec={clip.sourceIn}
                              sourceDurationSec={clip.sourceDuration}
                              muted={clip.audio.muted || isLaneMuted}
                              showClipping={state.settings.showWaveformClipping}
                              isAudioOnly={clip.kind === 'audio'}
                              scale={state.settings.waveformScale}
                            />

                            {/* Fade In & Fade Out Curve Shading */}
                            {fadeInPx > 2 && (
                              <div
                                style={{
                                  position: 'absolute',
                                  left: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: fadeInPx,
                                  background: 'rgba(0,0,0,0.45)',
                                  clipPath: 'polygon(0 0, 100% 0, 0 100%)',
                                  pointerEvents: 'none',
                                }}
                              />
                            )}
                            {fadeOutPx > 2 && (
                              <div
                                style={{
                                  position: 'absolute',
                                  right: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: fadeOutPx,
                                  background: 'rgba(0,0,0,0.45)',
                                  clipPath: 'polygon(0 0, 100% 0, 100% 100%)',
                                  pointerEvents: 'none',
                                }}
                              />
                            )}

                            {/* SVG Interactive Audio Volume Rubber-Band & Keyframe Diamonds */}
                            <svg
                              width={width}
                              height={stripHeight}
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                overflow: 'visible',
                                zIndex: 7,
                                pointerEvents: 'none',
                              }}
                            >
                              {/* Visible crisp volume rubber-band line */}
                              <polyline
                                points={volPolylinePoints}
                                fill="none"
                                stroke={volKeyframes.length > 0 ? '#f7c948' : 'rgba(255,255,255,0.88)'}
                                strokeWidth={1.5}
                                strokeLinejoin="round"
                              />
                              {/* Invisible thicker hit-target for Drag volume or Option/Alt-click add keyframe */}
                              <polyline
                                points={volPolylinePoints}
                                fill="none"
                                stroke="transparent"
                                strokeWidth={9}
                                style={{ pointerEvents: 'stroke', cursor: 'ns-resize' }}
                                onMouseDown={(e) => startVolumeDrag(e, clip, stripHeight, width)}
                              >
                                <title>
                                  {`Volume: ${clip.audio.volumeDb.toFixed(1)} dB • Drag up/down • Option/Alt-click to add keyframe`}
                                </title>
                              </polyline>

                              {/* Draggable Volume Keyframe Diamonds */}
                              {volKeyframes.map((kf, kfIdx) => {
                                const kx = clamp(
                                  (kf.time / Math.max(0.01, clip.duration)) * width,
                                  4,
                                  Math.max(4, width - 4)
                                );
                                const ky = dbToY(kf.value);
                                return (
                                  <g
                                    key={`akf-${kfIdx}`}
                                    transform={`translate(${kx.toFixed(1)}, ${ky.toFixed(1)})`}
                                    style={{ pointerEvents: 'all', cursor: 'move' }}
                                    onMouseDown={(e) =>
                                      startAudioKeyframeDrag(e, clip, kfIdx, kf.time, kf.value, stripHeight)
                                    }
                                    onDoubleClick={(e) => {
                                      e.stopPropagation();
                                      dispatch({
                                        type: 'DELETE_AUDIO_KEYFRAME',
                                        clipId: clip.id,
                                        index: kfIdx,
                                      });
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      dispatch({
                                        type: 'DELETE_AUDIO_KEYFRAME',
                                        clipId: clip.id,
                                        index: kfIdx,
                                      });
                                    }}
                                  >
                                    <title>
                                      {`${kf.value.toFixed(1)} dB @ ${kf.time.toFixed(2)}s • Drag to move • Double-click or Right-click to delete`}
                                    </title>
                                    <polygon
                                      points="0,-4.5 4.5,0 0,4.5 -4.5,0"
                                      fill="#f7c948"
                                      stroke="#0c0e14"
                                      strokeWidth={1.3}
                                    />
                                  </g>
                                );
                              })}
                            </svg>

                            {/* Fade In & Fade Out Corner Handles */}
                            <div
                              title={`Audio Fade In: ${clip.audio.fadeIn.toFixed(1)}s — Drag right`}
                              onMouseDown={(e) => startFadeDrag(e, clip, 'in')}
                              style={{
                                position: 'absolute',
                                left: Math.max(2, fadeInPx - 3),
                                top: 1,
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: '#ffffff',
                                border: '1.5px solid #0c0e14',
                                cursor: 'ew-resize',
                                zIndex: 8,
                              }}
                            />
                            <div
                              title={`Audio Fade Out: ${clip.audio.fadeOut.toFixed(1)}s — Drag left`}
                              onMouseDown={(e) => startFadeDrag(e, clip, 'out')}
                              style={{
                                position: 'absolute',
                                right: Math.max(2, fadeOutPx - 3),
                                top: 1,
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: '#ffffff',
                                border: '1.5px solid #0c0e14',
                                cursor: 'ew-resize',
                                zIndex: 8,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Inline Video Animation Keyframe Diamonds (⌃V) */}
                    {state.expandedAnimationClipIds.includes(clip.id) && (
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: 20,
                          background: 'rgba(10, 12, 18, 0.86)',
                          borderTop: '1px solid rgba(247, 201, 72, 0.4)',
                          zIndex: 9,
                        }}
                      >
                        {(['x', 'y', 'scale', 'rotation', 'opacity'] as const).flatMap((prop) =>
                          (clip.transform.keyframes[prop] || []).map((kf, kfIdx) => {
                            const leftPct = clamp((kf.time / Math.max(0.01, clip.duration)) * 100, 1, 99);
                            const easingOrder: KeyframeEasing[] = ['linear', 'ease-in', 'ease-out', 'ease-in-out'];
                            const curEase = kf.easing || 'ease-in-out';
                            return (
                              <div
                                key={`${prop}-${kfIdx}`}
                                title={`${prop.toUpperCase()} @ ${kf.time.toFixed(2)}s (${curEase}) • Drag to retime • Click to cycle easing • Right-click to delete`}
                                onMouseDown={(e) => {
                                  if (e.button === 2) return;
                                  e.stopPropagation();
                                  const startX = e.clientX;
                                  const origTime = kf.time;
                                  let moved = false;
                                  const onMove = (ev: MouseEvent) => {
                                    if (Math.abs(ev.clientX - startX) > 3) moved = true;
                                    const dt = (ev.clientX - startX) / pxPerSec;
                                    dispatch({
                                      type: 'UPDATE_KEYFRAME',
                                      clipId: clip.id,
                                      prop,
                                      index: kfIdx,
                                      patch: { time: clamp(origTime + dt, 0, clip.duration) },
                                    });
                                  };
                                  const onUp = () => {
                                    window.removeEventListener('mousemove', onMove);
                                    window.removeEventListener('mouseup', onUp);
                                    if (!moved) {
                                      const nextEase =
                                        easingOrder[(easingOrder.indexOf(curEase) + 1) % easingOrder.length];
                                      dispatch({
                                        type: 'UPDATE_KEYFRAME',
                                        clipId: clip.id,
                                        prop,
                                        index: kfIdx,
                                        patch: { easing: nextEase },
                                      });
                                    }
                                  };
                                  window.addEventListener('mousemove', onMove);
                                  window.addEventListener('mouseup', onUp);
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  dispatch({ type: 'DELETE_KEYFRAME', clipId: clip.id, prop, index: kfIdx });
                                }}
                                style={{
                                  position: 'absolute',
                                  left: `${leftPct}%`,
                                  top: '50%',
                                  width: 9,
                                  height: 9,
                                  background: '#f7c948',
                                  border: '1.5px solid #0c0e14',
                                  transform: 'translate(-50%, -50%) rotate(45deg)',
                                  cursor: 'ew-resize',
                                }}
                              />
                            );
                          })
                        )}
                        {(['x', 'y', 'scale', 'rotation', 'opacity'] as const).every(
                          (p) => (clip.transform.keyframes[p] || []).length === 0
                        ) && (
                          <span
                            style={{
                              fontSize: 9,
                              color: 'var(--fcp-text-muted)',
                              paddingLeft: 8,
                              lineHeight: '20px',
                            }}
                          >
                            Video Animation — Add keyframes in Video Inspector
                          </span>
                        )}
                      </div>
                    )}

                    {/* Left & Right Magnetic Trim Handles */}
                    <div
                      className="fcp-tl-trim-handle left"
                      title={
                        state.activeTool === 'trim'
                          ? 'Drag to Roll Edit (T Tool)'
                          : 'Drag to Trim Start (Magnetic Ripple)'
                      }
                      onMouseDown={(e) => startTrimDrag(e, clip, 'left')}
                    />
                    <div
                      className="fcp-tl-trim-handle right"
                      title={
                        state.activeTool === 'trim'
                          ? 'Drag to Roll Edit (T Tool)'
                          : 'Drag to Trim End (Magnetic Ripple)'
                      }
                      onMouseDown={(e) => startTrimDrag(e, clip, 'right')}
                    />
                  </div>
                );
              })}

              {/* Through-Edit Seams (dotted vertical indicator on continuous-source cuts) */}
              {throughEditSeams.map((seam) => (
                <div
                  key={`through_${seam.leftClip.id}_${seam.rightClip.id}`}
                  title="Through-Edit (continuous source timecode) — Click to join"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeProject.lanes?.[seam.lane]?.locked) return;
                    dispatch({ type: 'PUSH_HISTORY', label: 'Join Through-Edit' });
                    dispatch({ type: 'SELECT_CLIPS', clipIds: [seam.rightClip.id] });
                    dispatch({ type: 'DELETE_SELECTED', replaceWithGap: false });
                    dispatch({
                      type: 'TRIM_CLIP',
                      clipId: seam.leftClip.id,
                      edge: 'right',
                      deltaSeconds: seam.rightClip.duration,
                    });
                    dispatch({ type: 'SELECT_CLIPS', clipIds: [seam.leftClip.id] });
                  }}
                  style={{
                    position: 'absolute',
                    left: seam.time * pxPerSec - 2,
                    top: getLaneTop(seam.lane) + 4,
                    height: getLaneHeight(seam.lane) - 8,
                    width: 5,
                    display: 'flex',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    zIndex: 13,
                  }}
                >
                  <div
                    style={{
                      width: 0,
                      height: '100%',
                      borderLeft: '2px dotted rgba(255, 255, 255, 0.78)',
                      filter: 'drop-shadow(0 0 3px rgba(0,0,0,0.9))',
                    }}
                  />
                </div>
              ))}

              {/* Captions / Subtitles Lane */}
              {!captionsHidden &&
                (activeProject.captions || []).map((cue) => {
                  const leftPx = cue.startTime * pxPerSec;
                  const widthPx = Math.max(28, (cue.endTime - cue.startTime) * pxPerSec);
                  const isSelected = state.selectedCaptionId === cue.id;
                  return (
                    <div
                      key={cue.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        dispatch({ type: 'SELECT_CAPTION', captionId: cue.id });
                        if (activeProject.lanes?.[CAPTIONS_LANE_KEY]?.locked) return;
                        const startX = e.clientX;
                        const origStart = cue.startTime;
                        const dur = cue.endTime - cue.startTime;
                        const onMove = (ev: MouseEvent) => {
                          const nextStart = Math.max(0, origStart + (ev.clientX - startX) / pxPerSec);
                          dispatch({
                            type: 'UPDATE_CAPTION',
                            captionId: cue.id,
                            patch: {
                              startTime: Number(nextStart.toFixed(2)),
                              endTime: Number((nextStart + dur).toFixed(2)),
                            },
                          });
                        };
                        const onUp = () => {
                          window.removeEventListener('mousemove', onMove);
                          window.removeEventListener('mouseup', onUp);
                        };
                        window.addEventListener('mousemove', onMove);
                        window.addEventListener('mouseup', onUp);
                      }}
                      title={`${cue.text} (${cue.startTime.toFixed(2)}s – ${cue.endTime.toFixed(2)}s) • Drag to move, click to edit in Inspector`}
                      style={{
                        position: 'absolute',
                        top: 8,
                        left: leftPx,
                        width: widthPx,
                        height: 22,
                        borderRadius: 6,
                        background: isSelected ? 'rgba(251, 188, 5, 0.28)' : 'rgba(66, 133, 244, 0.24)',
                        border: isSelected ? '1.5px solid #fbbc05' : '1px solid rgba(138, 180, 248, 0.55)',
                        color: '#ffffff',
                        fontSize: 10,
                        fontWeight: 600,
                        padding: '0 6px',
                        display: 'flex',
                        alignItems: 'center',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'grab',
                        zIndex: 14,
                      }}
                    >
                      {cue.text}
                    </div>
                  );
                })}

              {/* Iconic Final Cut Pro Full-Height Bowtie Transitions on Primary Storyline Cut Points */}
              {activeProject.transitions.map((tr) => {
                const outClip = primaryClips.find((c) => c.id === tr.afterClipId);
                if (!outClip) return null;
                const cutTime = outClip.startTime + outClip.duration;
                const wPx = Math.max(46, tr.duration * pxPerSec);
                const leftPx = cutTime * pxPerSec - wPx / 2;
                const isSelected = state.selectedTransitionId === tr.id;
                const shortLabel = tr.name.length > 10 ? `${tr.name.slice(0, 9)}…` : tr.name;
                return (
                  <div
                    key={tr.id}
                    className={`fcp-transition-pill ${isSelected ? 'selected' : ''}`}
                    style={{
                      left: leftPx,
                      top: primaryTop + 2,
                      width: wPx,
                      height: clipH - 4,
                      borderRadius: 4,
                      padding: 0,
                      overflow: 'hidden',
                      background: 'rgba(28, 28, 30, 0.88)',
                      border: isSelected
                        ? '1.5px solid #f5c43d'
                        : tr.type === 'whisper'
                        ? '1px solid rgba(192, 132, 252, 0.85)'
                        : '1px solid rgba(255, 255, 255, 0.24)',
                      boxShadow: isSelected
                        ? '0 0 0 1px rgba(245, 196, 61, 0.45), 0 2px 8px rgba(0,0,0,0.5)'
                        : '0 2px 6px rgba(0,0,0,0.45)',
                    }}
                    title={`${tr.name} (${tr.duration.toFixed(2)}s) — Click to inspect or Backspace to remove`}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      dispatch({ type: 'SELECT_TRANSITION', transitionId: tr.id });
                    }}
                  >
                    <svg
                      width="100%"
                      height="100%"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                    >
                      <polygon points="0,0 50,50 0,100" fill="rgba(255,255,255,0.09)" />
                      <polygon points="100,0 50,50 100,100" fill="rgba(255,255,255,0.09)" />
                      <line x1="0" y1="0" x2="100" y2="100" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
                      <line x1="100" y1="0" x2="0" y2="100" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
                    </svg>
                    <span
                      style={{
                        position: 'relative',
                        zIndex: 2,
                        fontSize: 9.5,
                        fontWeight: 600,
                        color: isSelected ? '#ffe28a' : '#ebebeb',
                        background: 'rgba(18, 18, 20, 0.72)',
                        padding: '1px 5px',
                        borderRadius: 3,
                        maxWidth: '92%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {wPx >= 86 ? tr.name : shortLabel}
                    </span>
                  </div>
                );
              })}

              {/* Iconic FCP Red Skimmer Line */}
              {state.skimmingEnabled && state.skimmerSource === 'timeline' && (
                <div className="fcp-skimmer-line" style={{ left: state.skimmerTime * pxPerSec }} />
              )}

              {/* White Playhead */}
              <div className="fcp-playhead-line" style={{ left: state.playhead * pxPerSec }}>
                <div className="fcp-playhead-cap" />
              </div>
            </div>
          </div>
        </div>

        {/* Authentic FCP Effects & Transitions Right Drawer with Live Search, Category Pills & Hover-Skim Previews */}
        {state.showEffectsDrawer && (
          <aside className="fcp-effects-drawer">
            <div className="fcp-pane-header">
              <span style={{ fontWeight: 600, fontSize: 11 }}>
                {state.effectsDrawerTab === 'effects' ? 'Video Effects' : 'Transitions'}
              </span>
              <span style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>
                {state.effectsDrawerTab === 'effects'
                  ? `${filteredEffects.length} / ${EFFECTS_CATALOG.length}`
                  : `${filteredTransitions.length} / ${TRANSITIONS_CATALOG.length}`}
              </span>
            </div>

            {/* Live Search + Category Filter Pills */}
            <div
              style={{
                padding: '8px 10px 6px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                borderBottom: '1px solid var(--md-sys-color-outline-variant)',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <Search
                  size={12}
                  style={{
                    position: 'absolute',
                    left: 8,
                    color: 'var(--fcp-text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  value={drawerSearch}
                  onChange={(e) => setDrawerSearch(e.target.value)}
                  placeholder={
                    state.effectsDrawerTab === 'effects' ? 'Search 26 effects…' : 'Search 23 transitions…'
                  }
                  style={{
                    width: '100%',
                    height: 26,
                    padding: '0 24px 0 26px',
                    borderRadius: 8,
                    border: '1px solid var(--md-sys-color-outline-variant)',
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-on-surface)',
                    fontSize: 11,
                    outline: 'none',
                  }}
                />
                {drawerSearch && (
                  <button
                    onClick={() => setDrawerSearch('')}
                    title="Clear search"
                    style={{
                      position: 'absolute',
                      right: 5,
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--fcp-text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>

              {/* Category Filter Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {(
                  state.effectsDrawerTab === 'effects'
                    ? (['All', ...EFFECT_CATEGORIES] as const)
                    : (['All', ...TRANSITION_CATEGORIES] as const)
                ).map((cat) => {
                  const active = drawerCategory === cat;
                  return (
                    <button
                      key={cat}
                      onClick={() => setDrawerCategory(cat)}
                      style={{
                        fontSize: 9.5,
                        fontWeight: active ? 700 : 500,
                        padding: '2px 7px',
                        borderRadius: 8,
                        border: active
                          ? '1px solid var(--md-sys-color-primary)'
                          : '1px solid var(--md-sys-color-outline-variant)',
                        background: active
                          ? 'rgba(138, 180, 248, 0.2)'
                          : 'var(--md-sys-color-surface-container)',
                        color: active ? 'var(--md-sys-color-primary)' : 'var(--fcp-text-muted)',
                        cursor: 'pointer',
                        lineHeight: 1.4,
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {state.effectsDrawerTab === 'effects' ? (
              <div className="fcp-drawer-grid">
                {filteredEffects.map((fx) => (
                  <div
                    key={fx.type}
                    className="fcp-effect-tile"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/x-fcp-effect', fx.type)}
                    onDoubleClick={() => {
                      const targetId = state.selectedClipIds[0] || primaryClips[0]?.id;
                      if (targetId) dispatch({ type: 'ADD_EFFECT', clipId: targetId, effectType: fx.type });
                    }}
                  >
                    <PresetPreviewThumb spec={{ kind: 'effect', effectType: fx.type }} alt={fx.name} />
                    <div style={{ fontWeight: 600, fontSize: 10.5 }}>{fx.name}</div>
                    <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>{fx.description}</div>
                  </div>
                ))}
                {filteredEffects.length === 0 && (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      textAlign: 'center',
                      padding: '24px 8px',
                      fontSize: 11,
                      color: 'var(--fcp-text-muted)',
                    }}
                  >
                    No effects match “{drawerSearch}”
                  </div>
                )}
              </div>
            ) : (
              <div className="fcp-drawer-grid">
                {filteredTransitions.map((tr) => (
                  <div
                    key={tr.type}
                    className="fcp-effect-tile"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/x-fcp-transition', tr.type)}
                    onDoubleClick={() => dispatch({ type: 'ADD_TRANSITION', transitionType: tr.type })}
                    style={
                      tr.featured
                        ? {
                            borderColor: 'rgba(192, 132, 252, 0.55)',
                            background:
                              'linear-gradient(180deg, rgba(192, 132, 252, 0.12) 0%, var(--md-sys-color-surface-container) 100%)',
                          }
                        : undefined
                    }
                  >
                    <PresetPreviewThumb
                      spec={{ kind: 'transition', transitionType: tr.type }}
                      alt={tr.name}
                    />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: 10.5 }}>{tr.name}</span>
                      {tr.featured && (
                        <span
                          style={{
                            fontSize: 8,
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 6,
                            background: 'rgba(192, 132, 252, 0.22)',
                            color: '#e9d5ff',
                            border: '1px solid rgba(192, 132, 252, 0.45)',
                            letterSpacing: '0.03em',
                          }}
                        >
                          Featured
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>{tr.description}</div>
                  </div>
                ))}
                {filteredTransitions.length === 0 && (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      textAlign: 'center',
                      padding: '24px 8px',
                      fontSize: 11,
                      color: 'var(--fcp-text-muted)',
                    }}
                  >
                    No transitions match “{drawerSearch}”
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Authentic FCP Right-Click Clip Context Menu (Viewport-Clamped) */}
      {ctxMenu && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 120 }}
          onClick={() => setCtxMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtxMenu(null);
          }}
        >
          <div
            ref={(el) => {
              if (!el) return;
              const rect = el.getBoundingClientRect();
              const pad = 8;
              let nextX = ctxMenu.x;
              let nextY = ctxMenu.y;
              if (rect.right > window.innerWidth - pad) {
                nextX = Math.max(pad, window.innerWidth - rect.width - pad);
              }
              if (rect.bottom > window.innerHeight - pad) {
                nextY = Math.max(pad, window.innerHeight - rect.height - pad);
              }
              if (nextX !== ctxMenu.x || nextY !== ctxMenu.y) {
                el.style.left = `${nextX}px`;
                el.style.top = `${nextY}px`;
              }
            }}
            style={{
              position: 'fixed',
              left: ctxMenu.x,
              top: ctxMenu.y,
              width: 228,
              maxHeight: 'calc(100vh - 16px)',
              overflowY: 'auto',
              background: 'var(--md-sys-color-surface-container-high)',
              border: '1px solid var(--md-sys-color-outline-variant)',
              borderRadius: 12,
              padding: 6,
              boxShadow: '0 18px 46px rgba(0,0,0,0.68)',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              animation: 'm3-dialog-enter 0.16s var(--md-spring-fast-spatial) both',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '4px 10px 6px',
                fontSize: 10,
                fontWeight: 700,
                color: 'var(--fcp-text-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {ctxMenu.clip.name}
            </div>
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'BLADE_AT', time: state.playhead, clipId: ctxMenu.clip.id });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Blade at Playhead</span>
              <span className="fcp-kbd">⌘B</span>
            </button>
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'start' });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Trim Start to Playhead</span>
              <span className="fcp-kbd">⌥[</span>
            </button>
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'end' });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Trim End to Playhead</span>
              <span className="fcp-kbd">⌥]</span>
            </button>
            {ctxMenu.clip.kind === 'video' && (
              <>
                <button
                  className="fcp-tree-item"
                  onClick={() => {
                    dispatch({ type: 'INSERT_FREEZE_FRAME', clipId: ctxMenu.clip.id });
                    setCtxMenu(null);
                  }}
                >
                  <span style={{ flex: 1 }}>Insert Freeze Frame</span>
                  <span className="fcp-kbd">⌥F</span>
                </button>
                <button
                  className="fcp-tree-item"
                  onClick={() => {
                    dispatch({ type: 'DETACH_AUDIO', clipId: ctxMenu.clip.id });
                    setCtxMenu(null);
                  }}
                >
                  <span style={{ flex: 1 }}>Detach Audio</span>
                  <span className="fcp-kbd">⌃⇧S</span>
                </button>
              </>
            )}
            {(ctxMenu.clip.audio.volumeKeyframes?.length ?? 0) > 0 && (
              <button
                className="fcp-tree-item"
                onClick={() => {
                  dispatch({
                    type: 'UPDATE_CLIP_AUDIO',
                    clipId: ctxMenu.clip.id,
                    patch: { volumeKeyframes: [] },
                  });
                  setCtxMenu(null);
                }}
              >
                <span style={{ flex: 1 }}>Reset Audio Keyframes</span>
              </button>
            )}
            {ctxMenu.clip.kind !== 'audio' && (
              <button
                className="fcp-tree-item"
                onClick={() => {
                  dispatch({ type: 'TOGGLE_CLIP_ANIMATION', clipId: ctxMenu.clip.id });
                  setCtxMenu(null);
                }}
              >
                <span style={{ flex: 1 }}>
                  {state.expandedAnimationClipIds.includes(ctxMenu.clip.id)
                    ? 'Hide Video Animation'
                    : 'Show Video Animation'}
                </span>
                <span className="fcp-kbd">⌃V</span>
              </button>
            )}
            {ctxMenu.clip.kind === 'compound' ? (
              <button
                className="fcp-tree-item"
                onClick={() => {
                  dispatch({ type: 'BREAK_APART_COMPOUND_CLIP', clipId: ctxMenu.clip.id });
                  setCtxMenu(null);
                }}
              >
                <span style={{ flex: 1 }}>Break Apart Clip Items</span>
                <span className="fcp-kbd">⇧⌘G</span>
              </button>
            ) : (
              <button
                className="fcp-tree-item"
                onClick={() => {
                  dispatch({ type: 'CREATE_COMPOUND_CLIP', clipIds: [ctxMenu.clip.id] });
                  setCtxMenu(null);
                }}
              >
                <span style={{ flex: 1 }}>New Compound Clip</span>
                <span className="fcp-kbd">⌥G</span>
              </button>
            )}

            {/* Assign Role Submenu */}
            {ctxMenu.clip.kind !== 'gap' && (
              <>
                <div style={{ height: 1, background: 'var(--md-sys-color-outline-variant)', margin: '3px 6px' }} />
                <div style={{ padding: '3px 10px 4px', fontSize: 9.5, fontWeight: 600, color: 'var(--fcp-text-muted)' }}>
                  Assign Role
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '0 8px 4px' }}>
                  {ALL_ROLES.map((r) => {
                    const meta = ROLE_META[r];
                    const active = getEffectiveRole(ctxMenu.clip) === r;
                    return (
                      <button
                        key={r}
                        onClick={() => {
                          dispatch({ type: 'SET_CLIP_ROLE', clipId: ctxMenu.clip.id, role: r });
                          setCtxMenu(null);
                        }}
                        style={{
                          fontSize: 9.5,
                          fontWeight: 600,
                          padding: '2px 7px',
                          borderRadius: 6,
                          border: active ? `1px solid ${meta.color}` : '1px solid var(--md-sys-color-outline-variant)',
                          background: active ? meta.bg : 'var(--md-sys-color-surface-container)',
                          color: active ? meta.color : 'var(--md-sys-color-on-surface)',
                          cursor: 'pointer',
                        }}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div style={{ height: 1, background: 'var(--md-sys-color-outline-variant)', margin: '3px 6px' }} />
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'COPY_CLIP' });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Copy Clip</span>
              <span className="fcp-kbd">⌘C</span>
            </button>
            {state.clipboardClip && (
              <button
                className="fcp-tree-item"
                onClick={() => {
                  dispatch({ type: 'PASTE_ATTRIBUTES' });
                  setCtxMenu(null);
                }}
              >
                <span style={{ flex: 1 }}>Paste Attributes</span>
                <span className="fcp-kbd">⇧⌘V</span>
              </button>
            )}
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'TOGGLE_DISABLE_SELECTED' });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>{ctxMenu.clip.disabled ? 'Enable Clip' : 'Disable Clip'}</span>
              <span className="fcp-kbd">V</span>
            </button>
            <div style={{ height: 1, background: 'var(--md-sys-color-outline-variant)', margin: '3px 6px' }} />
            <button
              className="fcp-tree-item"
              onClick={() => {
                dispatch({ type: 'DELETE_SELECTED', replaceWithGap: true });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Replace with Gap</span>
              <span className="fcp-kbd">⇧⌫</span>
            </button>
            <button
              className="fcp-tree-item"
              style={{ color: '#ff6b6b' }}
              onClick={() => {
                dispatch({ type: 'DELETE_SELECTED', replaceWithGap: false });
                setCtxMenu(null);
              }}
            >
              <span style={{ flex: 1 }}>Magnetic Ripple Delete</span>
              <span className="fcp-kbd">⌫</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
