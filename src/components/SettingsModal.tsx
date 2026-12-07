import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Download,
  Film,
  HardDrive,
  Monitor,
  Palette,
  RotateCcw,
  Settings,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { NumericInput } from './NumericInput';
import { ProSlider } from './ProSlider';
import { clearAllMediaBlobs, getMediaStorageUsage } from '../engine/mediaStore';
import type {
  ColorWorkingSpace,
  EditorSettings,
  LoudnessTarget,
  PlaybackQuality,
  ThemeSeed,
  TimecodeDisplay,
  UiDensity,
  ViewerBackground,
  ViewerGridOverlay,
  WhisperModelTier,
} from '../types/editor';

type SettingsTab = 'project' | 'playback' | 'editing' | 'audio' | 'appearance' | 'export';

const THEME_OPTIONS: { id: ThemeSeed; name: string; color: string }[] = [
  { id: 'obsidian', name: 'OLED Black (Neutral)', color: '#141417' },
  { id: 'indigo', name: 'Pixel Indigo', color: '#8ab4f8' },
  { id: 'coral', name: 'Studio Coral', color: '#ffb2be' },
  { id: 'sage', name: 'Botanical Sage', color: '#82dbb0' },
  { id: 'amber', name: 'Golden Amber', color: '#f6c46c' },
];

const SEQUENCE_PRESETS: { label: string; width: number; height: number }[] = [
  { label: '3840 × 2160 (4K UHD 16:9)', width: 3840, height: 2160 },
  { label: '1920 × 1080 (Full HD 16:9)', width: 1920, height: 1080 },
  { label: '1280 × 720 (HD 16:9)', width: 1280, height: 720 },
  { label: '1080 × 1920 (Vertical 9:16)', width: 1080, height: 1920 },
  { label: '1080 × 1080 (Square 1:1)', width: 1080, height: 1080 },
  { label: '2560 × 1080 (Cinema 2.39:1)', width: 2560, height: 1080 },
];

