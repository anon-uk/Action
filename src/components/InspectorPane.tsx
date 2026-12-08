import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Diamond,
  Film,
  Info,
  Palette,
  Pipette,
  Plus,
  RotateCcw,
  Scan,
  Snowflake,
  Sparkles,
  Tag,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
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
  type ClipChromaKey,
  type ClipKenBurns,
  type ClipMask,
  type ClipRole,
  type ColorWheelValue,
  type GeneratorSettings,
  type InspectorTab,
  type KeyframeEasing,
  type MediaAsset,
  type ParamControlDef,
  type RatingState,
  type SpeedRampConfig,
  type TitleSettings,
  type TransitionType,
} from '../types/editor';
import {
  COLOR_PRESETS,
  EFFECTS_CATALOG,
  GENERATOR_CATEGORIES,
  GENERATOR_PRESETS,
  TITLE_CATEGORIES,
  TITLE_PRESETS,
  TRANSITIONS_CATALOG,
  TRANSITION_CATEGORIES,
} from '../utils/catalog';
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

const FONT_FAMILIES = [
  { label: 'System Sans', value: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif' },
  { label: 'Display Outfit', value: '"Outfit", "Plus Jakarta Sans", -apple-system, sans-serif' },
  { label: 'Editorial Serif', value: '"Georgia", "Times New Roman", serif' },
  { label: 'Code Mono', value: '"SF Mono", "JetBrains Mono", "Fira Code", monospace' },
];

const ROLE_META: Record<ClipRole, { label: string; color: string }> = {
  video: { label: 'Video', color: '#3b82f6' },
  dialogue: { label: 'Dialogue', color: '#22c55e' },
  music: { label: 'Music', color: '#a855f7' },
  effects: { label: 'SFX', color: '#f97316' },
  titles: { label: 'Titles', color: '#6366f1' },
};

const DIRECTIONAL_TRANSITIONS = new Set<TransitionType>([
  'whisper',
  'whip-pan',
  'push',
  'slide-left',
  'wipe-right',
]);

const SPEED_RAMP_PRESETS: { id: string; label: string; config: SpeedRampConfig | null }[] = [
  { id: 'none', label: 'None', config: null },
  {
    id: 'ramp-from-0',
    label: 'Ramp In',
    config: {
      enabled: true,
      preset: 'ramp-from-0',
      points: [
        { time: 0, speed: 0.25 },
        { time: 0.35, speed: 1 },
        { time: 1, speed: 1 },
      ],
    },
  },
  {
    id: 'ramp-to-0',
    label: 'Ramp Out',
    config: {
      enabled: true,
      preset: 'ramp-to-0',
      points: [
        { time: 0, speed: 1 },
        { time: 0.65, speed: 1 },
        { time: 1, speed: 0.25 },
      ],
    },
  },
  {
    id: 'speed-bump',
    label: 'Speed Bump',
    config: {
      enabled: true,
      preset: 'speed-bump',
      points: [
        { time: 0, speed: 1 },
        { time: 0.3, speed: 2.5 },
        { time: 0.7, speed: 2.5 },
        { time: 1, speed: 1 },
      ],
    },
  },
  {
    id: 'slow-mo-dip',
    label: 'Pulse',
    config: {
      enabled: true,
      preset: 'slow-mo-dip',
      points: [
        { time: 0, speed: 1.5 },
        { time: 0.35, speed: 0.35 },
        { time: 0.65, speed: 0.35 },
        { time: 1, speed: 1.5 },
      ],
    },
  },
];

const PIP_LAYOUT_PRESETS: {
  id: string;
  label: string;
  transform: { x: number; y: number; scaleX: number; scaleY: number; rotation?: number; anchorX?: number; anchorY?: number };
  crop: { left: number; right: number; top: number; bottom: number };
}[] = [
  {
    id: 'full',
    label: 'Full',
    transform: { x: 0, y: 0, scaleX: 100, scaleY: 100, rotation: 0, anchorX: 0, anchorY: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'pip-tl',
    label: 'PiP TL',
    transform: { x: -576, y: -324, scaleX: 35, scaleY: 35, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'pip-tr',
    label: 'PiP TR',
    transform: { x: 576, y: -324, scaleX: 35, scaleY: 35, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'pip-bl',
    label: 'PiP BL',
    transform: { x: -576, y: 324, scaleX: 35, scaleY: 35, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'pip-br',
    label: 'PiP BR',
    transform: { x: 576, y: 324, scaleX: 35, scaleY: 35, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'left-50',
    label: 'Left 50%',
    transform: { x: -480, y: 0, scaleX: 100, scaleY: 100, rotation: 0 },
    crop: { left: 0, right: 50, top: 0, bottom: 0 },
  },
  {
    id: 'right-50',
    label: 'Right 50%',
    transform: { x: 480, y: 0, scaleX: 100, scaleY: 100, rotation: 0 },
    crop: { left: 50, right: 0, top: 0, bottom: 0 },
  },
  {
    id: 'top-50',
    label: 'Top 50%',
    transform: { x: 0, y: -270, scaleX: 100, scaleY: 100, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 50 },
  },
  {
    id: 'bottom-50',
    label: 'Bottom 50%',
    transform: { x: 0, y: 270, scaleX: 100, scaleY: 100, rotation: 0 },
    crop: { left: 0, right: 0, top: 50, bottom: 0 },
  },
];

function stepDecimals(step?: number): number {
  if (!step || step >= 1) return 0;
  return Math.min(2, String(step).split('.')[1]?.length || 1);
}

interface DynamicParamControlProps {
  ctrl: ParamControlDef;
  rawValue: number | string | boolean | undefined;
  onChange: (next: number | string | boolean) => void;
}

const DynamicParamControl: React.FC<DynamicParamControlProps> = ({ ctrl, rawValue, onChange }) => {
  const val = rawValue !== undefined ? rawValue : ctrl.defaultValue;

  if (ctrl.type === 'slider') {
    const numVal = typeof val === 'number' ? val : Number(ctrl.defaultValue) || 0;
    const min = ctrl.min ?? 0;
    const max = ctrl.max ?? 100;
    const step = ctrl.step ?? 1;
    const defNum = typeof ctrl.defaultValue === 'number' ? ctrl.defaultValue : min;
    return (
      <div className="fcp-insp-row">
        <span className="fcp-insp-label" title={ctrl.label}>
          {ctrl.label}
        </span>
        <ProSlider
          min={min}
          max={max}
          step={step}
          defaultValue={defNum}
          ariaLabel={ctrl.label}
          value={numVal}
          onChange={(v) => onChange(v)}
        />
        <NumericInput
          value={numVal}
          min={min}
          max={max}
          step={step}
          decimals={stepDecimals(step)}
          suffix={ctrl.unit || ''}
          ariaLabel={ctrl.label}
          onChange={(v) => onChange(v)}
        />
        <span />
      </div>
    );
  }

  if (ctrl.type === 'color') {
    const strVal = typeof val === 'string' ? val : String(ctrl.defaultValue || '#ffffff');
    return (
      <div className="fcp-insp-row">
        <span className="fcp-insp-label" title={ctrl.label}>
          {ctrl.label}
        </span>
        <div style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="color"
            value={strVal}
            onChange={(e) => onChange(e.target.value)}
            aria-label={ctrl.label}
          />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--fcp-text-secondary)' }}>
            {strVal.toUpperCase()}
          </span>
        </div>
        <span />
      </div>
    );
  }

  if (ctrl.type === 'toggle') {
    const boolVal = Boolean(val);
    return (
      <div className="fcp-insp-row">
        <span className="fcp-insp-label" title={ctrl.label}>
          {ctrl.label}
        </span>
        <label style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11 }}>
          <input
            type="checkbox"
            checked={boolVal}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span>{boolVal ? 'Enabled' : 'Off'}</span>
        </label>
        <span />
      </div>
    );
  }

  if (ctrl.type === 'select') {
    const strVal = String(val);
    return (
      <div className="fcp-insp-row">
        <span className="fcp-insp-label" title={ctrl.label}>
          {ctrl.label}
        </span>
        <select
          className="fcp-select"
          style={{ gridColumn: 'span 2' }}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
        >
          {(ctrl.options || []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <span />
      </div>
    );
  }

  return null;
};

type AssetWithExtendedMeta = MediaAsset & {
  reel?: string;
  scene?: string;
  take?: string;
};

export const InspectorPane: React.FC<{ widthPx?: number }> = ({ widthPx }) => {
  const { state, dispatch, activeProject, selectedClip } = useEditor();
  const lutInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [newKeyword, setNewKeyword] = useState('');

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

  const selectedAsset = selectedClip
    ? (state.assets.find((a) => a.id === selectedClip.assetId) as AssetWithExtendedMeta | undefined) || null
    : null;

  const localTime = selectedClip
    ? clamp(state.playhead - selectedClip.startTime, 0, selectedClip.duration)
    : 0;

  const hasKfAtPlayhead = (param: 'x' | 'y' | 'scale' | 'rotation' | 'opacity') => {
    if (!selectedClip) return false;
    const list = selectedClip.transform.keyframes[param] || [];
    return list.some((k) => Math.abs(k.time - localTime) < 0.08);
  };

  const isGeneratorClip = selectedClip?.kind === 'generator';

  const tabs: { id: InspectorTab; icon: React.ReactNode; label: string }[] = [
    { id: 'video', icon: <Film size={13} />, label: 'Video' },
    { id: 'color', icon: <Palette size={13} />, label: 'Color' },
    { id: 'audio', icon: <Volume2 size={13} />, label: 'Audio' },
    {
      id: 'title',
      icon: isGeneratorClip ? <Sparkles size={13} /> : <Type size={13} />,
      label: isGeneratorClip ? 'Generator' : 'Title',
    },
    { id: 'info', icon: <Info size={13} />, label: 'Info' },
  ];

  const renderGeneratorSection = () => {
    if (!selectedClip || selectedClip.kind !== 'generator') return null;
    const gen: GeneratorSettings = selectedClip.generator || {
      presetId: 'solid-color',
      primaryColor: '#12151C',
      secondaryColor: '#1E293B',
    };
    const presetMeta = GENERATOR_PRESETS.find((g) => g.id === gen.presetId);
    const updateGen = (patch: Partial<GeneratorSettings>) =>
      dispatch({ type: 'UPDATE_CLIP_GENERATOR', clipId: selectedClip.id, patch });

    const isAnimated = (gen.speed ?? presetMeta?.defaults.speed ?? 0) > 0;

    return (
      <div className="fcp-insp-section">
        <div className="fcp-insp-section-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={12} /> Generator
          </span>
          <button
            className="fcp-icon-btn"
            style={{ height: 22, minWidth: 22 }}
            title="Reset Generator"
            onClick={() => {
              if (presetMeta) updateGen({ ...presetMeta.defaults });
            }}
          >
            <RotateCcw size={11} />
          </button>
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Preset</span>
          <select
            className="fcp-select"
            style={{ gridColumn: 'span 2' }}
            value={gen.presetId}
            onChange={(e) => {
              const nextPreset = GENERATOR_PRESETS.find((g) => g.id === e.target.value);
              if (nextPreset) {
                updateGen({ ...nextPreset.defaults });
              }
            }}
          >
            {GENERATOR_CATEGORIES.map((cat) => (
              <optgroup key={cat} label={cat}>
                {GENERATOR_PRESETS.filter((g) => g.category === cat).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <span />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--fcp-text-secondary)' }}>
            Primary
            <input
              type="color"
              value={gen.primaryColor}
              onChange={(e) => updateGen({ primaryColor: e.target.value })}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--fcp-text-secondary)' }}>
            Secondary
            <input
              type="color"
              value={gen.secondaryColor}
              onChange={(e) => updateGen({ secondaryColor: e.target.value })}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--fcp-text-secondary)' }}>
            Accent
            <input
              type="color"
              value={gen.tertiaryColor || gen.primaryColor}
              onChange={(e) => updateGen({ tertiaryColor: e.target.value })}
            />
          </label>
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Angle</span>
          <ProSlider
            min={0}
            max={360}
            step={1}
            defaultValue={135}
            ariaLabel="Gradient Angle"
            value={gen.angle ?? 135}
            onChange={(angle) => updateGen({ angle })}
          />
          <NumericInput
            value={gen.angle ?? 135}
            min={0}
            max={360}
            suffix="°"
            ariaLabel="Gradient Angle"
            onChange={(angle) => updateGen({ angle })}
          />
          <span />
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Animated</span>
          <label style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isAnimated}
              onChange={(e) =>
                updateGen({
                  speed: e.target.checked ? presetMeta?.defaults.speed || 1 : 0,
                })
              }
            />
            <span>{isAnimated ? 'Motion On' : 'Static'}</span>
          </label>
          <span />
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Speed</span>
          <ProSlider
            min={0}
            max={60}
            step={0.5}
            defaultValue={presetMeta?.defaults.speed ?? 1}
            ariaLabel="Generator Speed"
            value={gen.speed ?? 0}
            onChange={(speed) => updateGen({ speed })}
          />
          <NumericInput
            value={gen.speed ?? 0}
            min={0}
            max={60}
            step={0.5}
            decimals={1}
            suffix="x"
            ariaLabel="Generator Speed"
            onChange={(speed) => updateGen({ speed })}
          />
          <span />
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Grid / Dens</span>
          <ProSlider
            min={2}
            max={100}
            step={1}
            defaultValue={presetMeta?.defaults.density ?? 12}
            ariaLabel="Generator Density"
            value={gen.density ?? 12}
            onChange={(density) => updateGen({ density })}
          />
          <NumericInput
            value={gen.density ?? 12}
            min={2}
            max={100}
            ariaLabel="Generator Density"
            onChange={(density) => updateGen({ density })}
          />
          <span />
        </div>

        <div className="fcp-insp-row">
          <span className="fcp-insp-label">Scale</span>
          <ProSlider
            min={0.2}
            max={100}
            step={0.5}
            defaultValue={presetMeta?.defaults.scale ?? 1}
            ariaLabel="Generator Scale"
            value={gen.scale ?? 1}
            onChange={(scale) => updateGen({ scale })}
          />
          <NumericInput
            value={gen.scale ?? 1}
            min={0.2}
            max={100}
            step={0.5}
            decimals={1}
            ariaLabel="Generator Scale"
            onChange={(scale) => updateGen({ scale })}
          />
          <span />
        </div>

        <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
          <span className="fcp-insp-label">Label</span>
          <input
            className="fcp-input"
            style={{ gridColumn: 'span 2', width: '100%' }}
            placeholder="Optional burn-in / ribbon text"
            value={gen.label || ''}
            onChange={(e) => updateGen({ label: e.target.value })}
          />
          <span />
        </div>
      </div>
    );
  };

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
              style={{ width: '100%', padding: '6px 8px', resize: 'vertical', marginBottom: 8, height: 'auto' }}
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
            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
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

        {/* TRANSITION INSPECTOR */}
        {selectedTransition ? (
          (() => {
            const trCatalog = TRANSITIONS_CATALOG.find((item) => item.type === selectedTransition.type);
            const showDirection =
              trCatalog?.defaultDirection !== undefined || DIRECTIONAL_TRANSITIONS.has(selectedTransition.type);
            const currentDirection = selectedTransition.direction || trCatalog?.defaultDirection || 'left';
            const currentEasing: KeyframeEasing =
              selectedTransition.easing || trCatalog?.defaultEasing || 'ease-in-out';

            return (
              <div className="fcp-insp-section">
                <div className="fcp-insp-section-header">
                  <span>Transition: {selectedTransition.name}</span>
                  <button
                    className="fcp-icon-btn"
                    style={{ height: 22, minWidth: 22, color: '#ff7b7b' }}
                    title="Delete Transition"
                    onClick={() =>
                      dispatch({ type: 'REMOVE_TRANSITION', transitionId: selectedTransition.id })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                {/* Transition Type Switcher (all 23 grouped by category) */}
                <div className="fcp-insp-row">
                  <span className="fcp-insp-label">Type</span>
                  <select
                    className="fcp-select"
                    style={{ gridColumn: 'span 2' }}
                    value={selectedTransition.type}
                    onChange={(e) => {
                      const nextType = e.target.value as TransitionType;
                      const nextCat = TRANSITIONS_CATALOG.find((t) => t.type === nextType);
                      dispatch({
                        type: 'UPDATE_TRANSITION',
                        transitionId: selectedTransition.id,
                        patch: {
                          type: nextType,
                          name: nextCat?.name || nextType,
                          easing: nextCat?.defaultEasing ?? 'ease-in-out',
                          direction: nextCat?.defaultDirection,
                          params: nextCat ? { ...nextCat.params } : {},
                        },
                      });
                    }}
                  >
                    {TRANSITION_CATEGORIES.map((cat) => (
                      <optgroup key={cat} label={cat}>
                        {TRANSITIONS_CATALOG.filter((t) => t.category === cat).map((t) => (
                          <option key={t.type} value={t.type}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <span />
                </div>

                {/* Duration */}
                <div className="fcp-insp-row">
                  <span className="fcp-insp-label">Duration</span>
                  <ProSlider
                    min={0.15}
                    max={3.0}
                    step={0.05}
                    defaultValue={trCatalog?.defaultDuration ?? 0.75}
                    ariaLabel="Transition Duration"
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
                    max={3.0}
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

                {/* Easing */}
                <div className="fcp-insp-row">
                  <span className="fcp-insp-label">Easing</span>
                  <select
                    className="fcp-select"
                    style={{ gridColumn: 'span 2' }}
                    value={currentEasing}
                    onChange={(e) =>
                      dispatch({
                        type: 'UPDATE_TRANSITION',
                        transitionId: selectedTransition.id,
                        patch: { easing: e.target.value as KeyframeEasing },
                      })
                    }
                  >
                    <option value="linear">Linear</option>
                    <option value="ease-in">Ease In</option>
                    <option value="ease-out">Ease Out</option>
                    <option value="ease-in-out">Ease In-Out (Cubic)</option>
                  </select>
                  <span />
                </div>

                {/* Direction (for directional transitions) */}
                {showDirection && (
                  <div className="fcp-insp-row">
                    <span className="fcp-insp-label">Direction</span>
                    <div className="fcp-segmented" style={{ gridColumn: 'span 2', width: '100%' }}>
                      {(['left', 'right', 'up', 'down'] as const).map((dir) => (
                        <button
                          key={dir}
                          style={{ flex: 1, justifyContent: 'center', padding: '0 4px', textTransform: 'capitalize' }}
                          className={currentDirection === dir ? 'active' : ''}
                          onClick={() =>
                            dispatch({
                              type: 'UPDATE_TRANSITION',
                              transitionId: selectedTransition.id,
                              patch: { direction: dir },
                            })
                          }
                        >
                          {dir}
                        </button>
                      ))}
                    </div>
                    <span />
                  </div>
                )}

                {/* Custom Shader Params from Catalog */}
                {trCatalog?.controls && trCatalog.controls.length > 0 && (
                  <div
                    style={{
                      marginTop: 8,
                      paddingTop: 8,
                      borderTop: '1px solid var(--md-sys-color-outline-variant)',
                    }}
                  >
                    {trCatalog.controls.map((ctrl) => (
                      <DynamicParamControl
                        key={ctrl.key}
                        ctrl={ctrl}
                        rawValue={selectedTransition.params?.[ctrl.key]}
                        onChange={(val) =>
                          dispatch({
                            type: 'UPDATE_TRANSITION',
                            transitionId: selectedTransition.id,
                            patch: { params: { [ctrl.key]: val } },
                          })
                        }
                      />
                    ))}
                  </div>
                )}

                {trCatalog?.description && (
                  <div style={{ fontSize: 10, color: 'var(--fcp-text-muted)', marginTop: 4, marginBottom: 10 }}>
                    {trCatalog.description}
                  </div>
                )}

                <button
                  className="fcp-icon-btn active"
                  style={{ width: '100%', height: 28, fontSize: 11 }}
                  onClick={() =>
                    dispatch({
                      type: 'APPLY_TRANSITION_ALL',
                      transitionType: selectedTransition.type,
                      duration: selectedTransition.duration,
                    })
                  }
                >
                  Apply to All Edits
                </button>
              </div>
            );
          })()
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
                  {/* Generator Inspector (also surfaced on Video tab for generator clips) */}
                  {isGeneratorClip && renderGeneratorSection()}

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
                    <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                      <span className="fcp-insp-label">Opacity</span>
                      <ProSlider
                        min={0}
                        max={100}
                        defaultValue={100}
                        ariaLabel="Opacity"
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

                  {/* Transform + Anchor Pivot + PiP / Split-Screen Presets */}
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

                    {/* PiP & Split-Screen Quick Layout Presets */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 10 }}>
                      {PIP_LAYOUT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          className="fcp-icon-btn"
                          style={{
                            height: 22,
                            fontSize: 9.5,
                            padding: '0 7px',
                            borderRadius: 8,
                            background: 'rgba(255,255,255,0.05)',
                            borderColor: 'var(--md-sys-color-outline-variant)',
                          }}
                          title={`Apply ${preset.label} Layout`}
                          onClick={() => {
                            dispatch({
                              type: 'UPDATE_CLIP_TRANSFORM',
                              clipId: selectedClip.id,
                              patch: preset.transform,
                            });
                            dispatch({
                              type: 'UPDATE_CLIP_CROP',
                              clipId: selectedClip.id,
                              patch: preset.crop,
                            });
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Position X</span>
                      <ProSlider
                        min={-960}
                        max={960}
                        defaultValue={0}
                        ariaLabel="Position X"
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
                        ariaLabel="Position Y"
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
                        ariaLabel="Scale"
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
                        ariaLabel="Rotation"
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

                    {/* Anchor Pivot X / Y */}
                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Anchor X</span>
                      <ProSlider
                        min={-960}
                        max={960}
                        defaultValue={0}
                        ariaLabel="Anchor Pivot X"
                        value={selectedClip.transform.anchorX ?? 0}
                        onChange={(anchorX) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { anchorX },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.anchorX ?? 0}
                        min={-960}
                        max={960}
                        suffix="px"
                        ariaLabel="Anchor Pivot X"
                        onChange={(anchorX) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { anchorX },
                          })
                        }
                      />
                      <Crosshair size={10} style={{ color: 'var(--fcp-text-muted)', margin: '0 auto' }} />
                    </div>

                    <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                      <span className="fcp-insp-label">Anchor Y</span>
                      <ProSlider
                        min={-540}
                        max={540}
                        defaultValue={0}
                        ariaLabel="Anchor Pivot Y"
                        value={selectedClip.transform.anchorY ?? 0}
                        onChange={(anchorY) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { anchorY },
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.transform.anchorY ?? 0}
                        min={-540}
                        max={540}
                        suffix="px"
                        ariaLabel="Anchor Pivot Y"
                        onChange={(anchorY) =>
                          dispatch({
                            type: 'UPDATE_CLIP_TRANSFORM',
                            clipId: selectedClip.id,
                            patch: { anchorY },
                          })
                        }
                      />
                      <span />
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
                    {(['left', 'right', 'top', 'bottom'] as const).map((edge, idx) => (
                      <div className="fcp-insp-row" key={edge} style={idx === 3 ? { marginBottom: 0 } : undefined}>
                        <span className="fcp-insp-label" style={{ textTransform: 'capitalize' }}>
                          {edge}
                        </span>
                        <ProSlider
                          min={0}
                          max={50}
                          defaultValue={0}
                          ariaLabel={`Crop ${edge}`}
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
                          max={50}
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

                  {/* Ken Burns */}
                  {(() => {
                    const kb: ClipKenBurns = selectedClip.kenBurns || {
                      enabled: false,
                      startRect: { x: 0, y: 0, scale: 1 },
                      endRect: { x: 0, y: 0, scale: 1.15 },
                      easing: 'ease-in-out',
                    };
                    const updateKb = (patch: Partial<ClipKenBurns>) =>
                      dispatch({ type: 'UPDATE_CLIP_KEN_BURNS', clipId: selectedClip.id, patch });

                    return (
                      <div className="fcp-insp-section">
                        <div className="fcp-insp-section-header">
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={kb.enabled}
                              onChange={(e) => updateKb({ enabled: e.target.checked })}
                            />
                            Ken Burns
                          </label>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {kb.enabled && (
                              <button
                                className="fcp-icon-btn"
                                style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                                title="Swap Start and End"
                                onClick={() =>
                                  updateKb({
                                    startRect: { ...kb.endRect },
                                    endRect: { ...kb.startRect },
                                  })
                                }
                              >
                                Swap
                              </button>
                            )}
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 22, minWidth: 22 }}
                              title="Reset Ken Burns"
                              onClick={() =>
                                dispatch({ type: 'UPDATE_CLIP_KEN_BURNS', clipId: selectedClip.id, patch: null })
                              }
                            >
                              <RotateCcw size={11} />
                            </button>
                          </div>
                        </div>

                        {kb.enabled && (
                          <>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Start Scale</span>
                              <ProSlider
                                min={0.5}
                                max={2.5}
                                step={0.02}
                                defaultValue={1}
                                ariaLabel="Ken Burns Start Scale"
                                value={kb.startRect.scale}
                                onChange={(scale) => updateKb({ startRect: { ...kb.startRect, scale } })}
                              />
                              <NumericInput
                                value={kb.startRect.scale}
                                min={0.5}
                                max={2.5}
                                step={0.02}
                                decimals={2}
                                suffix="x"
                                ariaLabel="Ken Burns Start Scale"
                                onChange={(scale) => updateKb({ startRect: { ...kb.startRect, scale } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Start X</span>
                              <ProSlider
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Ken Burns Start X"
                                value={kb.startRect.x}
                                onChange={(x) => updateKb({ startRect: { ...kb.startRect, x } })}
                              />
                              <NumericInput
                                value={kb.startRect.x}
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Ken Burns Start X"
                                onChange={(x) => updateKb({ startRect: { ...kb.startRect, x } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Start Y</span>
                              <ProSlider
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Ken Burns Start Y"
                                value={kb.startRect.y}
                                onChange={(y) => updateKb({ startRect: { ...kb.startRect, y } })}
                              />
                              <NumericInput
                                value={kb.startRect.y}
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Ken Burns Start Y"
                                onChange={(y) => updateKb({ startRect: { ...kb.startRect, y } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">End Scale</span>
                              <ProSlider
                                min={0.5}
                                max={2.5}
                                step={0.02}
                                defaultValue={1.15}
                                ariaLabel="Ken Burns End Scale"
                                value={kb.endRect.scale}
                                onChange={(scale) => updateKb({ endRect: { ...kb.endRect, scale } })}
                              />
                              <NumericInput
                                value={kb.endRect.scale}
                                min={0.5}
                                max={2.5}
                                step={0.02}
                                decimals={2}
                                suffix="x"
                                ariaLabel="Ken Burns End Scale"
                                onChange={(scale) => updateKb({ endRect: { ...kb.endRect, scale } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">End X</span>
                              <ProSlider
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Ken Burns End X"
                                value={kb.endRect.x}
                                onChange={(x) => updateKb({ endRect: { ...kb.endRect, x } })}
                              />
                              <NumericInput
                                value={kb.endRect.x}
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Ken Burns End X"
                                onChange={(x) => updateKb({ endRect: { ...kb.endRect, x } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">End Y</span>
                              <ProSlider
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Ken Burns End Y"
                                value={kb.endRect.y}
                                onChange={(y) => updateKb({ endRect: { ...kb.endRect, y } })}
                              />
                              <NumericInput
                                value={kb.endRect.y}
                                min={-0.5}
                                max={0.5}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Ken Burns End Y"
                                onChange={(y) => updateKb({ endRect: { ...kb.endRect, y } })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                              <span className="fcp-insp-label">Easing</span>
                              <select
                                className="fcp-select"
                                style={{ gridColumn: 'span 2' }}
                                value={kb.easing || 'ease-in-out'}
                                onChange={(e) => updateKb({ easing: e.target.value as KeyframeEasing })}
                              >
                                <option value="linear">Linear</option>
                                <option value="ease-in">Ease In</option>
                                <option value="ease-out">Ease Out</option>
                                <option value="ease-in-out">Ease In-Out</option>
                              </select>
                              <span />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Shape Mask */}
                  {(() => {
                    const mask: ClipMask = selectedClip.mask || {
                      enabled: false,
                      shape: 'rectangle',
                      x: 0,
                      y: 0,
                      width: 0.6,
                      height: 0.6,
                      rotation: 0,
                      feather: 10,
                      invert: false,
                    };
                    const activeShape = mask.enabled ? mask.shape : 'none';
                    const updateMask = (patch: Partial<ClipMask>) =>
                      dispatch({ type: 'UPDATE_CLIP_MASK', clipId: selectedClip.id, patch });

                    return (
                      <div className="fcp-insp-section">
                        <div className="fcp-insp-section-header">
                          <span>Shape Mask</span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              className={`fcp-icon-btn ${state.viewerOverlay === 'mask' ? 'active' : ''}`}
                              style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                              title="Edit Shape Mask directly in Viewer"
                              onClick={() => {
                                if (!mask.enabled) {
                                  updateMask({ enabled: true, shape: mask.shape || 'rectangle' });
                                }
                                dispatch({
                                  type: 'SET_VIEWER_OVERLAY',
                                  mode: state.viewerOverlay === 'mask' ? 'none' : 'mask',
                                });
                              }}
                            >
                              <Scan size={11} /> Edit in Viewer
                            </button>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 22, minWidth: 22 }}
                              title="Reset Mask"
                              onClick={() =>
                                dispatch({ type: 'UPDATE_CLIP_MASK', clipId: selectedClip.id, patch: null })
                              }
                            >
                              <RotateCcw size={11} />
                            </button>
                          </div>
                        </div>

                        <div className="fcp-insp-row" style={!mask.enabled ? { marginBottom: 0 } : undefined}>
                          <span className="fcp-insp-label">Shape</span>
                          <div className="fcp-segmented" style={{ gridColumn: 'span 2', width: '100%' }}>
                            {(
                              [
                                ['none', 'None'],
                                ['rectangle', 'Rectangle'],
                                ['ellipse', 'Ellipse'],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                style={{ flex: 1, justifyContent: 'center', padding: '0 4px' }}
                                className={activeShape === id ? 'active' : ''}
                                onClick={() => {
                                  if (id === 'none') {
                                    updateMask({ enabled: false });
                                  } else {
                                    updateMask({ enabled: true, shape: id });
                                  }
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <span />
                        </div>

                        {mask.enabled && (
                          <>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Center X</span>
                              <ProSlider
                                min={-1}
                                max={1}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Mask X"
                                value={mask.x}
                                onChange={(x) => updateMask({ x })}
                              />
                              <NumericInput
                                value={mask.x}
                                min={-1}
                                max={1}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Mask X"
                                onChange={(x) => updateMask({ x })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Center Y</span>
                              <ProSlider
                                min={-1}
                                max={1}
                                step={0.01}
                                defaultValue={0}
                                ariaLabel="Mask Y"
                                value={mask.y}
                                onChange={(y) => updateMask({ y })}
                              />
                              <NumericInput
                                value={mask.y}
                                min={-1}
                                max={1}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Mask Y"
                                onChange={(y) => updateMask({ y })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Width</span>
                              <ProSlider
                                min={0.05}
                                max={1}
                                step={0.01}
                                defaultValue={0.6}
                                ariaLabel="Mask Width"
                                value={mask.width}
                                onChange={(width) => updateMask({ width })}
                              />
                              <NumericInput
                                value={mask.width}
                                min={0.05}
                                max={1}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Mask Width"
                                onChange={(width) => updateMask({ width })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Height</span>
                              <ProSlider
                                min={0.05}
                                max={1}
                                step={0.01}
                                defaultValue={0.6}
                                ariaLabel="Mask Height"
                                value={mask.height}
                                onChange={(height) => updateMask({ height })}
                              />
                              <NumericInput
                                value={mask.height}
                                min={0.05}
                                max={1}
                                step={0.01}
                                decimals={2}
                                ariaLabel="Mask Height"
                                onChange={(height) => updateMask({ height })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Rotation</span>
                              <ProSlider
                                min={-180}
                                max={180}
                                step={1}
                                defaultValue={0}
                                ariaLabel="Mask Rotation"
                                value={mask.rotation ?? 0}
                                onChange={(rotation) => updateMask({ rotation })}
                              />
                              <NumericInput
                                value={mask.rotation ?? 0}
                                min={-180}
                                max={180}
                                suffix="°"
                                ariaLabel="Mask Rotation"
                                onChange={(rotation) => updateMask({ rotation })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Feather</span>
                              <ProSlider
                                min={0}
                                max={100}
                                step={1}
                                defaultValue={10}
                                ariaLabel="Mask Feather"
                                value={mask.feather}
                                onChange={(feather) => updateMask({ feather })}
                              />
                              <NumericInput
                                value={mask.feather}
                                min={0}
                                max={100}
                                suffix="%"
                                ariaLabel="Mask Feather"
                                onChange={(feather) => updateMask({ feather })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                              <span className="fcp-insp-label">Invert</span>
                              <label style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={mask.invert}
                                  onChange={(e) => updateMask({ invert: e.target.checked })}
                                />
                                <span>Invert Mask Matte</span>
                              </label>
                              <span />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Chroma Key (Green / Blue Screen) */}
                  {(() => {
                    const ck: ClipChromaKey = selectedClip.chromaKey || {
                      enabled: false,
                      color: '#00b140',
                      tolerance: 35,
                      softness: 15,
                      spillSuppression: 40,
                      edgeThin: 0,
                    };
                    const updateCk = (patch: Partial<ClipChromaKey>) =>
                      dispatch({ type: 'UPDATE_CLIP_CHROMA_KEY', clipId: selectedClip.id, patch });

                    return (
                      <div className="fcp-insp-section">
                        <div className="fcp-insp-section-header">
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={ck.enabled}
                              onChange={(e) => updateCk({ enabled: e.target.checked })}
                            />
                            Chroma Key
                          </label>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              className={`fcp-icon-btn ${state.viewerOverlay === 'eyedropper' ? 'active' : ''}`}
                              style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                              title="Pick Key Color from Viewer"
                              onClick={() => {
                                if (!ck.enabled) updateCk({ enabled: true });
                                dispatch({
                                  type: 'SET_VIEWER_OVERLAY',
                                  mode: state.viewerOverlay === 'eyedropper' ? 'none' : 'eyedropper',
                                });
                              }}
                            >
                              <Pipette size={11} /> Eyedropper
                            </button>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 22, minWidth: 22 }}
                              title="Reset Chroma Key"
                              onClick={() =>
                                dispatch({ type: 'UPDATE_CLIP_CHROMA_KEY', clipId: selectedClip.id, patch: null })
                              }
                            >
                              <RotateCcw size={11} />
                            </button>
                          </div>
                        </div>

                        {ck.enabled && (
                          <>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Key Color</span>
                              <div style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6 }}>
                                <input
                                  type="color"
                                  value={ck.color}
                                  onChange={(e) => updateCk({ color: e.target.value })}
                                  aria-label="Chroma Key Color"
                                />
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 22, fontSize: 9.5, padding: '0 6px', background: 'rgba(0,177,64,0.18)', color: '#6dd58c' }}
                                  onClick={() => updateCk({ color: '#00b140' })}
                                >
                                  Green
                                </button>
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 22, fontSize: 9.5, padding: '0 6px', background: 'rgba(0,71,187,0.22)', color: '#93c5fd' }}
                                  onClick={() => updateCk({ color: '#0047bb' })}
                                >
                                  Blue
                                </button>
                              </div>
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Similarity</span>
                              <ProSlider
                                min={0}
                                max={100}
                                step={1}
                                defaultValue={35}
                                ariaLabel="Chroma Key Similarity"
                                value={ck.tolerance}
                                onChange={(tolerance) => updateCk({ tolerance })}
                              />
                              <NumericInput
                                value={ck.tolerance}
                                min={0}
                                max={100}
                                suffix="%"
                                ariaLabel="Chroma Key Similarity"
                                onChange={(tolerance) => updateCk({ tolerance })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Smoothness</span>
                              <ProSlider
                                min={0}
                                max={100}
                                step={1}
                                defaultValue={15}
                                ariaLabel="Chroma Key Smoothness"
                                value={ck.softness}
                                onChange={(softness) => updateCk({ softness })}
                              />
                              <NumericInput
                                value={ck.softness}
                                min={0}
                                max={100}
                                suffix="%"
                                ariaLabel="Chroma Key Smoothness"
                                onChange={(softness) => updateCk({ softness })}
                              />
                              <span />
                            </div>
                            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                              <span className="fcp-insp-label">Spill</span>
                              <ProSlider
                                min={0}
                                max={100}
                                step={1}
                                defaultValue={40}
                                ariaLabel="Chroma Key Spill Suppression"
                                value={ck.spillSuppression}
                                onChange={(spillSuppression) => updateCk({ spillSuppression })}
                              />
                              <NumericInput
                                value={ck.spillSuppression}
                                min={0}
                                max={100}
                                suffix="%"
                                ariaLabel="Chroma Key Spill Suppression"
                                onChange={(spillSuppression) => updateCk({ spillSuppression })}
                              />
                              <span />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Speed & Retiming */}
                  <div className="fcp-insp-section">
                    <div className="fcp-insp-section-header">
                      <span>Speed & Retiming</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="fcp-icon-btn"
                          style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                          title="Insert Freeze Frame at Playhead (⌥F)"
                          onClick={() =>
                            dispatch({ type: 'INSERT_FREEZE_FRAME', clipId: selectedClip.id })
                          }
                        >
                          <Snowflake size={11} /> Freeze Frame
                        </button>
                        <button
                          className="fcp-icon-btn"
                          style={{ height: 22, minWidth: 22 }}
                          title="Reset Speed"
                          onClick={() => {
                            dispatch({
                              type: 'SET_CLIP_SPEED',
                              clipId: selectedClip.id,
                              speed: 1,
                              reversed: false,
                            });
                            dispatch({
                              type: 'UPDATE_CLIP_SPEED_RAMP',
                              clipId: selectedClip.id,
                              patch: null,
                            });
                          }}
                        >
                          <RotateCcw size={11} />
                        </button>
                      </div>
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Speed</span>
                      <ProSlider
                        min={0.1}
                        max={4}
                        step={0.05}
                        defaultValue={1}
                        ariaLabel="Playback Speed"
                        value={selectedClip.speed}
                        onChange={(speed) =>
                          dispatch({
                            type: 'SET_CLIP_SPEED',
                            clipId: selectedClip.id,
                            speed,
                          })
                        }
                      />
                      <NumericInput
                        value={selectedClip.speed}
                        min={0.1}
                        max={4}
                        step={0.05}
                        decimals={2}
                        suffix="x"
                        ariaLabel="Playback Speed"
                        onChange={(speed) =>
                          dispatch({
                            type: 'SET_CLIP_SPEED',
                            clipId: selectedClip.id,
                            speed,
                          })
                        }
                      />
                      <span />
                    </div>

                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Direction</span>
                      <label style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={selectedClip.reversed}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_CLIP_SPEED',
                              clipId: selectedClip.id,
                              reversed: e.target.checked,
                            })
                          }
                        />
                        <span>Reverse Clip</span>
                      </label>
                      <span />
                    </div>

                    <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                      <span className="fcp-insp-label">Speed Ramp</span>
                      <select
                        className="fcp-select"
                        style={{ gridColumn: 'span 2' }}
                        value={selectedClip.speedRamp?.enabled ? selectedClip.speedRamp.preset || 'custom' : 'none'}
                        onChange={(e) => {
                          const found = SPEED_RAMP_PRESETS.find((p) => p.id === e.target.value);
                          dispatch({
                            type: 'UPDATE_CLIP_SPEED_RAMP',
                            clipId: selectedClip.id,
                            patch: found ? found.config : null,
                          });
                        }}
                      >
                        {SPEED_RAMP_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <span />
                    </div>
                  </div>

                  {/* Schema-Driven Applied Effects Stack */}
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
                      selectedClip.effects.map((fx, idx) => {
                        const catalogDef = EFFECTS_CATALOG.find((e) => e.type === fx.type);
                        return (
                          <div
                            key={fx.id}
                            style={{
                              background: 'rgba(255,255,255,0.035)',
                              border: '1px solid var(--md-sys-color-outline-variant)',
                              borderRadius: 8,
                              padding: '8px 8px 6px',
                              marginBottom: idx === selectedClip.effects.length - 1 ? 0 : 8,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                marginBottom: 6,
                                gap: 4,
                              }}
                            >
                              <label
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  minWidth: 0,
                                }}
                              >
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
                                {catalogDef?.accent && (
                                  <span
                                    style={{
                                      width: 6,
                                      height: 6,
                                      borderRadius: '50%',
                                      background: catalogDef.accent,
                                      flexShrink: 0,
                                    }}
                                  />
                                )}
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {fx.name}
                                </span>
                              </label>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 20, minWidth: 20, padding: 0 }}
                                  title="Move Effect Up"
                                  disabled={idx === 0}
                                  onClick={() =>
                                    dispatch({
                                      type: 'REORDER_EFFECT',
                                      clipId: selectedClip.id,
                                      effectId: fx.id,
                                      direction: 'up',
                                    })
                                  }
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 20, minWidth: 20, padding: 0 }}
                                  title="Move Effect Down"
                                  disabled={idx === selectedClip.effects.length - 1}
                                  onClick={() =>
                                    dispatch({
                                      type: 'REORDER_EFFECT',
                                      clipId: selectedClip.id,
                                      effectId: fx.id,
                                      direction: 'down',
                                    })
                                  }
                                >
                                  <ArrowDown size={11} />
                                </button>
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 20, minWidth: 20, padding: 0 }}
                                  title="Reset Effect Parameters"
                                  onClick={() =>
                                    dispatch({
                                      type: 'UPDATE_EFFECT',
                                      clipId: selectedClip.id,
                                      effectId: fx.id,
                                      patch: {
                                        intensity: catalogDef?.defaultIntensity ?? 50,
                                        params: { ...(catalogDef?.defaultParams || {}) },
                                      },
                                    })
                                  }
                                >
                                  <RotateCcw size={10} />
                                </button>
                                <button
                                  className="fcp-icon-btn"
                                  style={{ height: 20, minWidth: 20, padding: 0, color: '#ff7b7b' }}
                                  title="Delete Effect"
                                  onClick={() =>
                                    dispatch({ type: 'REMOVE_EFFECT', clipId: selectedClip.id, effectId: fx.id })
                                  }
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </div>

                            {/* Master Amount / Mix */}
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Amount</span>
                              <ProSlider
                                min={0}
                                max={100}
                                defaultValue={catalogDef?.defaultIntensity ?? 50}
                                ariaLabel={`${fx.name} Amount`}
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

                            {/* Dynamic Schema Controls from EFFECTS_CATALOG */}
                            {catalogDef?.controls.map((ctrl) => (
                              <DynamicParamControl
                                key={ctrl.key}
                                ctrl={ctrl}
                                rawValue={fx.params?.[ctrl.key]}
                                onChange={(val) =>
                                  dispatch({
                                    type: 'UPDATE_EFFECT',
                                    clipId: selectedClip.id,
                                    effectId: fx.id,
                                    patch: { params: { [ctrl.key]: val } },
                                  })
                                }
                              />
                            ))}
                          </div>
                        );
                      })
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

                  {/* RGB / Luma Curves */}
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

                  {/* 3D .cube LUT Importer */}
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
                        <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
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
                <>
                  {/* Role & Channel Routing */}
                  <div className="fcp-insp-section">
                    <div className="fcp-insp-section-header">
                      <span>Role & Routing</span>
                    </div>
                    <div className="fcp-insp-row">
                      <span className="fcp-insp-label">Role</span>
                      <select
                        className="fcp-select"
                        style={{ gridColumn: 'span 2' }}
                        value={selectedClip.role || (selectedClip.kind === 'audio' ? 'music' : selectedClip.kind === 'title' ? 'titles' : 'video')}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_CLIP_ROLE',
                            clipId: selectedClip.id,
                            role: e.target.value as ClipRole,
                          })
                        }
                      >
                        <option value="dialogue">Dialogue</option>
                        <option value="music">Music</option>
                        <option value="effects">SFX / Effects</option>
                        <option value="video">Video</option>
                        <option value="titles">Titles</option>
                      </select>
                      <span />
                    </div>
                    <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                      <span className="fcp-insp-label">Channels</span>
                      <select
                        className="fcp-select"
                        style={{ gridColumn: 'span 2' }}
                        value={selectedClip.audio.channelMode || 'stereo'}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_CLIP_AUDIO',
                            clipId: selectedClip.id,
                            patch: {
                              channelMode: e.target.value as 'stereo' | 'mono' | 'dual-mono-l' | 'dual-mono-r',
                            },
                          })
                        }
                      >
                        <option value="stereo">Stereo</option>
                        <option value="mono">Mono Sum</option>
                        <option value="dual-mono-l">Dual Mono (Left)</option>
                        <option value="dual-mono-r">Dual Mono (Right)</option>
                      </select>
                      <span />
                    </div>
                  </div>

                  <div className="fcp-insp-section">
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
                      <button
                        className="fcp-kf-btn"
                        title="Add Volume Keyframe at Playhead"
                        onClick={() =>
                          dispatch({
                            type: 'ADD_AUDIO_KEYFRAME',
                            clipId: selectedClip.id,
                            localTime,
                            value: selectedClip.audio.volumeDb,
                          })
                        }
                      >
                        <Diamond size={10} />
                      </button>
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

                    {/* Voice Isolation & Auto-Ducking */}
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                      <div className="fcp-insp-section-header" style={{ marginBottom: 8 }}>
                        <span>Enhancements</span>
                      </div>

                      <div className="fcp-insp-row">
                        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 5, fontSize: 10.5, fontWeight: 600, color: 'var(--md-sys-color-on-surface-variant)', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={(selectedClip.audio.voiceIsolation ?? 0) > 0}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_CLIP_AUDIO',
                                clipId: selectedClip.id,
                                patch: { voiceIsolation: e.target.checked ? 65 : 0 },
                              })
                            }
                          />
                          Voice Iso
                        </label>
                        <ProSlider
                          min={0}
                          max={100}
                          step={1}
                          defaultValue={0}
                          ariaLabel="Voice Isolation Strength"
                          value={selectedClip.audio.voiceIsolation ?? 0}
                          onChange={(voiceIsolation) =>
                            dispatch({
                              type: 'UPDATE_CLIP_AUDIO',
                              clipId: selectedClip.id,
                              patch: { voiceIsolation },
                            })
                          }
                        />
                        <NumericInput
                          value={selectedClip.audio.voiceIsolation ?? 0}
                          min={0}
                          max={100}
                          suffix="%"
                          ariaLabel="Voice Isolation Strength"
                          onChange={(voiceIsolation) =>
                            dispatch({
                              type: 'UPDATE_CLIP_AUDIO',
                              clipId: selectedClip.id,
                              patch: { voiceIsolation },
                            })
                          }
                        />
                        <span />
                      </div>

                      <div className="fcp-insp-row">
                        <span className="fcp-insp-label">Auto-Duck</span>
                        <label style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(selectedClip.audio.autoDuck)}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_CLIP_AUDIO',
                                clipId: selectedClip.id,
                                patch: { autoDuck: e.target.checked },
                              })
                            }
                          />
                          <span>Duck under Dialogue</span>
                        </label>
                        <span />
                      </div>

                      <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                        <span className="fcp-insp-label">Duck / Gate</span>
                        <ProSlider
                          min={-60}
                          max={0}
                          step={1}
                          defaultValue={-18}
                          ariaLabel="Ducking / Gate dB"
                          value={selectedClip.audio.noiseGateDb ?? -18}
                          onChange={(noiseGateDb) =>
                            dispatch({
                              type: 'UPDATE_CLIP_AUDIO',
                              clipId: selectedClip.id,
                              patch: { noiseGateDb },
                            })
                          }
                        />
                        <NumericInput
                          value={selectedClip.audio.noiseGateDb ?? -18}
                          min={-60}
                          max={0}
                          suffix="dB"
                          ariaLabel="Ducking / Gate dB"
                          onChange={(noiseGateDb) =>
                            dispatch({
                              type: 'UPDATE_CLIP_AUDIO',
                              clipId: selectedClip.id,
                              patch: { noiseGateDb },
                            })
                          }
                        />
                        <span />
                      </div>
                    </div>

                    {/* 3-Band EQ & High-Pass Filter + Vocal Compressor */}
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
                            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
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
                                Vocal Compressor / Limiter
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
                            <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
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

                  {/* Audio Keyframes Summary & Clear */}
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">
                      <span>Audio Keyframes ({selectedClip.audio.volumeKeyframes?.length || 0})</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="fcp-icon-btn"
                          style={{ height: 22, fontSize: 10, padding: '0 7px' }}
                          onClick={() =>
                            dispatch({
                              type: 'ADD_AUDIO_KEYFRAME',
                              clipId: selectedClip.id,
                              localTime,
                              value: selectedClip.audio.volumeDb,
                            })
                          }
                        >
                          <Plus size={10} /> Add
                        </button>
                        {(selectedClip.audio.volumeKeyframes?.length || 0) > 0 && (
                          <button
                            className="fcp-icon-btn"
                            style={{ height: 22, fontSize: 10, padding: '0 7px', color: '#ff7b7b' }}
                            onClick={() =>
                              dispatch({
                                type: 'UPDATE_CLIP_AUDIO',
                                clipId: selectedClip.id,
                                patch: { volumeKeyframes: [] },
                              })
                            }
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    {!selectedClip.audio.volumeKeyframes || selectedClip.audio.volumeKeyframes.length === 0 ? (
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        No volume keyframes. Click Add or Option-click the waveform rubber-band on the timeline.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {selectedClip.audio.volumeKeyframes.map((kf, idx) => (
                          <div
                            key={`${kf.time}-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '4px 8px',
                              borderRadius: 8,
                              background: 'rgba(255,255,255,0.04)',
                              fontSize: 10.5,
                              fontFamily: 'var(--font-mono)',
                            }}
                          >
                            <span>{formatTimecode(kf.time, activeProject.fps)}</span>
                            <span style={{ color: 'var(--md-sys-color-primary)' }}>{kf.value.toFixed(1)} dB</span>
                            <button
                              className="fcp-icon-btn"
                              style={{ height: 18, minWidth: 18, padding: 0, color: '#ff7b7b' }}
                              title="Delete Keyframe"
                              onClick={() =>
                                dispatch({
                                  type: 'DELETE_AUDIO_KEYFRAME',
                                  clipId: selectedClip.id,
                                  index: idx,
                                })
                              }
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TITLE / GENERATOR INSPECTOR */}
              {state.inspectorTab === 'title' && (
                isGeneratorClip ? (
                  renderGeneratorSection()
                ) : (
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    {!selectedClip.title ? (
                      <div style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>
                        Select a Title or Generator clip on the timeline to edit typography, animation, and styling.
                      </div>
                    ) : (
                      (() => {
                        const title = selectedClip.title;
                        const updateTitle = (patch: Partial<TitleSettings>) =>
                          dispatch({ type: 'UPDATE_CLIP_TITLE', clipId: selectedClip.id, patch });

                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className="fcp-insp-section-header" style={{ marginBottom: 2 }}>
                              <span>Title Typography</span>
                              <button
                                className="fcp-icon-btn"
                                style={{ height: 22, minWidth: 22 }}
                                title="Reset Title Preset"
                                onClick={() => {
                                  const match = TITLE_PRESETS.find((p) => p.id === title.presetId) || TITLE_PRESETS[0];
                                  updateTitle({ ...match.defaults });
                                }}
                              >
                                <RotateCcw size={11} />
                              </button>
                            </div>

                            {/* Preset Switcher (all 16 presets grouped by category) */}
                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Preset</span>
                              <select
                                className="fcp-select"
                                style={{ gridColumn: 'span 2' }}
                                value={title.presetId}
                                onChange={(e) => {
                                  const nextPreset = TITLE_PRESETS.find((p) => p.id === e.target.value);
                                  if (nextPreset) {
                                    updateTitle({
                                      ...nextPreset.defaults,
                                      text: title.text || nextPreset.defaults.text,
                                    });
                                  }
                                }}
                              >
                                {TITLE_CATEGORIES.map((cat) => (
                                  <optgroup key={cat} label={cat}>
                                    {TITLE_PRESETS.filter((p) => p.category === cat).map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                              <span />
                            </div>

                            <div>
                              <div style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)', marginBottom: 4 }}>
                                Headline Text
                              </div>
                              <input
                                className="fcp-input"
                                style={{ width: '100%', height: 28 }}
                                value={title.text}
                                onChange={(e) => updateTitle({ text: e.target.value })}
                              />
                            </div>

                            <div>
                              <div style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)', marginBottom: 4 }}>
                                Subtitle / Caption
                              </div>
                              <input
                                className="fcp-input"
                                style={{ width: '100%', height: 28 }}
                                value={title.subtitle || ''}
                                onChange={(e) => updateTitle({ subtitle: e.target.value })}
                              />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Badge</span>
                              <input
                                className="fcp-input"
                                style={{ gridColumn: 'span 2', width: '100%' }}
                                placeholder="Optional badge (e.g. LIVE)"
                                value={title.badgeText || ''}
                                onChange={(e) => updateTitle({ badgeText: e.target.value })}
                              />
                              <span />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Font</span>
                              <select
                                className="fcp-select"
                                style={{ gridColumn: 'span 2' }}
                                value={title.fontFamily}
                                onChange={(e) => updateTitle({ fontFamily: e.target.value })}
                              >
                                {FONT_FAMILIES.map((f) => (
                                  <option key={f.label} value={f.value}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                              <span />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Weight</span>
                              <select
                                className="fcp-select"
                                style={{ gridColumn: 'span 2' }}
                                value={String(title.fontWeight ?? 700)}
                                onChange={(e) => updateTitle({ fontWeight: Number(e.target.value) })}
                              >
                                <option value="400">Regular (400)</option>
                                <option value="500">Medium (500)</option>
                                <option value="600">SemiBold (600)</option>
                                <option value="700">Bold (700)</option>
                                <option value="800">ExtraBold (800)</option>
                                <option value="900">Black (900)</option>
                              </select>
                              <span />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Align</span>
                              <div className="fcp-segmented" style={{ gridColumn: 'span 2', width: '100%' }}>
                                {(['left', 'center', 'right'] as const).map((al) => (
                                  <button
                                    key={al}
                                    style={{ flex: 1, justifyContent: 'center', textTransform: 'capitalize' }}
                                    className={title.align === al ? 'active' : ''}
                                    onClick={() => updateTitle({ align: al })}
                                  >
                                    {al}
                                  </button>
                                ))}
                              </div>
                              <span />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Size</span>
                              <ProSlider
                                min={18}
                                max={160}
                                defaultValue={64}
                                ariaLabel="Title Font Size"
                                value={title.fontSize}
                                onChange={(fontSize) => updateTitle({ fontSize })}
                              />
                              <NumericInput
                                value={title.fontSize}
                                min={18}
                                max={160}
                                suffix="px"
                                ariaLabel="Title Font Size"
                                onChange={(fontSize) => updateTitle({ fontSize })}
                              />
                              <span />
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Tracking</span>
                              <ProSlider
                                min={-4}
                                max={24}
                                step={0.5}
                                defaultValue={2}
                                ariaLabel="Letter Spacing"
                                value={title.tracking ?? 2}
                                onChange={(tracking) => updateTitle({ tracking })}
                              />
                              <NumericInput
                                value={title.tracking ?? 2}
                                min={-4}
                                max={24}
                                step={0.5}
                                decimals={1}
                                suffix="px"
                                ariaLabel="Letter Spacing"
                                onChange={(tracking) => updateTitle({ tracking })}
                              />
                              <span />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5 }}>
                                Text
                                <input
                                  type="color"
                                  value={title.color}
                                  onChange={(e) => updateTitle({ color: e.target.value })}
                                />
                              </label>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5 }}>
                                Accent
                                <input
                                  type="color"
                                  value={title.accentColor}
                                  onChange={(e) => updateTitle({ accentColor: e.target.value })}
                                />
                              </label>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5 }}>
                                Stroke
                                <input
                                  type="color"
                                  value={title.strokeColor || '#000000'}
                                  onChange={(e) => updateTitle({ strokeColor: e.target.value })}
                                />
                              </label>
                            </div>

                            <div className="fcp-insp-row">
                              <span className="fcp-insp-label">Stroke W</span>
                              <ProSlider
                                min={0}
                                max={20}
                                step={0.5}
                                defaultValue={0}
                                ariaLabel="Title Stroke Width"
                                value={title.strokeWidth ?? 0}
                                onChange={(strokeWidth) => updateTitle({ strokeWidth })}
                              />
                              <NumericInput
                                value={title.strokeWidth ?? 0}
                                min={0}
                                max={20}
                                step={0.5}
                                decimals={1}
                                suffix="px"
                                ariaLabel="Title Stroke Width"
                                onChange={(strokeWidth) => updateTitle({ strokeWidth })}
                              />
                              <span />
                            </div>

                            {/* Background Box */}
                            <div style={{ paddingTop: 8, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={title.showBackground}
                                    onChange={(e) => updateTitle({ showBackground: e.target.checked })}
                                  />
                                  Background Matte
                                </label>
                                {title.showBackground && (
                                  <input
                                    type="color"
                                    value={title.bgColor || '#0e1016'}
                                    onChange={(e) => updateTitle({ bgColor: e.target.value })}
                                    aria-label="Background Matte Color"
                                  />
                                )}
                              </div>
                              {title.showBackground && (
                                <div className="fcp-insp-row">
                                  <span className="fcp-insp-label">BG Opacity</span>
                                  <ProSlider
                                    min={0}
                                    max={100}
                                    defaultValue={75}
                                    ariaLabel="Title Background Opacity"
                                    value={title.bgOpacity ?? 75}
                                    onChange={(bgOpacity) => updateTitle({ bgOpacity })}
                                  />
                                  <NumericInput
                                    value={title.bgOpacity ?? 75}
                                    min={0}
                                    max={100}
                                    suffix="%"
                                    ariaLabel="Title Background Opacity"
                                    onChange={(bgOpacity) => updateTitle({ bgOpacity })}
                                  />
                                  <span />
                                </div>
                              )}
                            </div>

                            {/* Animation & Position */}
                            <div style={{ paddingTop: 8, borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>
                              <div className="fcp-insp-row">
                                <span className="fcp-insp-label">Animation</span>
                                <select
                                  className="fcp-select"
                                  style={{ gridColumn: 'span 2' }}
                                  value={title.animation || 'fade'}
                                  onChange={(e) =>
                                    updateTitle({
                                      animation: e.target.value as TitleSettings['animation'],
                                    })
                                  }
                                >
                                  <option value="none">None</option>
                                  <option value="fade">Fade</option>
                                  <option value="slide-up">Slide Up</option>
                                  <option value="pop">Pop</option>
                                  <option value="typewriter">Typewriter</option>
                                  <option value="blur-in">Blur In</option>
                                </select>
                                <span />
                              </div>

                              <div className="fcp-insp-row">
                                <span className="fcp-insp-label">Pos X</span>
                                <ProSlider
                                  min={-960}
                                  max={960}
                                  defaultValue={0}
                                  ariaLabel="Title Position X"
                                  value={title.posX ?? 0}
                                  onChange={(posX) => updateTitle({ posX })}
                                />
                                <NumericInput
                                  value={title.posX ?? 0}
                                  min={-960}
                                  max={960}
                                  suffix="px"
                                  ariaLabel="Title Position X"
                                  onChange={(posX) => updateTitle({ posX })}
                                />
                                <span />
                              </div>

                              <div className="fcp-insp-row" style={{ marginBottom: 0 }}>
                                <span className="fcp-insp-label">Pos Y</span>
                                <ProSlider
                                  min={-540}
                                  max={540}
                                  defaultValue={0}
                                  ariaLabel="Title Position Y"
                                  value={title.posY ?? 0}
                                  onChange={(posY) => updateTitle({ posY })}
                                />
                                <NumericInput
                                  value={title.posY ?? 0}
                                  min={-540}
                                  max={540}
                                  suffix="px"
                                  ariaLabel="Title Position Y"
                                  onChange={(posY) => updateTitle({ posY })}
                                />
                                <span />
                              </div>
                            </div>
                          </div>
                        );
                      })()
                    )}
                  </div>
                )
              )}

              {/* INFO INSPECTOR */}
              {state.inspectorTab === 'info' && (
                <>
                  {/* Technical Specs */}
                  <div className="fcp-insp-section" style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 11 }}>
                    <div className="fcp-insp-section-header" style={{ marginBottom: 2 }}>
                      <span>Clip & Media Specs</span>
                      {(() => {
                        const role: ClipRole =
                          selectedClip.role ||
                          (selectedClip.kind === 'audio'
                            ? 'music'
                            : selectedClip.kind === 'title'
                              ? 'titles'
                              : 'video');
                        const meta = ROLE_META[role];
                        return (
                          <span
                            style={{
                              fontSize: 9.5,
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: `${meta.color}26`,
                              color: meta.color,
                              border: `1px solid ${meta.color}55`,
                            }}
                          >
                            {meta.label}
                          </span>
                        );
                      })()}
                    </div>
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
                      <span style={{ color: 'var(--fcp-text-secondary)' }}>Speed</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>
                        {Math.round(selectedClip.speed * 100)}%{selectedClip.reversed ? ' (Rev)' : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--fcp-text-secondary)' }}>Storyline Lane</span>
                      <span>{selectedClip.lane === 0 ? 'Primary Storyline' : `Connected (Lane ${selectedClip.lane})`}</span>
                    </div>
                    {selectedAsset && (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--fcp-text-secondary)' }}>Resolution</span>
                          <span style={{ fontFamily: 'var(--font-mono)' }}>
                            {selectedAsset.width > 0 ? `${selectedAsset.width} × ${selectedAsset.height}` : 'Audio Only'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--fcp-text-secondary)' }}>Frame Rate</span>
                          <span style={{ fontFamily: 'var(--font-mono)' }}>{selectedAsset.fps} fps</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--fcp-text-secondary)' }}>Audio Track</span>
                          <span>{selectedAsset.hasAudio ? '48 kHz Stereo' : 'None'}</span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Editable Asset Metadata & Keywords */}
                  {selectedAsset && (
                    <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                      <div className="fcp-insp-section-header">
                        <span>Asset Metadata</span>
                      </div>

                      {/* Rating */}
                      <div className="fcp-insp-row">
                        <span className="fcp-insp-label">Rating</span>
                        <div className="fcp-segmented" style={{ gridColumn: 'span 2', width: '100%' }}>
                          {(
                            [
                              ['none', 'Unrated'],
                              ['favorite', 'Favorite'],
                              ['rejected', 'Rejected'],
                            ] as [RatingState, string][]
                          ).map(([rVal, rLabel]) => (
                            <button
                              key={rVal}
                              style={{ flex: 1, justifyContent: 'center', padding: '0 4px' }}
                              className={selectedAsset.rating === rVal ? 'active' : ''}
                              onClick={() =>
                                dispatch({
                                  type: 'UPDATE_ASSET_META',
                                  assetId: selectedAsset.id,
                                  patch: { rating: rVal },
                                })
                              }
                            >
                              {rLabel}
                            </button>
                          ))}
                        </div>
                        <span />
                      </div>

                      {/* Reel / Scene / Take */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginBottom: 10 }}>
                        <div>
                          <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)', marginBottom: 3 }}>Reel</div>
                          <input
                            className="fcp-input"
                            style={{ width: '100%' }}
                            placeholder="A001"
                            value={selectedAsset.reel || ''}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_ASSET_META',
                                assetId: selectedAsset.id,
                                patch: { reel: e.target.value },
                              })
                            }
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)', marginBottom: 3 }}>Scene</div>
                          <input
                            className="fcp-input"
                            style={{ width: '100%' }}
                            placeholder="12B"
                            value={selectedAsset.scene || ''}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_ASSET_META',
                                assetId: selectedAsset.id,
                                patch: { scene: e.target.value },
                              })
                            }
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)', marginBottom: 3 }}>Take</div>
                          <input
                            className="fcp-input"
                            style={{ width: '100%' }}
                            placeholder="03"
                            value={selectedAsset.take || ''}
                            onChange={(e) =>
                              dispatch({
                                type: 'UPDATE_ASSET_META',
                                assetId: selectedAsset.id,
                                patch: { take: e.target.value },
                              })
                            }
                          />
                        </div>
                      </div>

                      {/* Keywords Tag Chips */}
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--fcp-text-secondary)', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
                          <Tag size={11} /> Keywords
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
                          {selectedAsset.keywords.length === 0 ? (
                            <span style={{ fontSize: 10, color: 'var(--fcp-text-muted)' }}>No keywords yet</span>
                          ) : (
                            selectedAsset.keywords.map((kw) => (
                              <span
                                key={kw}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '2px 7px',
                                  borderRadius: 8,
                                  fontSize: 10,
                                  fontWeight: 600,
                                  background: 'var(--md-sys-color-secondary-container)',
                                  color: 'var(--md-sys-color-on-secondary-container)',
                                }}
                              >
                                {kw}
                                <button
                                  type="button"
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'inherit',
                                    cursor: 'pointer',
                                    padding: 0,
                                    display: 'inline-flex',
                                  }}
                                  title={`Remove ${kw}`}
                                  onClick={() =>
                                    dispatch({
                                      type: 'UPDATE_ASSET_META',
                                      assetId: selectedAsset.id,
                                      patch: {
                                        keywords: selectedAsset.keywords.filter((k) => k !== kw),
                                      },
                                    })
                                  }
                                >
                                  <X size={10} />
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <input
                            className="fcp-input"
                            style={{ flex: 1 }}
                            placeholder="Add keyword..."
                            value={newKeyword}
                            onChange={(e) => setNewKeyword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const trimmed = newKeyword.trim();
                                if (trimmed && !selectedAsset.keywords.includes(trimmed)) {
                                  dispatch({
                                    type: 'UPDATE_ASSET_META',
                                    assetId: selectedAsset.id,
                                    patch: { keywords: [...selectedAsset.keywords, trimmed] },
                                  });
                                }
                                setNewKeyword('');
                              }
                            }}
                          />
                          <button
                            className="fcp-icon-btn"
                            style={{ height: 26, minWidth: 26, padding: '0 8px', background: 'var(--md-sys-color-surface-container-highest)' }}
                            title="Add Keyword"
                            onClick={() => {
                              const trimmed = newKeyword.trim();
                              if (trimmed && !selectedAsset.keywords.includes(trimmed)) {
                                dispatch({
                                  type: 'UPDATE_ASSET_META',
                                  assetId: selectedAsset.id,
                                  patch: { keywords: [...selectedAsset.keywords, trimmed] },
                                });
                              }
                              setNewKeyword('');
                            }}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--fcp-text-secondary)', marginBottom: 4 }}>
                          Notes
                        </div>
                        <textarea
                          className="fcp-input"
                          rows={3}
                          style={{ width: '100%', height: 'auto', padding: '6px 8px', resize: 'vertical' }}
                          placeholder="Director notes, camera lens, lighting setup..."
                          value={selectedAsset.notes || ''}
                          onChange={(e) =>
                            dispatch({
                              type: 'UPDATE_ASSET_META',
                              assetId: selectedAsset.id,
                              patch: { notes: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
