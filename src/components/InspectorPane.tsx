import React, { useRef } from 'react';
import {
  Diamond,
  Film,
  Info,
  Palette,
  RotateCcw,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { NumericInput } from './NumericInput';
import { ProSlider } from './ProSlider';
import { CurvesEditor } from './CurvesEditor';
import { parseCubeLut } from '../engine/lutParser';
import {
  createDefaultAudioCompressor,
  createDefaultAudioEq,
  createDefaultAudioSettings,
  createDefaultCaptionStyle,
  createDefaultColorGrade,
  createDefaultCrop,
  createDefaultCurves,
  createDefaultTransform,
  type BlendMode,
  type ColorWheelValue,
  type InspectorTab,
} from '../types/editor';
import { COLOR_PRESETS } from '../utils/catalog';
import { formatTimecode, clamp } from '../utils/timecode';

interface ColorWheelProps {
  label: string;
  value: ColorWheelValue;
  onChange: (next: ColorWheelValue) => void;
}

const ColorWheel: React.FC<ColorWheelProps> = ({ label, value, onChange }) => {
  const handlePointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const r = rect.width / 2;

    const update = (clientX: number, clientY: number) => {
      let nx = (clientX - cx) / r;
      let ny = (clientY - cy) / r;
      const dist = Math.hypot(nx, ny);
      if (dist > 1) {
        nx /= dist;
        ny /= dist;
      }
      onChange({ ...value, x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
    };

    update(e.clientX, e.clientY);
    const onMove = (ev: MouseEvent) => update(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="fcp-wheel-card">
      <div
        className="fcp-wheel-circle"
        onMouseDown={handlePointer}
        onDoubleClick={() => onChange({ x: 0, y: 0, luma: 0 })}
        title={`${label} — Drag to tint, double-click to reset`}
      >
        <div
          className="fcp-wheel-puck"
          style={{
            left: `${50 + value.x * 46}%`,
            top: `${50 + value.y * 46}%`,
          }}
        />
      </div>
      <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--fcp-text-secondary)' }}>{label}</span>
      <ProSlider
        min={-1}
        max={1}
        step={0.02}
        defaultValue={0}
        value={value.luma}
        onChange={(luma) => onChange({ ...value, luma })}
        title={`${label} Luma (Double-click to reset)`}
      />
    </div>
  );
};

export const InspectorPane: React.FC<{ widthPx?: number }> = ({ widthPx }) => {
  const { state, dispatch, activeProject, selectedClip } = useEditor();
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [state.inspectorTab]);

  const selectedTransition = state.selectedTransitionId
    ? activeProject.transitions.find((t) => t.id === state.selectedTransitionId) || null
    : null;

  const selectedCaption = state.selectedCaptionId
    ? (activeProject.captions || []).find((c) => c.id === state.selectedCaptionId) || null
    : null;
  const captionStyle = activeProject.captionStyle || createDefaultCaptionStyle();

  const localTime = selectedClip
    ? clamp(state.playhead - selectedClip.startTime, 0, selectedClip.duration)
    : 0;

  const hasKfAtPlayhead = (param: 'x' | 'y' | 'scale' | 'rotation' | 'opacity') => {
    if (!selectedClip) return false;
    const list = selectedClip.transform.keyframes[param] || [];
    return list.some((k) => Math.abs(k.time - localTime) < 0.08);
  };

  const tabs: { id: InspectorTab; icon: React.ReactNode; label: string }[] = [
    { id: 'video', icon: <Film size={13} />, label: 'Video' },
    { id: 'color', icon: <Palette size={13} />, label: 'Color' },
    { id: 'audio', icon: <Volume2 size={13} />, label: 'Audio' },
    { id: 'title', icon: <Type size={13} />, label: 'Title' },
    { id: 'info', icon: <Info size={13} />, label: 'Info' },
  ];

  return (
    <aside
      className="fcp-pane fcp-inspector-pane"
      style={widthPx ? { width: widthPx, maxWidth: 'none', flexShrink: 0 } : undefined}
    >
      {/* Authentic FCP Inspector Tabs */}
      <div className="fcp-inspector-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`btn-inspector-tab-${t.id}`}
            className={`fcp-inspector-tab ${state.inspectorTab === t.id ? 'active' : ''}`}
            title={`${t.label} Inspector`}
            onClick={() => dispatch({ type: 'SET_INSPECTOR_TAB', tab: t.id })}
          >
            {t.icon}
          </button>
        ))}
      </div>

      {/* Body */}
      <div ref={bodyRef} className="fcp-inspector-body">
        {selectedCaption && (
          <div className="fcp-insp-section" style={{ marginBottom: 10 }}>
            <div className="fcp-insp-section-header">
              <span>Caption Cue</span>
              <button
                className="fcp-icon-btn"
                style={{ height: 22, minWidth: 22, color: '#ff7b7b' }}
                title="Delete Caption"
                onClick={() => dispatch({ type: 'DELETE_CAPTION', captionId: selectedCaption.id })}
              >
                <Trash2 size={12} />
              </button>
            </div>
            <textarea
              className="fcp-input"
              rows={2}
              style={{ width: '100%', padding: '6px 8px', resize: 'vertical', marginBottom: 8 }}
              value={selectedCaption.text}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_CAPTION',
                  captionId: selectedCaption.id,
                  patch: { text: e.target.value },
                })
              }
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span className="fcp-insp-label">Start</span>
                <NumericInput
                  value={selectedCaption.startTime}
                  min={0}
                  max={Math.max(0, selectedCaption.endTime - 0.25)}
                  step={0.1}
                  decimals={2}
                  suffix="s"
                  ariaLabel="Caption Start"
                  onChange={(startTime) =>
                    dispatch({ type: 'UPDATE_CAPTION', captionId: selectedCaption.id, patch: { startTime } })
                  }
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span className="fcp-insp-label">End</span>
                <NumericInput
                  value={selectedCaption.endTime}
                  min={selectedCaption.startTime + 0.25}
                  max={3600}
                  step={0.1}
                  decimals={2}
                  suffix="s"
                  ariaLabel="Caption End"
                  onChange={(endTime) =>
                    dispatch({ type: 'UPDATE_CAPTION', captionId: selectedCaption.id, patch: { endTime } })
                  }
                />
              </div>
            </div>
            <div className="fcp-insp-row">
              <span className="fcp-insp-label">Size</span>
              <ProSlider
                min={22}
                max={84}
                defaultValue={42}
                ariaLabel="Caption Size"
                value={captionStyle.fontSize}
                onChange={(fontSize) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { fontSize } })}
              />
              <NumericInput
                value={captionStyle.fontSize}
                min={22}
                max={84}
                suffix="px"
                ariaLabel="Caption Size"
                onChange={(fontSize) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { fontSize } })}
              />
              <span />
            </div>
            <div className="fcp-insp-row">
              <span className="fcp-insp-label">Matte</span>
              <ProSlider
                min={0}
                max={100}
                defaultValue={72}
                ariaLabel="Caption Background Opacity"
                value={captionStyle.bgOpacity}
                onChange={(bgOpacity) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { bgOpacity } })}
              />
              <NumericInput
                value={captionStyle.bgOpacity}
                min={0}
                max={100}
                suffix="%"
                ariaLabel="Caption Background Opacity"
                onChange={(bgOpacity) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { bgOpacity } })}
              />
              <span />
            </div>
            <div className="fcp-insp-row">
              <span className="fcp-insp-label">Y Pos</span>
              <ProSlider
                min={15}
                max={94}
                defaultValue={86}
                ariaLabel="Caption Vertical Position"
                value={captionStyle.yPosition}
                onChange={(yPosition) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { yPosition } })}
              />
              <NumericInput
                value={captionStyle.yPosition}
                min={15}
                max={94}
                suffix="%"
                ariaLabel="Caption Vertical Position"
                onChange={(yPosition) => dispatch({ type: 'UPDATE_CAPTION_STYLE', patch: { yPosition } })}
              />
              <span />
            </div>
          </div>
        )}
        {selectedTransition ? (
          <div className="fcp-insp-section">
            <div className="fcp-insp-section-header">
              <span>Transition: {selectedTransition.name}</span>
              <button
                className="fcp-icon-btn"
                title="Delete Transition"
                onClick={() =>
                  dispatch({ type: 'REMOVE_TRANSITION', transitionId: selectedTransition.id })
                }
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className="fcp-insp-row">
              <span className="fcp-insp-label">Duration</span>
              <ProSlider
                min={0.15}
                max={2.5}
                step={0.05}
                defaultValue={0.75}
                value={selectedTransition.duration}
                onChange={(duration) =>
                  dispatch({
                    type: 'UPDATE_TRANSITION',
                    transitionId: selectedTransition.id,
                    duration,
                  })
                }
              />
              <NumericInput
                value={selectedTransition.duration}
                min={0.15}
                max={2.5}
                step={0.05}
                decimals={2}
                suffix="s"
                ariaLabel="Transition Duration"
                onChange={(v) =>
                  dispatch({
                    type: 'UPDATE_TRANSITION',
                    transitionId: selectedTransition.id,
                    duration: v,
                  })
                }
              />
              <span />
            </div>
          </div>
        ) : !selectedClip ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--fcp-text-muted)',
              textAlign: 'center',
              padding: 20,
              gap: 6,
            }}
          >
            <Film size={24} opacity={0.4} />
            <div style={{ fontWeight: 600, color: 'var(--fcp-text-secondary)' }}>No Clip Selected</div>
            <div style={{ fontSize: 11 }}>
              Click any clip or transition on the Magnetic Timeline to inspect its properties.
            </div>
          </div>
        ) : (
          <>
            {/* Clip Name Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
                paddingBottom: 8,
                borderBottom: '1px solid var(--fcp-border-subtle)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 12,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {selectedClip.name}
                </div>
                <div style={{ fontSize: 10, color: 'var(--fcp-text-muted)', textTransform: 'capitalize' }}>
                  {selectedClip.lane === 0 ? 'Primary Storyline' : `Connected Lane ${selectedClip.lane}`} •{' '}
                  {selectedClip.kind}
                </div>
              </div>
              <button
                className={`fcp-icon-btn ${selectedClip.disabled ? '' : 'active'}`}
                title="Enable / Disable Clip (V)"
                onClick={() => dispatch({ type: 'TOGGLE_DISABLE_SELECTED' })}
              >
                {selectedClip.disabled ? 'Off' : 'On'}
              </button>
            </div>

            <div key={state.inspectorTab} className="m3-tab-animate">
              {/* VIDEO INSPECTOR */}
              {state.inspectorTab === 'video' && (
                <>
                  {/* Compositing */}
                  <div className="fcp-insp-section">
                    <div className="fcp-insp-section-header">
                      <span>Compositing</span>
                    </div>
                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Blend Mode</span>
                      <select
                        className="fcp-select"
                        style={{ gridColumn: 'span 2' }}
                        value={selectedClip.transform.blendMode}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { blendMode: e.target.value as BlendMode },
                          })
                        }
                      >
                        <option value="source-over">Normal</option>
                        <option value="screen">Screen</option>
                        <option value="multiply">Multiply</option>
                        <option value="overlay">Overlay</option>
                        <option value="lighten">Lighten</option>
                        <option value="darken">Darken</option>
                      </select>
                      <span />
                    </div>
                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Opacity</span>
                      <ProSlider
                        min={0}
                        max={100}
                        defaultValue={100}
                        value={selectedClip.transform.opacity}
                        onChange={(opacity) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { opacity },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.opacity}
                        min={0}
                        max={100}
                        suffix="%"
                        ariaLabel="Opacity"
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { opacity: v },
                          })
                        }
                      />
                      <button
                        className={`fcp-kf-btn ${hasKfAtPlayhead('opacity') ? 'active' : ''}`}
                        title="Add / Remove Opacity Keyframe at Playhead"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_KEYFRAME',
                            clipId: selectedClip.id,
                            param: 'opacity',
                            localTime,
                            value: selectedClip.transform.opacity,
                          })
                        }
                      >
                        <Diamond size={10} fill={hasKfAtPlayhead('opacity') ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>

                  {/* Transform */}
                  <div className="fcp-insp-section">
                    <div className="fcp-insp-section-header">
                      <span>Transform</span>
                      <button
                        className="fcp-icon-btn"
                        style={{ height: 22, minWidth: 22 }}
                        title="Reset Transform"
                        onClick={() =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: createDefaultTransform(),
                          })
                        }
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Position X</span>
                      <ProSlider
                        min={-960}
                        max={960}
                        defaultValue={0}
                        value={selectedClip.transform.x}
                        onChange={(x) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { x },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.x}
                        min={-960}
                        max={960}
                        suffix="px"
                        ariaLabel="Position X"
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { x: v },
                          })
                        }
                      />
                      <button
                        className={`fcp-kf-btn ${hasKfAtPlayhead('x') ? 'active' : ''}`}
                        title="Keyframe Position X"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_KEYFRAME',
                            clipId: selectedClip.id,
                            param: 'x',
                            localTime,
                            value: selectedClip.transform.x,
                          })
                        }
                      >
                        <Diamond size={10} fill={hasKfAtPlayhead('x') ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Position Y</span>
                      <ProSlider
                        min={-540}
                        max={540}
                        defaultValue={0}
                        value={selectedClip.transform.y}
                        onChange={(y) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { y },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.y}
                        min={-540}
                        max={540}
                        suffix="px"
                        ariaLabel="Position Y"
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { y: v },
                          })
                        }
                      />
                      <button
                        className={`fcp-kf-btn ${hasKfAtPlayhead('y') ? 'active' : ''}`}
                        title="Keyframe Position Y"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_KEYFRAME',
                            clipId: selectedClip.id,
                            param: 'y',
                            localTime,
                            value: selectedClip.transform.y,
                          })
                        }
                      >
                        <Diamond size={10} fill={hasKfAtPlayhead('y') ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Scale (All)</span>
                      <ProSlider
                        min={10}
                        max={300}
                        defaultValue={100}
                        value={selectedClip.transform.scaleX}
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { scaleX: v, scaleY: v },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.scaleX}
                        min={10}
                        max={300}
                        suffix="%"
                        ariaLabel="Scale"
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { scaleX: v, scaleY: v },
                          })
                        }
                      />
                      <button
                        className={`fcp-kf-btn ${hasKfAtPlayhead('scale') ? 'active' : ''}`}
                        title="Keyframe Scale"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_KEYFRAME',
                            clipId: selectedClip.id,
                            param: 'scale',
                            localTime,
                            value: selectedClip.transform.scaleX,
                          })
                        }
                      >
                        <Diamond size={10} fill={hasKfAtPlayhead('scale') ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Rotation</span>
                      <ProSlider
                        min={-180}
                        max={180}
                        defaultValue={0}
                        value={selectedClip.transform.rotation}
                        onChange={(rotation) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { rotation },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.rotation}
                        min={-180}
                        max={180}
                        suffix="°"
                        ariaLabel="Rotation"
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { rotation: v },
                          })
                        }
                      />
                      <button
                        className={`fcp-kf-btn ${hasKfAtPlayhead('rotation') ? 'active' : ''}`}
                        title="Keyframe Rotation"
                        onClick={() =>
                          dispatch({
                            type: 'TOGGLE_KEYFRAME',
                            clipId: selectedClip.id,
                            param: 'rotation',
                            localTime,
                            value: selectedClip.transform.rotation,
                          })
                        }
                      >
                        <Diamond size={10} fill={hasKfAtPlayhead('rotation') ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>

                  {/* Crop */}
                  <div className="fcp-insp-section">
                    <div className="fcp-insp-section-header">
                      <span>Crop (Trim)</span>
                      <button
                        className="fcp-icon-btn"
                        style={{ height: 22, minWidth: 22 }}
                        title="Reset Crop"
                        onClick={() =>
                          dispatch({
                            type: 'UPDATE_CLIP_CROP',
                            clipId: selectedClip.id,
                            patch: createDefaultCrop(),
                          })
                        }
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                    {(['left', 'right', 'top', 'bottom'] as const).map((edge) => (
                      <div className="fcp-insp-row" key={edge}>
                        <span className="fcp-insp-label" style={{ textTransform: 'capitalize' }}>
                          {edge}
                        </span>
                        <ProSlider
                          min={0}
                          max={48}
                          defaultValue={0}
                          value={selectedClip.crop[edge]}
                          onChange={(v) =>
                            dispatch({
                              type: 'UPDATE_CLIP_CROP',
                              clipId: selectedClip.id,
                              patch: { [edge]: v },
                            })
                          }
                        />
                        <NumericInput
                          value={selectedClip.crop[edge]}
                          min={0}
                          max={48}
                          suffix="%"
                          ariaLabel={`Crop ${edge}`}
                          onChange={(v) =>
                            dispatch({
                              type: 'UPDATE_CLIP_CROP',
                              clipId: selectedClip.id,
                              patch: { [edge]: v },
                            })
                          }
                        />
                        <span />
                      </div>
                    ))}
                  </div>

                  {/* Applied Effects */}
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">
                      <span>Effects ({selectedClip.effects.length})</span>
                      <button
                        className="fcp-icon-btn"
                        style={{ height: 22, fontSize: 10 }}
                        onClick={() => dispatch({ type: 'SET_EFFECTS_DRAWER_TAB', tab: 'effects', open: true })}
                      >
                        + Browse
                      </button>
                    </div>
                    {selectedClip.effects.length === 0 ? (
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Drag an effect from the Effects drawer (⌘5) onto this clip.
                      </div>
                    ) : (
                      selectedClip.effects.map((fx) => (
                        <div
                          key={fx.id}
                          style={{
                            background: 'rgba(255,255,255,0.04)',
                            borderRadius: 10,
                            padding: '7px 8px',
                            marginBottom: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 500 }}>
                              <input
                                type="checkbox"
                                checked={fx.enabled}
                                onChange={(e) =>
                                  dispatch({
                                    type: 'UPDATE_EFFECT',
                                    clipId: selectedClip.id,
                                    effectId: fx.id,
                                    patch: { enabled: e.target.checked },
                                  })
                                }
                              />
                              {fx.name}
                            </label>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 20, minWidth: 20 }}
                              onClick={() =>
                                dispatch({ type: 'REMOVE_EFFECT', clipId: selectedClip.id, effectId: fx.id })
                              }
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                          <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                            <span className="fcp-insp-label">Amount</span>
                            <ProSlider
                              min={0}
                              max={100}
                              defaultValue={50}
                              value={fx.intensity}
                              onChange={(intensity) =>
                                dispatch({
                                  type: 'UPDATE_EFFECT',
                                  clipId: selectedClip.id,
                                  effectId: fx.id,
                                  patch: { intensity },
                                })
                              }
                            />
                            <NumericInput
                              value={fx.intensity}
                              min={0}
                              max={100}
                              suffix="%"
                              ariaLabel={`${fx.name} Amount`}
                              onChange={(v) =>
                                dispatch({
                                  type: 'UPDATE_EFFECT',
                                  clipId: selectedClip.id,
                                  effectId: fx.id,
                                  patch: { intensity: v },
                                })
                              }
                            />
                            <span />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* COLOR WHEELS INSPECTOR */}
              {state.inspectorTab === 'color' && (
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={selectedClip.color.enabled}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { enabled: e.target.checked },
                          })
                        }
                      />
                      Color Wheels
                    </label>
                    <button
                      className="fcp-icon-btn"
                      style={{ height: 22, minWidth: 22 }}
                      title="Reset Color Grade"
                      onClick={() =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: createDefaultColorGrade(),
                        })
                      }
                    >
                      <RotateCcw size={11} />
                    </button>
                  </div>

                  {/* Quick Look Presets */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        className="fcp-icon-btn"
                        style={{
                          fontSize: 10,
                          height: 24,
                          background: 'rgba(255,255,255,0.06)',
                          padding: '0 9px',
                        }}
                        onClick={() =>
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { ...preset.grade },
                          })
                        }
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>

                  <div className="fcp-wheels-grid">
                    <ColorWheel
                      label="Global"
                      value={selectedClip.color.global}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: { global: v },
                        })
                      }
                    />
                    <ColorWheel
                      label="Shadows"
                      value={selectedClip.color.shadows}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: { shadows: v },
                        })
                      }
                    />
                    <ColorWheel
                      label="Midtones"
                      value={selectedClip.color.midtones}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: { midtones: v },
                        })
                      }
                    />
                    <ColorWheel
                      label="Highlights"
                      value={selectedClip.color.highlights}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: { highlights: v },
                        })
                      }
                    />
                  </div>

                  {(
                    [
                      ['exposure', 'Exposure'],
                      ['contrast', 'Contrast'],
                      ['saturation', 'Saturation'],
                      ['temperature', 'Temperature'],
                    ] as const
                  ).map(([key, label]) => (
                    <div className="fcp-insp-row" key={key}>
                      <span className="fcp-insp-label">{label}</span>
                      <ProSlider
                        min={-100}
                        max={100}
                        defaultValue={0}
                        ariaLabel={label}
                        value={selectedClip.color[key]}
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { [key]: v },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.color[key]}
                        min={-100}
                        max={100}
                        ariaLabel={label}
                        onChange={(v) =>
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { [key]: v },
                          })
                        }
                      />
                      <span />
                    </div>
                  ))}

                  {/* RGB / Luma Curves (Phase 5) */}
                  <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                    <div className="fcp-insp-section-header" style={{ marginBottom: 6 }}>
                      <span>RGB / Luma Curves</span>
                    </div>
                    <CurvesEditor
                      curves={selectedClip.color.curves || createDefaultCurves()}
                      onChange={(curves) =>
                        dispatch({
                          type: 'UPDATE_CLIP_COLOR',
                          clipId: selectedClip.id,
                          patch: { curves },
                        })
                      }
                    />
                  </div>

                  {/* 3D .cube LUT Importer (Phase 5) */}
                  <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                    <div className="fcp-insp-section-header" style={{ marginBottom: 6 }}>
                      <span>3D LUT (.cube)</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="fcp-icon-btn"
                          style={{ height: 22, fontSize: 10, padding: '0 8px' }}
                          onClick={() => lutInputRef.current?.click()}
                        >
                          <Upload size={11} /> Load .cube
                        </button>
                        {selectedClip.color.lut && (
                          <button
                            className="fcp-icon-btn"
                            style={{ height: 22, minWidth: 22, color: '#ff7b7b' }}
                            title="Remove LUT"
                            onClick={() =>
                              dispatch({
                                type: 'UPDATE_CLIP_COLOR',
                                clipId: selectedClip.id,
                                patch: { lut: null },
                              })
                            }
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      ref={lutInputRef}
                      type="file"
                      accept=".cube,text/plain"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const text = await file.text();
                        const parsed = parseCubeLut(text, file.name);
                        if (parsed) {
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { lut: parsed },
                          });
                        }
                      }}
                    />
                    {selectedClip.color.lut ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ fontSize: 10.5, color: 'var(--md-sys-color-primary)', fontFamily: 'var(--font-mono)' }}>
                          {selectedClip.color.lut.name} ({selectedClip.color.lut.size}³)
                        </div>
                        <div className="fcp-insp-row">
                          <span className="fcp-insp-label">Mix</span>
                          <ProSlider
                            min={0}
                            max={100}
                            defaultValue={100}
                            ariaLabel="LUT Mix"
                            value={selectedClip.color.lut.intensity}
                            onChange={(intensity) =>
                              dispatch({
                                type: 'UPDATE_CLIP_COLOR',
                                clipId: selectedClip.id,
                                patch: { lut: { ...selectedClip.color.lut!, intensity } },
                              })
                            }
                          />
                          <NumericInput
                            value={selectedClip.color.lut.intensity}
                            min={0}
                            max={100}
                            suffix="%"
                            ariaLabel="LUT Mix"
                            onChange={(intensity) =>
                              dispatch({
                                type: 'UPDATE_CLIP_COLOR',
                                clipId: selectedClip.id,
                                patch: { lut: { ...selectedClip.color.lut!, intensity } },
                              })
                            }
                          />
                          <span />
                        </div>
                      </div>
                    ) : (
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        No LUT loaded. Import any standard DaVinci / Adobe .cube 3D LUT.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* AUDIO INSPECTOR */}
              {state.inspectorTab === 'audio' && (
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">
                    <span>Volume & Pan</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className={`fcp-icon-btn ${selectedClip.audio.muted ? 'active' : ''}`}
                        style={{ height: 22 }}
                        onClick={() =>
                          dispatch({
                            type: 'UPDATE_CLIP_AUDIO',
                            clipId: selectedClip.id,
                            patch: { muted: !selectedClip.audio.muted },
                          })
                        }
                      >
                        {selectedClip.audio.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                      </button>
                      <button
                        className="fcp-icon-btn"
                        style={{ height: 22, minWidth: 22 }}
                        title="Reset Audio"
                        onClick={() =>
                          dispatch({
                            type: 'UPDATE_CLIP_AUDIO',
                            clipId: selectedClip.id,
                            patch: createDefaultAudioSettings(),
                          })
                        }
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  <div className="fcp-insp-row">
                    <span className="fcp-insp-label">Volume</span>
                    <ProSlider
                      min={-60}
                      max={12}
                      step={0.5}
                      defaultValue={0}
                      ariaLabel="Volume dB"
                      value={selectedClip.audio.volumeDb}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { volumeDb: v },
                        })
                      }
                    />
                    <NumericInput
                      value={selectedClip.audio.volumeDb}
                      min={-60}
                      max={12}
                      step={0.5}
                      decimals={1}
                      suffix="dB"
                      ariaLabel="Volume dB"
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { volumeDb: v },
                        })
                      }
                    />
                    <span />
                  </div>

                  <div className="fcp-insp-row">
                    <span className="fcp-insp-label">Pan</span>
                    <ProSlider
                      min={-100}
                      max={100}
                      defaultValue={0}
                      ariaLabel="Audio Pan"
                      value={selectedClip.audio.pan}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { pan: v },
                        })
                      }
                    />
                    <NumericInput
                      value={selectedClip.audio.pan}
                      min={-100}
                      max={100}
                      ariaLabel="Audio Pan"
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { pan: v },
                        })
                      }
                    />
                    <span />
                  </div>

                  <div className="fcp-insp-row">
                    <span className="fcp-insp-label">Fade In</span>
                    <ProSlider
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      defaultValue={0}
                      ariaLabel="Fade In Seconds"
                      value={selectedClip.audio.fadeIn}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeIn: v },
                        })
                      }
                    />
                    <NumericInput
                      value={selectedClip.audio.fadeIn}
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      decimals={1}
                      suffix="s"
                      ariaLabel="Fade In Seconds"
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeIn: v },
                        })
                      }
                    />
                    <span />
                  </div>

                  <div className="fcp-insp-row">
                    <span className="fcp-insp-label">Fade Out</span>
                    <ProSlider
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      defaultValue={0}
                      ariaLabel="Fade Out Seconds"
                      value={selectedClip.audio.fadeOut}
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeOut: v },
                        })
                      }
                    />
                    <NumericInput
                      value={selectedClip.audio.fadeOut}
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      decimals={1}
                      suffix="s"
                      ariaLabel="Fade Out Seconds"
                      onChange={(v) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeOut: v },
                        })
                      }
                    />
                    <span />
                  </div>

                  {/* 3-Band EQ & High-Pass Filter (Phase 2) */}
                  {(() => {
                    const eq = selectedClip.audio.eq || createDefaultAudioEq();
                    const comp = selectedClip.audio.compressor || createDefaultAudioCompressor();
                    const updateEq = (patch: Partial<typeof eq>) =>
                      dispatch({
                        type: 'UPDATE_CLIP_AUDIO',
                        clipId: selectedClip.id,
                        patch: { eq: { ...eq, ...patch } },
                      });
                    const updateComp = (patch: Partial<typeof comp>) =>
                      dispatch({
                        type: 'UPDATE_CLIP_AUDIO',
                        clipId: selectedClip.id,
                        patch: { compressor: { ...comp, ...patch } },
                      });
                    return (
                      <>
                        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                          <div className="fcp-insp-section-header">
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={eq.enabled}
                                onChange={(e) => updateEq({ enabled: e.target.checked })}
                              />
                              3-Band EQ & High-Pass
                            </label>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 20, minWidth: 20 }}
                              title="Reset EQ"
                              onClick={() => updateEq(createDefaultAudioEq())}
                            >
                              <RotateCcw size={10} />
                            </button>
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">HPF</span>
                            <ProSlider min={0} max={300} step={5} defaultValue={0} ariaLabel="High-Pass Filter Hz" value={eq.highPassHz} onChange={(highPassHz) => updateEq({ highPassHz, enabled: true })} />
                            <NumericInput value={eq.highPassHz} min={0} max={300} step={5} suffix="Hz" ariaLabel="High-Pass Filter Hz" onChange={(highPassHz) => updateEq({ highPassHz, enabled: true })} />
                            <span />
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">Low</span>
                            <ProSlider min={-12} max={12} step={0.5} defaultValue={0} ariaLabel="Low EQ dB" value={eq.lowGainDb} onChange={(lowGainDb) => updateEq({ lowGainDb, enabled: true })} />
                            <NumericInput value={eq.lowGainDb} min={-12} max={12} step={0.5} decimals={1} suffix="dB" ariaLabel="Low EQ dB" onChange={(lowGainDb) => updateEq({ lowGainDb, enabled: true })} />
                            <span />
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">Mid</span>
                            <ProSlider min={-12} max={12} step={0.5} defaultValue={0} ariaLabel="Mid EQ dB" value={eq.midGainDb} onChange={(midGainDb) => updateEq({ midGainDb, enabled: true })} />
                            <NumericInput value={eq.midGainDb} min={-12} max={12} step={0.5} decimals={1} suffix="dB" ariaLabel="Mid EQ dB" onChange={(midGainDb) => updateEq({ midGainDb, enabled: true })} />
                            <span />
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">High</span>
                            <ProSlider min={-12} max={12} step={0.5} defaultValue={0} ariaLabel="High EQ dB" value={eq.highGainDb} onChange={(highGainDb) => updateEq({ highGainDb, enabled: true })} />
                            <NumericInput value={eq.highGainDb} min={-12} max={12} step={0.5} decimals={1} suffix="dB" ariaLabel="High EQ dB" onChange={(highGainDb) => updateEq({ highGainDb, enabled: true })} />
                            <span />
                          </div>
                        </div>

                        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                          <div className="fcp-insp-section-header">
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={comp.enabled}
                                onChange={(e) => updateComp({ enabled: e.target.checked })}
                              />
                              Vocal Compressor
                            </label>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 20, minWidth: 20 }}
                              title="Reset Compressor"
                              onClick={() => updateComp(createDefaultAudioCompressor())}
                            >
                              <RotateCcw size={10} />
                            </button>
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">Thresh</span>
                            <ProSlider min={-40} max={0} step={1} defaultValue={-18} ariaLabel="Compressor Threshold" value={comp.thresholdDb} onChange={(thresholdDb) => updateComp({ thresholdDb, enabled: true })} />
                            <NumericInput value={comp.thresholdDb} min={-40} max={0} suffix="dB" ariaLabel="Compressor Threshold" onChange={(thresholdDb) => updateComp({ thresholdDb, enabled: true })} />
                            <span />
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">Ratio</span>
                            <ProSlider min={1} max={12} step={0.5} defaultValue={3} ariaLabel="Compressor Ratio" value={comp.ratio} onChange={(ratio) => updateComp({ ratio, enabled: true })} />
                            <NumericInput value={comp.ratio} min={1} max={12} step={0.5} decimals={1} suffix=":1" ariaLabel="Compressor Ratio" onChange={(ratio) => updateComp({ ratio, enabled: true })} />
                            <span />
                          </div>
                          <div className="fcp-insp-row">
                            <span className="fcp-insp-label">Makeup</span>
                            <ProSlider min={0} max={18} step={0.5} defaultValue={0} ariaLabel="Compressor Makeup Gain" value={comp.makeupDb} onChange={(makeupDb) => updateComp({ makeupDb, enabled: true })} />
                            <NumericInput value={comp.makeupDb} min={0} max={18} step={0.5} decimals={1} suffix="dB" ariaLabel="Compressor Makeup Gain" onChange={(makeupDb) => updateComp({ makeupDb, enabled: true })} />
                            <span />
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* TITLE INSPECTOR */}
              {state.inspectorTab === 'title' && (
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  {!selectedClip.title ? (
                    <div style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>
                      Select a Title clip on the timeline to edit text typography and styling.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)', marginBottom: 4 }}>
                          Headline Text
                        </div>
                        <input
                          className="fcp-input"
                          style={{ width: '100%', height: 28 }}
                          value={selectedClip.title.text}
                          onChange={(e) =>
                            dispatch({
                              type: 'UPDATE_CLIP_TITLE',
                              clipId: selectedClip.id,
                              patch: { text: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)', marginBottom: 4 }}>
                          Subtitle / Caption
                        </div>
                        <input
                          className="fcp-input"
                          style={{ width: '100%', height: 28 }}
                          value={selectedClip.title.subtitle || ''}
                          onChange={(e) =>
                            dispatch({
                              type: 'UPDATE_CLIP_TITLE',
                              clipId: selectedClip.id,
                              patch: { subtitle: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="fcp-insp-row">
                        <span className="fcp-insp-label">Size</span>
                        <ProSlider
                          min={20}
                          max={140}
                          defaultValue={64}
                          ariaLabel="Title Font Size"
                          value={selectedClip.title.fontSize}
                          onChange={(v) =>
                            dispatch({
                              type: 'UPDATE_CLIP_TITLE',
                              clipId: selectedClip.id,
                              patch: { fontSize: v },
                            })
                          }
                        />
                        <NumericInput
                          value={selectedClip.title.fontSize}
                          min={20}
                          max={140}
                          suffix="px"
                          ariaLabel="Title Font Size"
                          onChange={(v) =>
                            dispatch({
                              type: 'UPDATE_CLIP_TITLE',
                              clipId: selectedClip.id,
                              patch: { fontSize: v },
                            })
                          }
                        />
                        <span />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                          Text
                          <input
                            type="color"
                            value={selectedClip.title.color}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_CLIP_TITLE',
                                clipId: selectedClip.id,
                                patch: { color: e.target.value },
                              })
                            }
                          />
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                          Accent
                          <input
                            type="color"
                            value={selectedClip.title.accentColor}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_CLIP_TITLE',
                                clipId: selectedClip.id,
                                patch: { accentColor: e.target.value },
                              })
                            }
                          />
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                          <input
                            type="checkbox"
                            checked={selectedClip.title.showBackground}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_CLIP_TITLE',
                                clipId: selectedClip.id,
                                patch: { showBackground: e.target.checked },
                              })
                            }
                          />
                          Matte
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* INFO INSPECTOR */}
              {state.inspectorTab === 'info' && (
                <div className="fcp-insp-section" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11, marginBottom: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--fcp-text-secondary)' }}>Start Timecode</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>
                      {formatTimecode(selectedClip.startTime, activeProject.fps)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--fcp-text-secondary)' }}>Duration</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>
                      {formatTimecode(selectedClip.duration, activeProject.fps)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--fcp-text-secondary)' }}>Source In</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>
                      {formatTimecode(selectedClip.sourceIn, activeProject.fps)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--fcp-text-secondary)' }}>Storyline Role</span>
                    <span>{selectedClip.lane === 0 ? 'Primary Storyline' : `Connected (Lane ${selectedClip.lane})`}</span>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
