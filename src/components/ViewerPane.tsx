import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Crop,
  Maximize2,
  Move,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  SplitSquareHorizontal,
  SquareDashed,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { VideoScopes } from './VideoScopes';
import {
  pauseAllVideoElements,
  renderBrowserAssetFrame,
  renderTimelineFrame,
} from '../engine/renderer';
import { audioEngine, type StereoMeterLevels } from '../engine/audioEngine';
import { getProjectDuration } from '../engine/exporter';
import { clamp, formatTimecode, parseTimecode } from '../utils/timecode';

export const ViewerPane: React.FC = () => {
  const { state, dispatch, activeProject, selectedClip } = useEditor();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [vuLevels, setVuLevels] = useState<StereoMeterLevels>({
    left: 0,
    right: 0,
    peakHoldL: 0,
    peakHoldR: 0,
    clippedL: false,
    clippedR: false,
  });
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [editingTc, setEditingTc] = useState(false);
  const [tcDraft, setTcDraft] = useState('');

  // Keep refs for the 60fps animation loop so it never tears down on minor state updates
  const stateRef = useRef(state);
  const projectRef = useRef(activeProject);
  stateRef.current = state;
  projectRef.current = activeProject;

  // Preload audio assets when assets change
  useEffect(() => {
    state.assets.forEach((a) => {
      if (a.hasAudio && a.srcUrl) {
        audioEngine.preloadAsset(a);
      }
    });
  }, [state.assets]);

  // Main 60fps playback & render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const s = stateRef.current;
      const proj = projectRef.current;
      const projDuration = Math.max(0.5, getProjectDuration(proj));

      let currentTime = s.playhead;

      if (s.isPlaying) {
        currentTime = s.playhead + dt * s.playbackRate;
        if (currentTime >= projDuration) {
          if (s.loopPlayback) {
            currentTime = 0;
            dispatch({ type: 'SET_PLAYHEAD', time: 0 });
          } else {
            currentTime = projDuration;
            dispatch({ type: 'SET_PLAYHEAD', time: projDuration });
            dispatch({ type: 'SET_PLAYING', isPlaying: false });
          }
        } else if (currentTime < 0) {
          currentTime = 0;
          dispatch({ type: 'SET_PLAYHEAD', time: 0 });
          dispatch({ type: 'SET_PLAYING', isPlaying: false });
        } else {
          dispatch({ type: 'SET_PLAYHEAD', time: currentTime });
        }
      }

      // Sync WebAudio engine (with master limiter setting)
      audioEngine.syncPlayback(
        proj,
        s.assets,
        currentTime,
        s.isPlaying,
        s.playbackRate,
        s.soloEnabled,
        s.selectedClipIds,
        s.settings.masterLimiter
      );

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const renderOpts = s.splitCompareEnabled ? { splitCompareX: s.splitCompareX } : undefined;
          if (!s.isPlaying && s.skimmingEnabled && s.skimmerSource === 'browser' && s.skimmerAssetId) {
            const asset = s.assets.find((a) => a.id === s.skimmerAssetId);
            if (asset) {
              renderBrowserAssetFrame(ctx, asset, s.skimmerTime, w, h);
            }
          } else if (!s.isPlaying && s.skimmingEnabled && s.skimmerSource === 'timeline') {
            renderTimelineFrame(ctx, proj, s.assets, s.skimmerTime, w, h, false, renderOpts);
          } else {
            renderTimelineFrame(ctx, proj, s.assets, currentTime, w, h, s.isPlaying, renderOpts);
          }
        }
      }

      // Update Peak-Hold VU meter
      setVuLevels(audioEngine.getLevels(s.isPlaying));

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      audioEngine.stopAll();
      pauseAllVideoElements();
    };
  }, [dispatch]);

  const isSkimming = !state.isPlaying && state.skimmingEnabled && state.skimmerSource !== 'none';
  const displayTime = isSkimming ? state.skimmerTime : state.playhead;

  // On-screen drag handler for Transform Reposition (with Snap-to-Center guides)
  const handleOverlayDrag = (e: React.MouseEvent) => {
    if (state.viewerOverlay !== 'transform' || !selectedClip) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = selectedClip.transform.x;
    const origY = selectedClip.transform.y;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = 1920 / Math.max(1, rect.width);
    const scaleY = 1080 / Math.max(1, rect.height);

    const onMove = (ev: MouseEvent) => {
      let nextX = Math.round(origX + (ev.clientX - startX) * scaleX);
      let nextY = Math.round(origY + (ev.clientY - startY) * scaleY);
      const snapX = Math.abs(nextX) <= 14;
      const snapY = Math.abs(nextY) <= 14;
      if (snapX) nextX = 0;
      if (snapY) nextY = 0;
      setSnapGuides({ x: snapX, y: snapY });
      dispatch({
        type: 'UPDATE_CLIP_TRANSFORM',
        clipId: selectedClip.id,
        patch: { x: nextX, y: nextY },
      });
    };
    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Interactive Corner Scale handle drag
  const startCornerScaleDrag = (e: React.MouseEvent, cornerSignX: number, cornerSignY: number) => {
    if (!selectedClip) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origScale = selectedClip.transform.scaleX;
    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) * cornerSignX;
      const dy = (ev.clientY - startY) * cornerSignY;
      const delta = (dx + dy) * 0.45;
      const next = Math.round(clamp(origScale + delta, 10, 400));
      dispatch({
        type: 'UPDATE_CLIP_TRANSFORM',
        clipId: selectedClip.id,
        patch: { scaleX: next, scaleY: next },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Interactive Rotation handle drag
  const startRotateDrag = (e: React.MouseEvent) => {
    if (!selectedClip || !canvasWrapRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = canvasWrapRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const onMove = (ev: MouseEvent) => {
      const angle = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
      const normalized = Math.round(((angle + 180) % 360) - 180);
      dispatch({
        type: 'UPDATE_CLIP_TRANSFORM',
        clipId: selectedClip.id,
        patch: { rotation: Math.abs(normalized) <= 3 ? 0 : normalized },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Interactive Crop edge drag
  const startCropEdgeDrag = (e: React.MouseEvent, edge: 'left' | 'right' | 'top' | 'bottom') => {
    if (!selectedClip || !canvasWrapRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = canvasWrapRef.current.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      let val = 0;
      if (edge === 'left') val = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      if (edge === 'right') val = ((rect.right - ev.clientX) / Math.max(1, rect.width)) * 100;
      if (edge === 'top') val = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      if (edge === 'bottom') val = ((rect.bottom - ev.clientY) / Math.max(1, rect.height)) * 100;
      dispatch({
        type: 'UPDATE_CLIP_CROP',
        clipId: selectedClip.id,
        patch: { [edge]: Math.round(clamp(val, 0, 50)) },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Interactive Before/After Compare Wipe divider drag
  const startSplitCompareDrag = (e: React.MouseEvent) => {
    if (!canvasWrapRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = canvasWrapRef.current.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const ratio = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0.05, 0.95);
      dispatch({ type: 'SET_SPLIT_COMPARE_X', x: ratio });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const jumpPrevEdit = () => {
    const cuts = activeProject.clips
      .filter((c) => c.lane === 0)
      .flatMap((c) => [c.startTime, c.startTime + c.duration])
      .filter((t) => t < state.playhead - 0.04)
      .sort((a, b) => b - a);
    dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] ?? 0 });
  };

  const jumpNextEdit = () => {
    const cuts = activeProject.clips
      .filter((c) => c.lane === 0)
      .flatMap((c) => [c.startTime, c.startTime + c.duration])
      .filter((t) => t > state.playhead + 0.04)
      .sort((a, b) => a - b);
    if (cuts[0] !== undefined) dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] });
  };

  const zoomScale =
    state.viewerZoom === '50'
      ? 0.5
      : state.viewerZoom === '100'
      ? 1
      : state.viewerZoom === '200'
      ? 1.5
      : 1;

  return (
    <section className="fcp-pane fcp-viewer-pane">
      {/* Top Viewer Bar */}
      <div className="fcp-pane-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 11 }}>Viewer</span>
          {state.isPlaying && state.playbackRate !== 1 && (
            <span
              style={{
                fontSize: 10,
                padding: '1px 5px',
                borderRadius: 3,
                background: 'rgba(245,196,61,0.2)',
                color: '#f5c43d',
                fontFamily: 'var(--font-mono)',
              }}
            >
              {state.playbackRate > 0 ? `${state.playbackRate}x` : `${state.playbackRate}x REV`}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            id="btn-toggle-scopes"
            className={`fcp-icon-btn ${state.showVideoScopes ? 'active' : ''}`}
            title="Show/Hide Video Scopes (⌘7)"
            onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'scopes' })}
          >
            <Activity size={13} />
            <span>Scopes</span>
          </button>
          <button
            id="btn-split-compare"
            className={`fcp-icon-btn ${state.splitCompareEnabled ? 'active' : ''}`}
            title="Before / After Color Grade Split Compare"
            onClick={() => dispatch({ type: 'TOGGLE_SPLIT_COMPARE' })}
          >
            <SplitSquareHorizontal size={13} />
          </button>
          <button
            className={`fcp-icon-btn ${state.showSafeZones ? 'active' : ''}`}
            title="Show Title/Action Safe Zones"
            onClick={() => dispatch({ type: 'TOGGLE_SAFE_ZONES' })}
          >
            <SquareDashed size={13} />
          </button>
          <select
            className="fcp-select"
            value={state.viewerZoom}
            onChange={(e) =>
              dispatch({
                type: 'SET_VIEWER_ZOOM',
                zoom: e.target.value as 'fit' | '50' | '100' | '200',
              })
            }
          >
            <option value="fit">Fit</option>
            <option value="50">50%</option>
            <option value="100">100%</option>
            <option value="200">200%</option>
          </select>
        </div>
      </div>

      {/* Canvas Stage (+ Optional FCP Side-by-Side Video Scopes) */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {state.showVideoScopes && (
          <VideoScopes
            sourceCanvasRef={canvasRef}
            mode={state.scopeMode}
            onModeChange={(mode) => dispatch({ type: 'SET_SCOPE_MODE', mode })}
          />
        )}
        <div
          className="fcp-viewer-stage"
          style={
            state.settings.viewerBackground === 'slate'
              ? { background: '#1c1e24' }
              : state.settings.viewerBackground === 'checkerboard'
              ? {
                  backgroundColor: '#1a1a1d',
                  backgroundImage:
                    'linear-gradient(45deg, #252529 25%, transparent 25%), linear-gradient(-45deg, #252529 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #252529 75%), linear-gradient(-45deg, transparent 75%, #252529 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                }
              : undefined
          }
        >
        <div
          ref={canvasWrapRef}
          className="fcp-viewer-canvas-wrap"
          style={{
            transform: state.viewerZoom === 'fit' ? undefined : `scale(${zoomScale})`,
            cursor: state.viewerOverlay === 'transform' ? 'move' : 'default',
          }}
          onMouseDown={handleOverlayDrag}
        >
          <canvas
            ref={canvasRef}
            width={state.settings.playbackQuality === 'performance' ? 640 : 960}
            height={
              Math.round(
                (state.settings.playbackQuality === 'performance' ? 640 : 960) *
                  (activeProject.height / Math.max(1, activeProject.width))
              )
            }
            className="fcp-viewer-canvas"
          />

          {/* Skimmer source indicator */}
          {isSkimming && (
            <div className="fcp-viewer-badge">
              {state.skimmerSource === 'browser' ? 'BROWSER SKIM' : 'TIMELINE SKIM'}
            </div>
          )}

          {/* Before / After Color Compare Wipe Divider */}
          {state.splitCompareEnabled && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 14 }}>
              <div
                style={{
                  position: 'absolute',
                  left: 8,
                  top: 8,
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 6,
                  background: 'rgba(0,0,0,0.68)',
                  color: '#d4d6dc',
                }}
              >
                ORIGINAL
              </div>
              <div
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 8,
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 6,
                  background: 'rgba(0,0,0,0.68)',
                  color: 'var(--md-sys-color-primary)',
                }}
              >
                GRADED
              </div>
              <div
                onMouseDown={startSplitCompareDrag}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${state.splitCompareX * 100}%`,
                  width: 14,
                  marginLeft: -7,
                  cursor: 'ew-resize',
                  pointerEvents: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div style={{ width: 2, height: '100%', background: '#ffffff', boxShadow: '0 0 6px rgba(0,0,0,0.85)' }} />
                <div
                  style={{
                    position: 'absolute',
                    width: 18,
                    height: 28,
                    borderRadius: 999,
                    background: '#ffffff',
                    color: '#111',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.6)',
                  }}
                >
                  ⇄
                </div>
              </div>
            </div>
          )}

          {/* Title / Action Safe Zones */}
          {state.showSafeZones && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div
                style={{
                  position: 'absolute',
                  inset: '5%',
                  border: '1px dashed rgba(255,255,255,0.35)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: '10%',
                  border: '1px dashed rgba(245,196,61,0.45)',
                }}
              />
            </div>
          )}

          {/* Composition Framing Guides */}
          {state.settings.viewerGridOverlay === 'thirds' && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.22)' }} />
              <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.22)' }} />
              <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.22)' }} />
              <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.22)' }} />
            </div>
          )}
          {state.settings.viewerGridOverlay === 'golden' && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div style={{ position: 'absolute', left: '38.2%', top: 0, bottom: 0, width: 1, background: 'rgba(251,188,5,0.3)' }} />
              <div style={{ position: 'absolute', left: '61.8%', top: 0, bottom: 0, width: 1, background: 'rgba(251,188,5,0.3)' }} />
              <div style={{ position: 'absolute', top: '38.2%', left: 0, right: 0, height: 1, background: 'rgba(251,188,5,0.3)' }} />
              <div style={{ position: 'absolute', top: '61.8%', left: 0, right: 0, height: 1, background: 'rgba(251,188,5,0.3)' }} />
            </div>
          )}
          {state.settings.viewerGridOverlay === 'crosshair' && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.22)' }} />
              <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.22)' }} />
            </div>
          )}

          {/* Snap-to-Center Alignment Guides while dragging */}
          {snapGuides.x && (
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1.5, background: '#f7c948', pointerEvents: 'none', zIndex: 16 }} />
          )}
          {snapGuides.y && (
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1.5, background: '#f7c948', pointerEvents: 'none', zIndex: 16 }} />
          )}

          {/* Interactive On-Screen Transform Overlay (Scale Corners + Rotate Handle) */}
          {state.viewerOverlay === 'transform' && selectedClip && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                border: '1.5px solid #3a82f6',
                pointerEvents: 'none',
                zIndex: 12,
              }}
            >
              {/* Center pivot dot */}
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  border: '2px solid #3a82f6',
                  background: '#fff',
                  transform: 'translate(-50%, -50%)',
                }}
              />
              {/* 4 Draggable Corner Scale Handles */}
              {(
                [
                  ['top', 'left', -1, -1, 'nwse-resize'],
                  ['top', 'right', 1, -1, 'nesw-resize'],
                  ['bottom', 'left', -1, 1, 'nesw-resize'],
                  ['bottom', 'right', 1, 1, 'nwse-resize'],
                ] as const
              ).map(([vPos, hPos, sx, sy, cursor]) => (
                <div
                  key={`${vPos}-${hPos}`}
                  onMouseDown={(e) => startCornerScaleDrag(e, sx, sy)}
                  title="Drag corner to scale"
                  style={{
                    position: 'absolute',
                    [vPos]: -5,
                    [hPos]: -5,
                    width: 11,
                    height: 11,
                    borderRadius: 3,
                    background: '#ffffff',
                    border: '2px solid #3a82f6',
                    cursor,
                    pointerEvents: 'auto',
                  }}
                />
              ))}
              {/* Top Rotation Handle */}
              <div
                onMouseDown={startRotateDrag}
                title="Drag to rotate clip"
                style={{
                  position: 'absolute',
                  top: 8,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: '#3a82f6',
                  border: '2px solid #ffffff',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
              />
              <div
                className="fcp-viewer-badge"
                style={{
                  color: '#6ab0ff',
                  top: 'auto',
                  bottom: 10,
                  left: '50%',
                  transform: 'translateX(-50%)',
                }}
              >
                X:{selectedClip.transform.x} Y:{selectedClip.transform.y} • {selectedClip.transform.scaleX}% • {selectedClip.transform.rotation}°
              </div>
            </div>
          )}

          {/* Interactive Draggable Crop Overlay with Visible Edge Grip Handles */}
          {state.viewerOverlay === 'crop' && selectedClip && (
            <div
              style={{
                position: 'absolute',
                left: `${selectedClip.crop.left}%`,
                right: `${selectedClip.crop.right}%`,
                top: `${selectedClip.crop.top}%`,
                bottom: `${selectedClip.crop.bottom}%`,
                border: '2px solid #f5c43d',
                pointerEvents: 'none',
                zIndex: 12,
              }}
            >
              <div
                onMouseDown={(e) => startCropEdgeDrag(e, 'left')}
                title="Drag left crop edge"
                style={{ position: 'absolute', left: -7, top: '50%', transform: 'translateY(-50%)', width: 14, height: 34, cursor: 'ew-resize', pointerEvents: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <div style={{ width: 4, height: 24, borderRadius: 99, background: '#f5c43d', boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }} />
              </div>
              <div
                onMouseDown={(e) => startCropEdgeDrag(e, 'right')}
                title="Drag right crop edge"
                style={{ position: 'absolute', right: -7, top: '50%', transform: 'translateY(-50%)', width: 14, height: 34, cursor: 'ew-resize', pointerEvents: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <div style={{ width: 4, height: 24, borderRadius: 99, background: '#f5c43d', boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }} />
              </div>
              <div
                onMouseDown={(e) => startCropEdgeDrag(e, 'top')}
                title="Drag top crop edge"
                style={{ position: 'absolute', top: -7, left: '50%', transform: 'translateX(-50%)', width: 34, height: 14, cursor: 'ns-resize', pointerEvents: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <div style={{ width: 24, height: 4, borderRadius: 99, background: '#f5c43d', boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }} />
              </div>
              <div
                onMouseDown={(e) => startCropEdgeDrag(e, 'bottom')}
                title="Drag bottom crop edge"
                style={{ position: 'absolute', bottom: -7, left: '50%', transform: 'translateX(-50%)', width: 34, height: 14, cursor: 'ns-resize', pointerEvents: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <div style={{ width: 24, height: 4, borderRadius: 99, background: '#f5c43d', boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }} />
              </div>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Authentic FCP Viewer Bottom Transport & Timecode Dashboard */}
      <div className="fcp-viewer-bottom">
        {/* Left: Transform / Crop Overlays */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            id="btn-viewer-transform"
            className={`fcp-icon-btn ${state.viewerOverlay === 'transform' ? 'active' : ''}`}
            title="Transform On-Screen Controls (⇧T)"
            onClick={() => dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'transform' })}
          >
            <Move size={13} />
          </button>
          <button
            id="btn-viewer-crop"
            className={`fcp-icon-btn ${state.viewerOverlay === 'crop' ? 'active' : ''}`}
            title="Crop On-Screen Controls (⇧C)"
            onClick={() => dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'crop' })}
          >
            <Crop size={13} />
          </button>
        </div>

        {/* Center: M3 Expressive Floating Transport Pill + OLED Timecode Dashboard */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="m3-transport-pill">
            <button className="fcp-icon-btn" title="Previous Edit (↑)" onClick={jumpPrevEdit}>
              <SkipBack size={13} />
            </button>
            <button
              id="btn-transport-play"
              className={`m3-play-fab ${state.isPlaying ? 'playing' : ''}`}
              title="Play / Pause (Space or K/L)"
              onClick={() => dispatch({ type: 'SET_PLAYING', isPlaying: !state.isPlaying })}
            >
              {state.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <button className="fcp-icon-btn" title="Next Edit (↓)" onClick={jumpNextEdit}>
              <SkipForward size={13} />
            </button>
            <button
              className={`fcp-icon-btn ${state.loopPlayback ? 'active' : ''}`}
              title="Loop Playback (⌘L)"
              onClick={() => dispatch({ type: 'TOGGLE_LOOP' })}
            >
              <Repeat size={12} />
            </button>
          </div>

          {editingTc ? (
            <input
              autoFocus
              className="fcp-timecode-display"
              value={tcDraft}
              onChange={(e) => setTcDraft(e.target.value)}
              onBlur={() => {
                const parsed = parseTimecode(tcDraft, activeProject.fps);
                if (parsed !== null) dispatch({ type: 'SET_PLAYHEAD', time: parsed });
                setEditingTc(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = parseTimecode(tcDraft, activeProject.fps);
                  if (parsed !== null) dispatch({ type: 'SET_PLAYHEAD', time: parsed });
                  setEditingTc(false);
                } else if (e.key === 'Escape') {
                  setEditingTc(false);
                }
              }}
            />
          ) : (
            <div
              id="viewer-timecode"
              className={`fcp-timecode-display ${isSkimming ? 'skimming' : ''}`}
              title="Click to jump to Timecode (⌃P)"
              onClick={() => {
                setTcDraft(formatTimecode(state.playhead, activeProject.fps));
                setEditingTc(true);
              }}
            >
              {state.settings.timecodeDisplay === 'frames'
                ? `${Math.round(displayTime * activeProject.fps)} f`
                : state.settings.timecodeDisplay === 'seconds'
                ? `${displayTime.toFixed(2)}s`
                : formatTimecode(displayTime, activeProject.fps)}
            </div>
          )}
        </div>

        {/* Right: Stereo Peak-Hold Audio VU Meter (click to reset clip LEDs) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div
            className="fcp-vu-meter"
            style={{ cursor: 'pointer' }}
            title="Stereo Peak-Hold Meters (L / R) • Click to reset peak/clip"
            onClick={() => audioEngine.resetClipIndicators()}
          >
            <div className="fcp-vu-bar-track" style={{ position: 'relative' }}>
              <div className="fcp-vu-bar-fill" style={{ width: `${Math.round(vuLevels.left * 100)}%` }} />
              {vuLevels.peakHoldL > 0.02 && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${Math.min(98, Math.round(vuLevels.peakHoldL * 100))}%`,
                    width: 2,
                    background: vuLevels.clippedL ? '#ff4d4f' : '#ffffff',
                  }}
                />
              )}
            </div>
            <div className="fcp-vu-bar-track" style={{ position: 'relative' }}>
              <div className="fcp-vu-bar-fill" style={{ width: `${Math.round(vuLevels.right * 100)}%` }} />
              {vuLevels.peakHoldR > 0.02 && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${Math.min(98, Math.round(vuLevels.peakHoldR * 100))}%`,
                    width: 2,
                    background: vuLevels.clippedR ? '#ff4d4f' : '#ffffff',
                  }}
                />
              )}
            </div>
          </div>
          <button
            className="fcp-icon-btn"
            title="Fit Viewer"
            onClick={() => dispatch({ type: 'SET_VIEWER_ZOOM', zoom: 'fit' })}
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>
    </section>
  );
};