export const SettingsModal: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const [tab, setTab] = useState<SettingsTab>('project');
  const [notice, setNotice] = useState<string | null>(null);
  const [mediaUsage, setMediaUsage] = useState<{ count: number; totalBytes: number }>({ count: 0, totalBytes: 0 });
  const importJsonRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (state.showSettingsModal) {
      getMediaStorageUsage().then(setMediaUsage).catch(() => {});
    }
    if (state.showSettingsModal && state.settingsModalTab) {
      const valid: SettingsTab[] = ['project', 'playback', 'editing', 'audio', 'appearance', 'export'];
      if (valid.includes(state.settingsModalTab as SettingsTab)) {
        setTab(state.settingsModalTab as SettingsTab);
      }
    }
  }, [state.showSettingsModal, state.settingsModalTab]);

  if (!state.showSettingsModal) return null;

  const { settings } = state;

  const update = (patch: Partial<EditorSettings>) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch });
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'project', label: 'Project & Sequence', icon: <Film size={14} /> },
    { id: 'playback', label: 'Playback & Viewer', icon: <Monitor size={14} /> },
    { id: 'editing', label: 'Editing & Timeline', icon: <Sliders size={14} /> },
    { id: 'audio', label: 'Audio & Mixing', icon: <AudioWaveform size={14} /> },
    { id: 'appearance', label: 'Appearance & UI', icon: <Palette size={14} /> },
    { id: 'export', label: 'Export & Storage', icon: <HardDrive size={14} /> },
  ];

  const handleExportPrefsJson = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'action-studio-preferences.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice('Exported preferences to action-studio-preferences.json');
  };

  const handleImportPrefsJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<EditorSettings>;
      if (parsed && typeof parsed === 'object') {
        update(parsed);
        setNotice(`Imported preferences from ${file.name}`);
      }
    } catch {
      setNotice('Invalid preferences JSON file.');
    }
  };

  return (
    <div
      className="fcp-modal-backdrop"
      onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: false })}
    >
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Preferences and Studio Settings"
        style={{ width: 760, height: 560, maxHeight: '88vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Settings size={17} color="var(--md-sys-color-primary)" />
            <span>Preferences & Studio Settings</span>
          </div>
          <button
            className="fcp-icon-btn"
            aria-label="Close Settings"
            onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: false })}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* Left Category Sidebar */}
          <nav
            style={{
              width: 196,
              minWidth: 180,
              background: 'var(--md-sys-color-surface-container-low)',
              borderRight: '1px solid var(--md-sys-color-outline-variant)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                id={`btn-settings-tab-${t.id}`}
                className={`fcp-tree-item ${tab === t.id ? 'active' : ''}`}
                style={{ padding: '8px 12px' }}
                onClick={() => {
                  setTab(t.id);
                  setNotice(null);
                }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          {/* Right Settings Form */}
          <div
            key={tab}
            className="m3-tab-animate"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '18px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* 1. PROJECT & SEQUENCE */}
            {tab === 'project' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Active Sequence Properties</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 10 }}>
                    <span className="fcp-insp-label">Sequence Name</span>
                    <input
                      className="fcp-input"
                      style={{ height: 30 }}
                      value={activeProject.name}
                      onChange={(e) =>
                        dispatch({ type: 'UPDATE_PROJECT_PROPERTIES', patch: { name: e.target.value } })
                      }
                    />

                    <span className="fcp-insp-label">Format & Aspect</span>
                    <select
                      className="fcp-select"
                      style={{ height: 30 }}
                      value={`${activeProject.width}x${activeProject.height}`}
                      onChange={(e) => {
                        const [width, height] = e.target.value.split('x').map(Number);
                        dispatch({ type: 'UPDATE_PROJECT_PROPERTIES', patch: { width, height } });
                      }}
                    >
                      {SEQUENCE_PRESETS.map((p) => (
                        <option key={p.label} value={`${p.width}x${p.height}`}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <span className="fcp-insp-label">Frame Rate</span>
                    <select
                      className="fcp-select"
                      style={{ height: 30 }}
                      value={activeProject.fps}
                      onChange={(e) =>
                        dispatch({ type: 'UPDATE_PROJECT_PROPERTIES', patch: { fps: Number(e.target.value) } })
                      }
                    >
                      <option value={23.976}>23.976 fps (Cinema NTSC)</option>
                      <option value={24}>24 fps (True Cinema)</option>
                      <option value={25}>25 fps (PAL Broadcast)</option>
                      <option value={29.97}>29.97 fps (NTSC Broadcast)</option>
                      <option value={30}>30 fps (Standard Web)</option>
                      <option value={50}>50 fps (PAL High Frame Rate)</option>
                      <option value={60}>60 fps (High Frame Rate)</option>
                    </select>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Color Management & Timecode</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Timecode Display Format</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Controls Viewer HUD readout format
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(
                          [
                            ['smpte', 'SMPTE'],
                            ['frames', 'Frames'],
                            ['seconds', 'Seconds'],
                          ] as [TimecodeDisplay, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={settings.timecodeDisplay === id ? 'active' : ''}
                            onClick={() => update({ timecodeDisplay: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Working Color Space</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Target color gamut for scopes & mastering
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(
                          [
                            ['rec709', 'Rec. 709'],
                            ['p3', 'Display P3'],
                            ['rec2020', 'Rec. 2020'],
                          ] as [ColorWorkingSpace, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={settings.colorSpace === id ? 'active' : ''}
                            onClick={() => update({ colorSpace: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 2. PLAYBACK & VIEWER */}
            {tab === 'playback' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Monitoring & Render Quality</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Playback Resolution</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Use Proxy 50% for smoother multi-layer playback
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(
                          [
                            ['quality', 'Full Quality'],
                            ['performance', 'Proxy 50%'],
                          ] as [PlaybackQuality, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={settings.playbackQuality === id ? 'active' : ''}
                            onClick={() => update({ playbackQuality: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Viewer Backdrop</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Background surface behind transparent layers
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(
                          [
                            ['black', 'Black'],
                            ['slate', 'Slate'],
                            ['checkerboard', 'Alpha Grid'],
                          ] as [ViewerBackground, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={settings.viewerBackground === id ? 'active' : ''}
                            onClick={() => update({ viewerBackground: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Composition Framing Guide</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Live overlay grid inside the Viewer canvas
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(
                          [
                            ['none', 'Off'],
                            ['thirds', 'Thirds'],
                            ['golden', 'Golden'],
                            ['crosshair', 'Center'],
                          ] as [ViewerGridOverlay, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={settings.viewerGridOverlay === id ? 'active' : ''}
                            onClick={() => update({ viewerGridOverlay: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Title & Action Safe Zones</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Show 90% action-safe and 80% title-safe broadcast guides
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.showSafeZones}
                        onChange={() => dispatch({ type: 'TOGGLE_SAFE_ZONES' })}
                      />
                    </label>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Transport & Pre-Roll</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Pre-Roll / Post-Roll Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Lead-in time when auditioning edit points
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={0.5}
                          max={5}
                          step={0.5}
                          defaultValue={2}
                          ariaLabel="Pre-Roll Duration"
                          value={settings.preRollSeconds}
                          onChange={(preRollSeconds) => update({ preRollSeconds })}
                        />
                        <NumericInput
                          value={settings.preRollSeconds}
                          min={0.5}
                          max={5}
                          step={0.5}
                          decimals={1}
                          suffix="s"
                          ariaLabel="Pre-Roll Duration"
                          onChange={(preRollSeconds) => update({ preRollSeconds })}
                        />
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Loop Playback (⌘L)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Automatically restart playback at the end of timeline
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.loopPlayback}
                        onChange={() => dispatch({ type: 'TOGGLE_LOOP' })}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* 3. EDITING & TIMELINE */}
            {tab === 'editing' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Precision Editing & Defaults</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Transition Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Applied when pressing ⌘T or dropping transitions
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={0.25}
                          max={2.0}
                          step={0.05}
                          defaultValue={0.75}
                          ariaLabel="Default Transition Duration"
                          value={settings.defaultTransitionDuration}
                          onChange={(defaultTransitionDuration) => update({ defaultTransitionDuration })}
                        />
                        <NumericInput
                          value={settings.defaultTransitionDuration}
                          min={0.25}
                          max={2.0}
                          step={0.05}
                          decimals={2}
                          suffix="s"
                          ariaLabel="Default Transition Duration"
                          onChange={(v) => update({ defaultTransitionDuration: v })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Still / Title Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Initial duration for imported images & titles
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={1}
                          max={15}
                          step={0.5}
                          defaultValue={5.0}
                          ariaLabel="Default Still Duration"
                          value={settings.defaultStillDuration}
                          onChange={(defaultStillDuration) => update({ defaultStillDuration })}
                        />
                        <NumericInput
                          value={settings.defaultStillDuration}
                          min={1}
                          max={15}
                          step={0.5}
                          decimals={1}
                          suffix="s"
                          ariaLabel="Default Still Duration"
                          onChange={(v) => update({ defaultStillDuration: v })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Magnetic Snap Sensitivity</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Pixel pull radius when snapping to cuts & markers
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={4}
                          max={24}
                          step={1}
                          defaultValue={10}
                          ariaLabel="Snap Sensitivity"
                          value={settings.snapThresholdPx}
                          onChange={(snapThresholdPx) => update({ snapThresholdPx })}
                        />
                        <NumericInput
                          value={settings.snapThresholdPx}
                          min={4}
                          max={24}
                          suffix="px"
                          ariaLabel="Snap Sensitivity"
                          onChange={(snapThresholdPx) => update({ snapThresholdPx })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Frame Nudge Step</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Step size for , and . clip nudge shortcuts
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {([1, 5, 10] as const).map((f) => (
                          <button
                            key={f}
                            className={settings.nudgeFrames === f ? 'active' : ''}
                            onClick={() => update({ nudgeFrames: f })}
                          >
                            {f}f
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Undo History Depth</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Maximum undoable timeline states kept in memory
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {([20, 50, 100] as const).map((depth) => (
                          <button
                            key={depth}
                            className={settings.undoDepth === depth ? 'active' : ''}
                            onClick={() => update({ undoDepth: depth })}
                          >
                            {depth}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Timeline Behavior</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Magnetic Snapping (N)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Snap clips and playhead to edit points & markers
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.snappingEnabled}
                        onChange={() => dispatch({ type: 'TOGGLE_SNAPPING' })}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Video Skimming (S)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Live frame preview when hovering Browser & Timeline
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.skimmingEnabled}
                        onChange={() => dispatch({ type: 'TOGGLE_SKIMMING' })}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Audio Skimming (⇧S)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Audition audio snippets while scrubbing across clips
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={state.audioSkimmingEnabled}
                        onChange={() => dispatch({ type: 'TOGGLE_AUDIO_SKIMMING' })}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* 4. AUDIO & MIXING */}
            {tab === 'audio' && (
              <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                <div className="fcp-insp-section-header">Broadcast Audio & Mastering</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Project Audio Sample Rate</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        48 kHz is the standard for video & broadcast delivery
                      </div>
                    </div>
                    <div className="fcp-segmented">
                      {([44100, 48000, 96000] as const).map((sr) => (
                        <button
                          key={sr}
                          className={settings.audioSampleRate === sr ? 'active' : ''}
                          onClick={() => update({ audioSampleRate: sr })}
                        >
                          {sr / 1000} kHz
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Loudness Normalization Target</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Integrated loudness reference for master output
                      </div>
                    </div>
                    <select
                      className="fcp-select"
                      style={{ width: 200 }}
                      value={settings.loudnessTarget}
                      onChange={(e) => update({ loudnessTarget: e.target.value as LoudnessTarget })}
                    >
                      <option value="none">Off (Unprocessed)</option>
                      <option value="web-14">-14 LUFS (YouTube / Web)</option>
                      <option value="ebu-23">-23 LUFS (EBU R128)</option>
                      <option value="atsc-24">-24 LUFS (ATSC A/85)</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Audio Reference Level</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Nominal mixing headroom level
                      </div>
                    </div>
                    <div className="fcp-segmented">
                      {([0, -6, -12] as const).map((db) => (
                        <button
                          key={db}
                          className={settings.audioReferenceDb === db ? 'active' : ''}
                          onClick={() => update({ audioReferenceDb: db })}
                        >
                          {db} dB
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Audio Crossfade</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Anti-click micro-fade applied on split audio edits
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ProSlider
                        style={{ width: 120 }}
                        min={0}
                        max={1}
                        step={0.01}
                        defaultValue={0.05}
                        ariaLabel="Default Audio Crossfade"
                        value={settings.defaultAudioFade}
                        onChange={(defaultAudioFade) => update({ defaultAudioFade })}
                      />
                      <NumericInput
                        value={settings.defaultAudioFade}
                        min={0}
                        max={1}
                        step={0.01}
                        decimals={2}
                        suffix="s"
                        ariaLabel="Default Audio Crossfade"
                        onChange={(defaultAudioFade) => update({ defaultAudioFade })}
                      />
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Master Output Limiter (-1 dBTP)</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Prevent digital clipping on hot multi-track mixes
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.masterLimiter}
                      onChange={(e) => update({ masterLimiter: e.target.checked })}
                    />
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Waveform Clipping Highlights</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Highlight peaks above -6 dB in yellow and 0 dB in red
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.showWaveformClipping}
                      onChange={(e) => update({ showWaveformClipping: e.target.checked })}
                    />
                  </label>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>On-Device Whisper AI Model</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Local speech-to-captions accuracy vs. speed (zero API keys)
                      </div>
                    </div>
                    <div className="fcp-segmented">
                      {(
                        [
                          ['tiny', 'Tiny'],
                          ['base', 'Base (Rec)'],
                          ['small', 'Small'],
                        ] as [WhisperModelTier, string][]
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          className={settings.whisperModel === id ? 'active' : ''}
                          onClick={() => update({ whisperModel: id })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 5. APPEARANCE & UI */}
            {tab === 'appearance' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Studio Theme</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {THEME_OPTIONS.map((t) => (
                      <button
                        key={t.id}
                        className={`fcp-tree-item ${settings.theme === t.id ? 'active' : ''}`}
                        style={{
                          padding: '8px 12px',
                          border:
                            settings.theme === t.id
                              ? '1.5px solid var(--md-sys-color-primary)'
                              : '1px solid var(--md-sys-color-outline-variant)',
                          borderRadius: 12,
                        }}
                        onClick={() => update({ theme: t.id })}
                      >
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 5,
                            background: t.color,
                            border:
                              t.id === 'obsidian'
                                ? '1.5px solid rgba(255,255,255,0.48)'
                                : '1px solid rgba(255,255,255,0.16)',
                            flexShrink: 0,
                          }}
                        />
                        <span>{t.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Workspace Spacing & Labels</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>UI Density</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Adjust padding and panel breathing room
                        </div>
                      </div>
                      <div className="fcp-segmented">
                        {(['compact', 'comfortable', 'spacious'] as UiDensity[]).map((d) => (
                          <button
                            key={d}
                            className={settings.uiDensity === d ? 'active' : ''}
                            style={{ textTransform: 'capitalize' }}
                            onClick={() => update({ uiDensity: d })}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Show Toolbar Text Labels</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Display text labels alongside top toolbar icons
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.showToolbarLabels}
                        onChange={(e) => update({ showToolbarLabels: e.target.checked })}
                      />
                    </label>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Timeline Clip Height</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Vertical height of Primary Storyline clips
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={48}
                          max={92}
                          defaultValue={62}
                          ariaLabel="Timeline Clip Height"
                          value={state.clipHeight}
                          onChange={(height) => dispatch({ type: 'SET_CLIP_HEIGHT', height })}
                        />
                        <NumericInput
                          value={state.clipHeight}
                          min={48}
                          max={92}
                          suffix="px"
                          ariaLabel="Timeline Clip Height"
                          onChange={(v) => dispatch({ type: 'SET_CLIP_HEIGHT', height: v })}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 6. EXPORT & STORAGE */}
            {tab === 'export' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Default Delivery Preset</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'center', gap: 10 }}>
                    <span className="fcp-insp-label">Resolution</span>
                    <select
                      className="fcp-select"
                      value={`${settings.defaultExportWidth}x${settings.defaultExportHeight}`}
                      onChange={(e) => {
                        const [w, h] = e.target.value.split('x').map(Number);
                        update({ defaultExportWidth: w, defaultExportHeight: h });
                      }}
                    >
                      <option value="3840x2160">3840 × 2160 (4K UHD)</option>
                      <option value="1920x1080">1920 × 1080 (Full HD 1080p)</option>
                      <option value="1280x720">1280 × 720 (HD 720p)</option>
                      <option value="854x480">854 × 480 (Proxy 480p)</option>
                    </select>

                    <span className="fcp-insp-label">Container / Codec</span>
                    <select
                      className="fcp-select"
                      value={settings.defaultExportFormat}
                      onChange={(e) => update({ defaultExportFormat: e.target.value as 'mp4' | 'webm' })}
                    >
                      <option value="mp4">H.264 + AAC (.mp4)</option>
                      <option value="webm">VP9 / WebM (.webm)</option>
                    </select>

                    <span className="fcp-insp-label">Bitrate Profile</span>
                    <select
                      className="fcp-select"
                      value={settings.defaultExportBitrate}
                      onChange={(e) =>
                        update({
                          defaultExportBitrate: e.target.value as 'broadcast' | 'master' | 'web',
                          defaultExportQuality: e.target.value === 'web' ? 'medium' : 'high',
                        })
                      }
                    >
                      <option value="broadcast">Broadcast Master (16 Mbps)</option>
                      <option value="master">High Quality Master (8 Mbps)</option>
                      <option value="web">Web Optimized (3.5 Mbps)</option>
                    </select>

                    <span className="fcp-insp-label">Default New FPS</span>
                    <div className="fcp-segmented" style={{ justifySelf: 'start' }}>
                      {([24, 30, 60] as const).map((fps) => (
                        <button
                          key={fps}
                          className={settings.defaultFps === fps ? 'active' : ''}
                          onClick={() => update({ defaultFps: fps })}
                        >
                          {fps}p
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Auto-Save, Backup & Storage</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Automatic Local Save</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Persist timeline edits automatically in browser storage
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.autoSaveEnabled}
                        onChange={(e) => update({ autoSaveEnabled: e.target.checked })}
                      />
                    </label>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <button className="fcp-icon-btn" onClick={handleExportPrefsJson}>
                        <Download size={13} /> Export Settings JSON
                      </button>
                      <button className="fcp-icon-btn" onClick={() => importJsonRef.current?.click()}>
                        <Upload size={13} /> Import Settings JSON
                      </button>
                      <input
                        ref={importJsonRef}
                        type="file"
                        accept=".json,application/json"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleImportPrefsJson(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      <button
                        className="fcp-icon-btn"
                        onClick={async () => {
                          await clearAllMediaBlobs();
                          localStorage.removeItem('action_autosave_assets_v1');
                          setMediaUsage({ count: 0, totalBytes: 0 });
                          setNotice('Cleared IndexedDB cached local media.');
                        }}
                      >
                        <Trash2 size={13} /> Clear Media Cache ({mediaUsage.count} •{' '}
                        {(mediaUsage.totalBytes / (1024 * 1024)).toFixed(1)} MB)
                      </button>
                      <button
                        className="fcp-icon-btn"
                        onClick={() => {
                          localStorage.removeItem('action_cloud_project_snapshots_v1');
                          setNotice('Cleared saved local project snapshots.');
                        }}
                      >
                        <Trash2 size={13} /> Clear Local Snapshots
                      </button>
                      <button
                        className="fcp-icon-btn"
                        style={{ color: '#ff6b6b' }}
                        onClick={() => {
                          dispatch({ type: 'RESET_DEMO_PROJECT' });
                          setNotice('Restored fresh Pacific Coast demo project.');
                        }}
                      >
                        <RotateCcw size={13} /> Reset Demo Project
                      </button>
                    </div>
                    {notice && <div style={{ fontSize: 11, color: '#6dd58c' }}>{notice}</div>}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="fcp-modal-footer">
          <button
            className="fcp-icon-btn primary"
            onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: false })}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
