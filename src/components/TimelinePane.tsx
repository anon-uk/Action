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
  Magnet,
  MousePointer2,
  MoveHorizontal,
  ScanLine,
  Scissors,
  Sparkles,
  SquareSplitHorizontal,
  Subtitles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { WaveformCanvas } from './WaveformCanvas';
import { ProSlider } from './ProSlider';
import { PresetPreviewThumb } from './PresetPreviewThumb';
import { EFFECTS_CATALOG, TRANSITIONS_CATALOG } from '../utils/catalog';
import { importLocalFile } from '../utils/demoMedia';
import { getProjectDuration } from '../engine/exporter';
import { transcribeTimelineToCaptions, type TranscribeProgress } from '../engine/transcriber';
import { parseSrt, serializeSrt } from '../utils/srt';
import { clamp, formatTimecode } from '../utils/timecode';
import type { KeyframeEasing, TimelineClip, TimelineTool } from '../types/editor';

const TOOLS: { id: TimelineTool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'A', icon: <MousePointer2 size={12} /> },
  { id: 'trim', label: 'Trim', key: 'T', icon: <MoveHorizontal size={12} /> },
  { id: 'position', label: 'Position', key: 'P', icon: <ArrowDownToLine size={12} /> },
  { id: 'range', label: 'Range Selection', key: 'R', icon: <ScanLine size={12} /> },
  { id: 'blade', label: 'Blade', key: 'B', icon: <Scissors size={12} /> },
  { id: 'zoom', label: 'Zoom', key: 'Z', icon: <ZoomIn size={12} /> },
  { id: 'hand', label: 'Hand', key: 'H', icon: <Hand size={12} /> },
];

