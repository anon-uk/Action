import React from 'react';
import {
  Diamond,
  Film,
  Info,
  Palette,
  RotateCcw,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { NumericInput } from './NumericInput';
import {
  createDefaultAudioSettings,
  createDefaultColorGrade,
  createDefaultCrop,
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
      <input
        type="range"
        className="fcp-range"
        min={-1}
        max={1}
        step={0.02}
        value={value.luma}
        onChange={(e) => onChange({ ...value, luma: parseFloat(e.target.value) })}
        title={`${label} Luma`}
      />
    </div>
  );
};

export const InspectorPane: React.FC<{ widthPx?: number }> = ({ widthPx }) => {
  const { state, dispatch, activeProject, selectedClip } = useEditor();

  const selectedTransition = state.selectedTransitionId
    ? activeProject.transitions.find((t) => t.id === state.selectedTransitionId) || null
    : null;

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
      <div className="fcp-inspector-body">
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
              <input
                type="range"
                className="fcp-range"
                min={0.15}
                max={2.5}
                step={0.05}
                value={selectedTransition.duration}
                onChange={(e) =>
                  dispatch({
                    type: 'UPDATE_TRANSITION',
                    transitionId: selectedTransition.id,
                    duration: parseFloat(e.target.value),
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={0}
                        max={100}
                        value={selectedClip.transform.opacity}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { opacity: parseFloat(e.target.value) },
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={-960}
                        max={960}
                        value={selectedClip.transform.x}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { x: parseFloat(e.target.value) },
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={-540}
                        max={540}
                        value={selectedClip.transform.y}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { y: parseFloat(e.target.value) },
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={10}
                        max={300}
                        value={selectedClip.transform.scaleX}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { scaleX: v, scaleY: v },
                          });
                        }}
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={-180}
                        max={180}
                        value={selectedClip.transform.rotation}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { rotation: parseFloat(e.target.value) },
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
                        <input
                          type="range"
                          className="fcp-range"
                          min={0}
                          max={48}
                          value={selectedClip.crop[edge]}
                          onChange={(e) =>
                            dispatch({
                              type: 'UPDATE_CLIP_CROP',
                              clipId: selectedClip.id,
                              patch: { [edge]: parseFloat(e.target.value) },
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
                            <input
                              type="range"
                              className="fcp-range"
                              min={0}
                              max={100}
                              value={fx.intensity}
                              onChange={(e) =>
                                dispatch({
                                  type: 'UPDATE_EFFECT',
                                  clipId: selectedClip.id,
                                  effectId: fx.id,
                                  patch: { intensity: parseFloat(e.target.value) },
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
                      <input
                        type="range"
                        className="fcp-range"
                        min={-100}
                        max={100}
                        value={selectedClip.color[key]}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_COLOR',
                            clipId: selectedClip.id,
                            patch: { [key]: parseFloat(e.target.value) },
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
                    <input
                      type="range"
                      className="fcp-range"
                      min={-60}
                      max={12}
                      step={0.5}
                      value={selectedClip.audio.volumeDb}
                      onChange={(e) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { volumeDb: parseFloat(e.target.value) },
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
                    <input
                      type="range"
                      className="fcp-range"
                      min={-100}
                      max={100}
                      value={selectedClip.audio.pan}
                      onChange={(e) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { pan: parseFloat(e.target.value) },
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
                    <input
                      type="range"
                      className="fcp-range"
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      value={selectedClip.audio.fadeIn}
                      onChange={(e) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeIn: parseFloat(e.target.value) },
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
                    <input
                      type="range"
                      className="fcp-range"
                      min={0}
                      max={Math.min(5, selectedClip.duration / 2)}
                      step={0.1}
                      value={selectedClip.audio.fadeOut}
                      onChange={(e) =>
                        dispatch({
                          type: 'UPDATE_CLIP_AUDIO',
                          clipId: selectedClip.id,
                          patch: { fadeOut: parseFloat(e.target.value) },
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
                        <input
                          type="range"
                          className="fcp-range"
                          min={20}
                          max={140}
                          value={selectedClip.title.fontSize}
                          onChange={(e) =>
                            dispatch({
                              type: 'UPDATE_CLIP_TITLE',
                              clipId: selectedClip.id,
                              patch: { fontSize: parseFloat(e.target.value) },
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