export const TimelinePane: React.FC = () => {
  const { state, dispatch, activeProject, selectedAsset, selectedClip } = useEditor();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const [dragHoverClipId, setDragHoverClipId] = useState<string | null>(null);
  const [isTimelineDragOver, setIsTimelineDragOver] = useState(false);
  const [draggingPrimaryId, setDraggingPrimaryId] = useState<string | null>(null);
  const [magneticInsertTime, setMagneticInsertTime] = useState<number | null>(null);
  const [retimeMenuOpen, setRetimeMenuOpen] = useState(false);
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [captionsMenuOpen, setCaptionsMenuOpen] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState<TranscribeProgress | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clip: TimelineClip } | null>(null);
  const [viewportW, setViewportW] = useState<number>(1800);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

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
    const sync = () => setViewportW(Math.max(800, el.clientWidth));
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

  const primaryTop = 22 + maxPositiveLane * (connectedH + laneGap);
  const totalHeight = primaryTop + clipH + 26 + maxNegativeLane * (connectedH + laneGap) + 40;

  const getLaneTop = (lane: number) => {
    if (lane === 0) return primaryTop;
    if (lane > 0) return primaryTop - lane * (connectedH + laneGap);
    return primaryTop + clipH + 16 + (Math.abs(lane) - 1) * (connectedH + laneGap);
  };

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

  const snapTime = (rawTime: number): number => {
    if (!state.snappingEnabled) return Math.max(0, rawTime);
    const threshold = 9 / pxPerSec;
    for (const pt of snapPoints) {
      if (Math.abs(pt - rawTime) <= threshold) return pt;
    }
    return Math.max(0, rawTime);
  };

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, x / pxPerSec);
  };

  // Ruler scrubbing
  const handleRulerMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const seek = (cx: number) => {
      dispatch({ type: 'SET_PLAYHEAD', time: snapTime(clientXToTime(cx)) });
    };
    seek(e.clientX);
    const onMove = (ev: MouseEvent) => seek(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Timeline skimming
  const handleTimelineMouseMove = (e: React.MouseEvent) => {
    if (!state.skimmingEnabled) return;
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
    dispatch({ type: 'PUSH_HISTORY' });
    let prevX = e.clientX;
    const isRollMode = state.activeTool === 'trim' && clip.lane === 0;
    const pIdx = isRollMode ? primaryClips.findIndex((c) => c.id === clip.id) : -1;
    const adjacentClip =
      isRollMode && pIdx !== -1
        ? edge === 'right'
          ? primaryClips[pIdx + 1]
          : primaryClips[pIdx - 1]
        : undefined;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - prevX;
      const dt = dx / pxPerSec;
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
        prevX = ev.clientX;
      }
    };
    const onUp = () => {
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

  // Direct on-clip Audio Volume Bar drag
  const startVolumeDrag = (e: React.MouseEvent, clip: TimelineClip) => {
    e.stopPropagation();
    e.preventDefault();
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

  // Direct on-clip Fade In / Fade Out corner handle drag
  const startFadeDrag = (e: React.MouseEvent, clip: TimelineClip, edge: 'in' | 'out') => {
    e.stopPropagation();
    e.preventDefault();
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

  // Timeline background click or Range Selection (R tool) drag or Hand (H tool) pan
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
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
        const curT = snapTime(clientXToTime(ev.clientX));
        dispatch({
          type: 'SET_TIMELINE_RANGE',
          range: { start: Math.min(anchorT, curT), end: Math.max(anchorT, curT) },
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (e.target === e.currentTarget) {
      dispatch({ type: 'SELECT_CLIPS', clipIds: [] });
      dispatch({ type: 'SELECT_TRANSITION', transitionId: null });
      dispatch({ type: 'SET_TIMELINE_RANGE', range: null });
      dispatch({ type: 'SET_PLAYHEAD', time: snapTime(clientXToTime(e.clientX)) });
    }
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

    const startX = e.clientX;
    const origStart = clip.startTime;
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
        const nextStart = snapTime(origStart + dx / pxPerSec);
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
      }
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraggingPrimaryId(null);
      setMagneticInsertTime(null);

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
      const rect = e.currentTarget.getBoundingClientRect();
      const relY = e.clientY - rect.top - 28; // account for sticky ruler height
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
    const fit = clamp((el.clientWidth - 40) / dur, 14, 180);
    dispatch({ type: 'SET_ZOOM', zoom: fit });
  };

  const assetMap = useMemo(() => new Map(state.assets.map((a) => [a.id, a])), [state.assets]);

  const tickStep = pxPerSec >= 110 ? 1 : pxPerSec >= 45 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= totalSeconds; s += tickStep) ticks.push(s);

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

          {/* Captions & On-Device Whisper AI Menu (Phase 6) */}
          <div style={{ position: 'relative' }}>
            <button
              id="btn-captions-menu"
              className={`fcp-icon-btn ${captionsMenuOpen || (activeProject.captions?.length ?? 0) > 0 ? 'active' : ''}`}
              title="Captions & On-Device Whisper AI"
              onClick={() => {
                setCaptionsMenuOpen((v) => !v);
                setToolMenuOpen(false);
                setRetimeMenuOpen(false);
              }}
            >
              <Subtitles size={13} />
              {(activeProject.captions?.length ?? 0) > 0 && (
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
                  disabled={(activeProject.captions?.length ?? 0) === 0}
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
          <aside className="fcp-timeline-index">
            <div className="fcp-pane-header">
              <span style={{ fontWeight: 600, fontSize: 11 }}>Timeline Index</span>
              <span style={{ fontSize: 10, color: 'var(--fcp-text-muted)' }}>
                {activeProject.clips.length} clips
              </span>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 6 }}>
              {activeProject.clips
                .slice()
                .sort((a, b) => a.startTime - b.startTime)
                .map((clip) => (
                  <button
                    key={clip.id}
                    className={`fcp-tree-item ${state.selectedClipIds.includes(clip.id) ? 'active' : ''}`}
                    onClick={() => {
                      dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
                      dispatch({ type: 'SET_PLAYHEAD', time: clip.startTime });
                    }}
                  >
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, opacity: 0.7, flexShrink: 0 }}>
                      {formatTimecode(clip.startTime, activeProject.fps).slice(3)}
                    </span>
                    <span>{clip.name}</span>
                  </button>
                ))}
            </div>
          </aside>
        )}

        {/* Scrollable Magnetic Timeline */}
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
          {/* Sticky Timecode Ruler */}
          <div className="fcp-ruler" style={{ width: timelineWidth }} onMouseDown={handleRulerMouseDown}>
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
                    m.color === 'green' ? '#6dd58c' : m.color === 'red' ? '#ff5c62' : '#8ab4f8',
                  clipPath: 'polygon(0 0, 100% 0, 100% 65%, 50% 100%, 0 65%)',
                  cursor: 'pointer',
                  zIndex: 18,
                }}
              />
            ))}
          </div>

          {/* Clips & Storyline Canvas */}
          <div
            className="fcp-timeline-canvas-area"
            style={{ width: timelineWidth, height: totalHeight }}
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
              const height = clip.lane === 0 ? clipH : connectedH;
              const hasKeyframes = Object.values(clip.transform.keyframes).some(
                (arr) => arr && arr.length > 0
              );
              const isRetimed = clip.speed !== 1 || clip.reversed;
              const hasAudioStrip = Boolean(asset && asset.waveform.length > 0);
              // Map volumeDb (-60..+12) to vertical % inside waveform strip
              const volPct = clamp(((clip.audio.volumeDb + 60) / 72) * 100, 6, 94);
              const fadeInPx = clamp(clip.audio.fadeIn * pxPerSec, 0, width / 2);
              const fadeOutPx = clamp(clip.audio.fadeOut * pxPerSec, 0, width / 2);

              return (
                <div
                  key={clip.id}
                  className={`fcp-tl-clip ${clip.kind} ${isSelected ? 'selected' : ''} ${
                    clip.disabled ? 'disabled' : ''
                  }`}
                  style={{
                    left,
                    top,
                    width,
                    height,
                    opacity: draggingPrimaryId === clip.id ? 0.6 : undefined,
                    transform: draggingPrimaryId === clip.id ? 'scale(0.98)' : undefined,
                    outline: dragHoverClipId === clip.id ? '2px dashed var(--md-sys-color-primary)' : undefined,
                  }}
                  onMouseDown={(e) => handleClipMouseDown(e, clip)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dispatch({ type: 'SELECT_CLIPS', clipIds: [clip.id] });
                    setCtxMenu({
                      x: Math.max(8, Math.min(window.innerWidth - 232, e.clientX)),
                      y: Math.max(8, Math.min(window.innerHeight - 430, e.clientY)),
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
                  <div className="fcp-tl-clip-header">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {clip.kind === 'title' && clip.title ? `T: ${clip.title.text}` : clip.name}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, opacity: 0.9, flexShrink: 0 }}>
                      {clip.effects.length > 0 && <span>FX:{clip.effects.length}</span>}
                      {hasKeyframes && <span style={{ color: '#f7c948' }}>◆</span>}
                      {width >= 92 && (
                        <span style={{ fontFamily: 'var(--font-mono)', opacity: 0.78 }}>
                          {clip.duration.toFixed(1)}s
                        </span>
                      )}
                    </span>
                  </div>

                  {/* Body: Filmstrip Thumbnails & Interactive Audio Waveform */}
                  {clip.kind !== 'gap' && (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
                      {asset && asset.thumbnails.length > 0 && clip.kind !== 'audio' && (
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
                            heightPx={
                              clip.kind === 'audio'
                                ? Math.max(20, height - (isRetimed ? 33 : 20))
                                : Math.max(14, Math.round((height - (isRetimed ? 33 : 20)) * 0.38))
                            }
                            volumeDb={clip.audio.volumeDb}
                            fadeInSec={clip.audio.fadeIn}
                            fadeOutSec={clip.audio.fadeOut}
                            durationSec={clip.duration}
                            sourceInSec={clip.sourceIn}
                            sourceDurationSec={clip.sourceDuration}
                            muted={clip.audio.muted}
                            showClipping={state.settings.showWaveformClipping}
                            isAudioOnly={clip.kind === 'audio'}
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

                          {/* Direct On-Clip Draggable Volume Line */}
                          <div
                            title={`Volume: ${clip.audio.volumeDb.toFixed(1)} dB — Drag up/down to adjust`}
                            onMouseDown={(e) => startVolumeDrag(e, clip)}
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: `${volPct}%`,
                              height: 5,
                              marginBottom: -2,
                              cursor: 'ns-resize',
                              display: 'flex',
                              alignItems: 'center',
                              zIndex: 7,
                            }}
                          >
                            <div style={{ width: '100%', height: 1.5, background: 'rgba(255,255,255,0.85)' }} />
                          </div>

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

            {/* Captions / Subtitles Lane (Phase 6) */}
            {(activeProject.captions || []).map((cue) => {
              const leftPx = cue.startTime * pxPerSec;
              const widthPx = Math.max(28, (cue.endTime - cue.startTime) * pxPerSec);
              const isSelected = state.selectedCaptionId === cue.id;
              return (
                <div
                  key={cue.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    dispatch({ type: 'SELECT_CAPTION', captionId: cue.id });
                    const startX = e.clientX;
                    const origStart = cue.startTime;
                    const dur = cue.endTime - cue.startTime;
                    const onMove = (ev: MouseEvent) => {
                      const nextStart = Math.max(0, origStart + (ev.clientX - startX) / pxPerSec);
                      dispatch({
                        type: 'UPDATE_CAPTION',
                        captionId: cue.id,
                        patch: { startTime: Number(nextStart.toFixed(2)), endTime: Number((nextStart + dur).toFixed(2)) },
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
                    top: 14,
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

            {/* Transitions Pills on Primary Storyline Cut Points */}
            {activeProject.transitions.map((tr) => {
              const outClip = primaryClips.find((c) => c.id === tr.afterClipId);
              if (!outClip) return null;
              const cutTime = outClip.startTime + outClip.duration;
              const wPx = Math.max(48, tr.duration * pxPerSec);
              const leftPx = cutTime * pxPerSec - wPx / 2;
              const isSelected = state.selectedTransitionId === tr.id;
              const shortLabel =
                tr.type === 'cross-dissolve'
                  ? 'Dissolve'
                  : tr.type === 'dip-to-black'
                  ? 'Dip Blk'
                  : tr.type === 'dip-to-white'
                  ? 'Dip Wht'
                  : tr.type === 'slide-left'
                  ? 'Slide'
                  : tr.type === 'wipe-right'
                  ? 'Wipe'
                  : 'Zoom';
              return (
                <div
                  key={tr.id}
                  className={`fcp-transition-pill ${isSelected ? 'selected' : ''}`}
                  style={{
                    left: leftPx,
                    top: primaryTop + clipH / 2 - 11,
                    width: wPx,
                  }}
                  title={`${tr.name} (${tr.duration.toFixed(2)}s) — Click to inspect or Backspace to remove`}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    dispatch({ type: 'SELECT_TRANSITION', transitionId: tr.id });
                  }}
                >
                  {wPx >= 96 ? tr.name : shortLabel}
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

        {/* Authentic FCP Effects & Transitions Right Drawer */}
        {state.showEffectsDrawer && (
          <aside className="fcp-effects-drawer">
            <div className="fcp-pane-header">
              <span style={{ fontWeight: 600, fontSize: 11 }}>
                {state.effectsDrawerTab === 'effects' ? 'Video Effects' : 'Transitions'}
              </span>
              <span style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>Drag or 2×Click</span>
            </div>

            {state.effectsDrawerTab === 'effects' ? (
              <div className="fcp-drawer-grid">
                {EFFECTS_CATALOG.map((fx) => (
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
              </div>
            ) : (
              <div className="fcp-drawer-grid">
                {TRANSITIONS_CATALOG.map((tr) => (
                  <div
                    key={tr.type}
                    className="fcp-effect-tile"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/x-fcp-transition', tr.type)}
                    onDoubleClick={() => dispatch({ type: 'ADD_TRANSITION', transitionType: tr.type })}
                  >
                    <PresetPreviewThumb spec={{ kind: 'transition', transitionType: tr.type }} alt={tr.name} />
                    <div style={{ fontWeight: 600, fontSize: 10.5 }}>{tr.name}</div>
                    <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)' }}>{tr.description}</div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Authentic FCP Right-Click Clip Context Menu (Material 3 Expressive) */}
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
              width: 222,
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
            <div style={{ padding: '4px 10px 6px', fontSize: 10, fontWeight: 700, color: 'var(--fcp-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
