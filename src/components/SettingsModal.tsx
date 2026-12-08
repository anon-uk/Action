import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Aperture,
  AudioWaveform,
  Cpu,
  Download,
  Film,
  HardDrive,
  History,
  Keyboard,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { NumericInput } from './NumericInput';
import { ProSlider } from './ProSlider';
import {
  clearAllMediaBlobs,
  deleteVersionedSnapshot,
  getStorageQuotaInfo,
  listVersionedSnapshots,
  saveVersionedSnapshot,
  type StorageQuotaInfo,
  type VersionedSnapshot,
} from '../engine/mediaStore';
import { probeWebCodecsSupport, type WebCodecsSupport } from '../engine/exportPresets';
import { WHISPER_LANGUAGES } from '../engine/transcriber';
import {
  COMMAND_META,
  eventToCombo,
  formatCombo,
  getEffectiveKeymap,
  type CommandCategory,
} from '../utils/keymaps';
import type {
  ColorWorkingSpace,
  CommandId,
  EditInsertMode,
  EditorSettings,
  FcpProject,
  KeymapPreset,
  LoudnessTarget,
  ThemeSeed,
  TimecodeDisplay,
  UiDensity,
  ViewerBackground,
  ViewerGridOverlay,
  WhisperModelTier,
} from '../types/editor';

type SettingsTab =
  | 'project'
  | 'playback'
  | 'editing'
  | 'color'
  | 'audio'
  | 'shortcuts'
  | 'appearance'
  | 'storage';

const THEME_OPTIONS: { id: ThemeSeed; name: string; color: string }[] = [
  { id: 'fcp', name: 'Final Cut Pro Graphite', color: '#2c2c2e' },
  { id: 'obsidian', name: 'OLED Black (Neutral)', color: '#141417' },
  { id: 'indigo', name: 'Pixel Indigo', color: '#8ab4f8' },
  { id: 'coral', name: 'Studio Coral', color: '#ffb2be' },
  { id: 'sage', name: 'Botanical Sage', color: '#82dbb0' },
  { id: 'amber', name: 'Golden Amber', color: '#f6c46c' },
];

const SEQUENCE_PRESETS: { label: string; width: number; height: number }[] = [
  { label: '1280 × 720 (HD 720p 16:9)', width: 1280, height: 720 },
  { label: '1920 × 1080 (Full HD 1080p 16:9)', width: 1920, height: 1080 },
  { label: '2560 × 1440 (QHD 1440p 16:9)', width: 2560, height: 1440 },
  { label: '3840 × 2160 (4K UHD 16:9)', width: 3840, height: 2160 },
  { label: '1080 × 1920 (9:16 Vertical)', width: 1080, height: 1920 },
  { label: '1080 × 1080 (1:1 Square)', width: 1080, height: 1080 },
  { label: '2560 × 1080 (2.39:1 Anamorphic)', width: 2560, height: 1080 },
];

const CATEGORY_LABELS: Record<CommandCategory, string> = {
  transport: 'Transport',
  tools: 'Tools',
  editing: 'Editing',
  navigation: 'Navigation',
  panels: 'Panels',
  audition: 'Audition',
};

const DEFAULT_LUT_INTENSITY_KEY = 'action_default_lut_intensity_v1';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function detectWebGlRenderer(): string {
  if (typeof document === 'undefined') return 'Unavailable';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'WebGL2 Unavailable';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const unmasked = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim()) return unmasked.trim();
    }
    const renderer = gl.getParameter(gl.RENDERER);
    return typeof renderer === 'string' && renderer.trim() ? renderer.trim() : 'WebGL2 Active';
  } catch {
    return 'WebGL2 Probe Error';
  }
}

export const SettingsModal: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const [tab, setTab] = useState<SettingsTab>('project');
  const [notice, setNotice] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageQuotaInfo | null>(null);
  const [snapshots, setSnapshots] = useState<VersionedSnapshot<FcpProject>[]>([]);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [webCodecs, setWebCodecs] = useState<WebCodecsSupport | null>(null);
  const [webglRenderer, setWebglRenderer] = useState<string>('Detecting…');
  const [shortcutQuery, setShortcutQuery] = useState('');
  const [shortcutCategory, setShortcutCategory] = useState<CommandCategory | 'all'>('all');
  const [recordingCmd, setRecordingCmd] = useState<CommandId | null>(null);
  const [defaultLutIntensity, setDefaultLutIntensity] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(DEFAULT_LUT_INTENSITY_KEY));
      return Number.isFinite(saved) && saved >= 0 && saved <= 100 ? saved : 100;
    } catch {
      return 100;
    }
  });

  const importJsonRef = useRef<HTMLInputElement | null>(null);
  const importBundleRef = useRef<HTMLInputElement | null>(null);

  const refreshStorageAndSnapshots = useCallback(async () => {
    try {
      const [quota, snaps] = await Promise.all([
        getStorageQuotaInfo(),
        listVersionedSnapshots<FcpProject>(),
      ]);
      setStorageInfo(quota);
      setSnapshots(snaps);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!state.showSettingsModal) {
      setRecordingCmd(null);
      return;
    }
    refreshStorageAndSnapshots();
    setWebglRenderer(detectWebGlRenderer());
    probeWebCodecsSupport(1920, 1080, 30)
      .then(setWebCodecs)
      .catch(() => setWebCodecs(null));

    if (state.settingsModalTab) {
      const mapped = state.settingsModalTab === 'export' ? 'storage' : state.settingsModalTab;
      const valid: SettingsTab[] = [
        'project',
        'playback',
        'editing',
        'color',
        'audio',
        'shortcuts',
        'appearance',
        'storage',
      ];
      if (valid.includes(mapped as SettingsTab)) {
        setTab(mapped as SettingsTab);
      }
    }
  }, [state.showSettingsModal, state.settingsModalTab, refreshStorageAndSnapshots]);

  // Signal global shortcut handler in App.tsx while recording a shortcut
  useEffect(() => {
    if (recordingCmd) {
      document.body.setAttribute('data-recording-shortcut', 'true');
    } else {
      document.body.removeAttribute('data-recording-shortcut');
    }
    return () => {
      document.body.removeAttribute('data-recording-shortcut');
    };
  }, [recordingCmd]);

  // Capture key combo while recording a shortcut
  useEffect(() => {
    if (!recordingCmd) return;
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingCmd(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;
      dispatch({
        type: 'UPDATE_SETTINGS',
        patch: {
          customKeybindings: {
            ...state.settings.customKeybindings,
            [recordingCmd]: combo,
          },
        },
      });
      setRecordingCmd(null);
    };
    window.addEventListener('keydown', onCaptureKey, true);
    return () => window.removeEventListener('keydown', onCaptureKey, true);
  }, [recordingCmd, state.settings.customKeybindings, dispatch]);

  const effectiveKeymap = useMemo(
    () => getEffectiveKeymap(state.settings.keymapPreset, state.settings.customKeybindings),
    [state.settings.keymapPreset, state.settings.customKeybindings]
  );

  // Detect duplicate combo conflicts across commands
  const conflictsByCmd = useMemo(() => {
    const comboToCmds = new Map<string, CommandId[]>();
    for (const [cmd, combo] of Object.entries(effectiveKeymap) as [CommandId, string][]) {
      if (!combo) continue;
      const key = combo.toLowerCase();
      const arr = comboToCmds.get(key) ?? [];
      arr.push(cmd);
      comboToCmds.set(key, arr);
    }
    const conflicts = new Map<CommandId, CommandId[]>();
    for (const cmds of comboToCmds.values()) {
      if (cmds.length > 1) {
        for (const cmd of cmds) {
          conflicts.set(
            cmd,
            cmds.filter((other) => other !== cmd)
          );
        }
      }
    }
    return conflicts;
  }, [effectiveKeymap]);

  const filteredCommands = useMemo(() => {
    const q = shortcutQuery.trim().toLowerCase();
    return (Object.keys(COMMAND_META) as CommandId[]).filter((id) => {
      const meta = COMMAND_META[id];
      if (shortcutCategory !== 'all' && meta.category !== shortcutCategory) return false;
      if (!q) return true;
      const combo = effectiveKeymap[id] ?? '';
      return (
        meta.label.toLowerCase().includes(q) ||
        meta.category.toLowerCase().includes(q) ||
        combo.toLowerCase().includes(q) ||
        formatCombo(combo).toLowerCase().includes(q)
      );
    });
  }, [shortcutQuery, shortcutCategory, effectiveKeymap]);

  if (!state.showSettingsModal) return null;

  const { settings } = state;

  const update = (patch: Partial<EditorSettings>) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch });
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'project', label: 'Project', icon: <Film size={14} /> },
    { id: 'playback', label: 'Playback', icon: <Monitor size={14} /> },
    { id: 'editing', label: 'Editing & Timeline', icon: <Sliders size={14} /> },
    { id: 'color', label: 'Color & Scopes', icon: <Aperture size={14} /> },
    { id: 'audio', label: 'Audio & Monitoring', icon: <AudioWaveform size={14} /> },
    { id: 'shortcuts', label: 'Shortcuts', icon: <Keyboard size={14} /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette size={14} /> },
    { id: 'storage', label: 'Storage & Backup', icon: <HardDrive size={14} /> },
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

  const handleExportBundle = () => {
    const bundle = {
      format: 'action-project-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      project: activeProject,
      settings,
    };
    const safeName =
      activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '_') || 'Action_Project';
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.actionbundle.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(`Exported project bundle: ${safeName}.actionbundle.json`);
  };

  const handleImportBundle = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        project?: FcpProject;
        settings?: Partial<EditorSettings>;
      };
      if (parsed?.project && Array.isArray(parsed.project.clips)) {
        dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: parsed.project });
        if (parsed.settings && typeof parsed.settings === 'object') {
          update(parsed.settings);
        }
        setNotice(`Loaded project bundle "${parsed.project.name}" from ${file.name}`);
      } else {
        setNotice('Invalid .actionbundle.json file (missing project data).');
      }
    } catch {
      setNotice('Failed to parse .actionbundle.json file.');
    }
  };

  const handleSaveSnapshot = async () => {
    const label = snapshotLabel.trim() || `Snapshot ${new Date().toLocaleTimeString()}`;
    const saved = await saveVersionedSnapshot(activeProject, label);
    if (saved) {
      setSnapshotLabel('');
      await refreshStorageAndSnapshots();
      setNotice(`Saved snapshot "${saved.label}"`);
    } else {
      setNotice('Could not save snapshot (storage headroom limit reached).');
    }
  };

  const currentResKey = `${activeProject.width}x${activeProject.height}`;
  const hasMatchingPreset = SEQUENCE_PRESETS.some((p) => `${p.width}x${p.height}` === currentResKey);
  const hasVideoEncoder = typeof window !== 'undefined' && 'VideoEncoder' in window;
  const hasAudioEncoder = typeof window !== 'undefined' && 'AudioEncoder' in window;
  const quotaPct =
    storageInfo && storageInfo.quotaBytes > 0
      ? Math.min(100, (storageInfo.usedBytes / storageInfo.quotaBytes) * 100)
      : 0;
  const customBindingCount = Object.keys(settings.customKeybindings || {}).length;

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
        style={{
          width: 820,
          height: 600,
          maxHeight: '90vh',
          borderRadius: 8,
          colorScheme: 'dark',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Settings size={16} color="var(--md-sys-color-primary)" />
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
              minWidth: 184,
              background: 'var(--md-sys-color-surface-container-low)',
              borderRight: '1px solid var(--md-sys-color-outline-variant)',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              overflowY: 'auto',
            }}
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                id={`btn-settings-tab-${t.id}`}
                className={`fcp-tree-item ${tab === t.id ? 'active' : ''}`}
                style={{ padding: '7px 10px', borderRadius: 8 }}
                onClick={() => {
                  setTab(t.id);
                  setNotice(null);
                  setRecordingCmd(null);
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
              padding: '16px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {/* 1. PROJECT */}
            {tab === 'project' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Active Sequence Properties</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 10 }}>
                    <span className="fcp-insp-label">Sequence Name</span>
                    <input
                      className="fcp-input"
                      style={{ height: 30, borderRadius: 8 }}
                      value={activeProject.name}
                      onChange={(e) =>
                        dispatch({ type: 'UPDATE_PROJECT_PROPERTIES', patch: { name: e.target.value } })
                      }
                    />

                    <span className="fcp-insp-label">Resolution Preset</span>
                    <select
                      className="fcp-select"
                      style={{ height: 30, borderRadius: 8 }}
                      value={currentResKey}
                      onChange={(e) => {
                        const [width, height] = e.target.value.split('x').map(Number);
                        dispatch({ type: 'UPDATE_PROJECT_PROPERTIES', patch: { width, height } });
                      }}
                    >
                      {!hasMatchingPreset && (
                        <option value={currentResKey}>
                          {activeProject.width} × {activeProject.height} (Custom)
                        </option>
                      )}
                      {SEQUENCE_PRESETS.map((p) => (
                        <option key={p.label} value={`${p.width}x${p.height}`}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <span className="fcp-insp-label">Frame Rate</span>
                    <select
                      className="fcp-select"
                      style={{ height: 30, borderRadius: 8 }}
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

                    <span className="fcp-insp-label">Audio Sample Rate</span>
                    <div className="fcp-segmented" style={{ justifySelf: 'start', borderRadius: 8 }}>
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
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Color Space & New Project Defaults</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Working Color Space</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Target color gamut for viewer, scopes & mastering
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default New Project FPS</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Frame rate used when creating new sequences
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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
                </div>
              </>
            )}

            {/* 2. PLAYBACK */}
            {tab === 'playback' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Playback Resolution & Viewer</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Proxy Resolution</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Lower viewer render scale for smooth multi-track playback
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {(
                          [
                            ['full', 'Full (1×)'],
                            ['half', 'Half (0.5×)'],
                            ['quarter', 'Quarter (0.25×)'],
                          ] as const
                        ).map(([scale, label]) => (
                          <button
                            key={scale}
                            className={settings.proxyScale === scale ? 'active' : ''}
                            onClick={() =>
                              update({
                                proxyScale: scale,
                                playbackQuality: scale === 'full' ? 'quality' : 'performance',
                              })
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Playhead Auto-Scroll</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Timeline scrolling behavior during playback
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {(
                          [
                            ['page', 'Page'],
                            ['smooth', 'Smooth'],
                            ['off', 'Off'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            className={settings.timelineAutoScroll === mode ? 'active' : ''}
                            onClick={() => update({ timelineAutoScroll: mode })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Dropped-Frame Telemetry HUD</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Show live FPS and dropped frame indicator in the Viewer
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.showDroppedFrames}
                        onChange={(e) => update({ showDroppedFrames: e.target.checked })}
                      />
                    </label>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Viewer Backdrop</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Surface rendered behind transparent layers
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Transport, Pre-Roll & Post-Roll</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Pre-Roll Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Lead-in seconds before edit point on Play Around (/)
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

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Post-Roll Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Tail seconds played past edit point during audition
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={0.5}
                          max={5}
                          step={0.5}
                          defaultValue={2}
                          ariaLabel="Post-Roll Duration"
                          value={settings.postRollSeconds}
                          onChange={(postRollSeconds) => update({ postRollSeconds })}
                        />
                        <NumericInput
                          value={settings.postRollSeconds}
                          min={0.5}
                          max={5}
                          step={0.5}
                          decimals={1}
                          suffix="s"
                          ariaLabel="Post-Roll Duration"
                          onChange={(postRollSeconds) => update({ postRollSeconds })}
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
                        style={{ colorScheme: 'dark' }}
                        checked={state.loopPlayback}
                        onChange={() => dispatch({ type: 'TOGGLE_LOOP' })}
                      />
                    </label>
                  </div>
                </div>

                {/* Live Hardware Diagnostics Card */}
                <div
                  className="fcp-insp-section"
                  style={{
                    marginBottom: 0,
                    borderRadius: 8,
                    background: 'var(--md-sys-color-surface-container-lowest)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  <div className="fcp-insp-section-header" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Cpu size={12} color="var(--md-sys-color-primary)" />
                    <span>Hardware Diagnostics</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '6px 12px', fontSize: 11 }}>
                    <span style={{ color: 'var(--fcp-text-muted)' }}>WebGL2 Renderer</span>
                    <span style={{ fontFamily: 'var(--font-mono)', wordBreak: 'break-word' }}>{webglRenderer}</span>

                    <span style={{ color: 'var(--fcp-text-muted)' }}>WebCodecs VideoEncoder</span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: hasVideoEncoder ? '#6dd58c' : '#ff8a80' }}>
                      {hasVideoEncoder
                        ? webCodecs
                          ? `Available (${webCodecs.hardwareAccel ? 'HW Accelerated' : 'Software'} · ${
                              [webCodecs.h264 && 'H.264', webCodecs.vp9 && 'VP9', webCodecs.av1 && 'AV1']
                                .filter(Boolean)
                                .join(', ') || 'Fallback'
                            })`
                          : 'Available (Probing…)'
                        : 'Unavailable (MediaRecorder fallback)'}
                    </span>

                    <span style={{ color: 'var(--fcp-text-muted)' }}>WebCodecs AudioEncoder</span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: hasAudioEncoder ? '#6dd58c' : '#ff8a80' }}>
                      {hasAudioEncoder
                        ? webCodecs
                          ? `Available (${[webCodecs.aac && 'AAC', webCodecs.opus && 'Opus'].filter(Boolean).join(', ') || 'PCM'})`
                          : 'Available'
                        : 'Unavailable (WAV fallback)'}
                    </span>

                    <span style={{ color: 'var(--fcp-text-muted)' }}>OPFS Storage Engine</span>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        color: storageInfo?.backend === 'opfs' ? '#6dd58c' : '#f6c46c',
                      }}
                    >
                      {storageInfo
                        ? storageInfo.backend === 'opfs'
                          ? 'Supported (Origin Private File System)'
                          : 'IndexedDB Fallback'
                        : 'Checking…'}
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* 3. EDITING & TIMELINE */}
            {tab === 'editing' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Default Durations & Edit Mode</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Still Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Initial duration for imported still images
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
                          onChange={(defaultStillDuration) => update({ defaultStillDuration })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Title Duration</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Initial duration for inserted titles & lower thirds
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <ProSlider
                          style={{ width: 120 }}
                          min={1}
                          max={15}
                          step={0.5}
                          defaultValue={4.0}
                          ariaLabel="Default Title Duration"
                          value={settings.defaultTitleDuration}
                          onChange={(defaultTitleDuration) => update({ defaultTitleDuration })}
                        />
                        <NumericInput
                          value={settings.defaultTitleDuration}
                          min={1}
                          max={15}
                          step={0.5}
                          decimals={1}
                          suffix="s"
                          ariaLabel="Default Title Duration"
                          onChange={(defaultTitleDuration) => update({ defaultTitleDuration })}
                        />
                      </div>
                    </div>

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
                          onChange={(defaultTransitionDuration) => update({ defaultTransitionDuration })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Audio Fade</div>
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
                          ariaLabel="Default Audio Fade"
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
                          ariaLabel="Default Audio Fade"
                          onChange={(defaultAudioFade) => update({ defaultAudioFade })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Edit Insert Mode</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Quick-switch anytime with ⇧1 / ⇧2 / ⇧3
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {(
                          [
                            ['all', 'All'],
                            ['video-only', 'Video Only'],
                            ['audio-only', 'Audio Only'],
                          ] as [EditInsertMode, string][]
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            className={settings.defaultEditMode === mode ? 'active' : ''}
                            onClick={() => dispatch({ type: 'SET_EDIT_INSERT_MODE', mode })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Snapping, Timeline Display & History</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Snap Threshold</div>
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
                          ariaLabel="Snap Threshold"
                          value={settings.snapThresholdPx}
                          onChange={(snapThresholdPx) => update({ snapThresholdPx })}
                        />
                        <NumericInput
                          value={settings.snapThresholdPx}
                          min={4}
                          max={24}
                          suffix="px"
                          ariaLabel="Snap Threshold"
                          onChange={(snapThresholdPx) => update({ snapThresholdPx })}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Nudge Frames</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Step size for , and . shortcuts (⇧ for 10×)
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Show Clip Filmstrips</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Display video thumbnail strips across timeline clips
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.showClipFilmstrips}
                        onChange={(e) => update({ showClipFilmstrips: e.target.checked })}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Show Clip Role Badges</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Color-coded role indicators (Dialogue, Music, SFX, Titles)
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.showClipRoleBadges}
                        onChange={(e) => update({ showClipRoleBadges: e.target.checked })}
                      />
                    </label>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Waveform Scale</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Linear amplitude or logarithmic dB display
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {(
                          [
                            ['linear', 'Linear'],
                            ['logarithmic', 'Log (dB)'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            className={settings.waveformScale === mode ? 'active' : ''}
                            onClick={() => update({ waveformScale: mode })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Undo Depth</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Maximum undoable history states kept in memory
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Auto-Save Interval</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Debounce interval for local project persistence
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {([2, 30, 60] as const).map((sec) => (
                          <button
                            key={sec}
                            className={settings.autoSaveIntervalSec === sec ? 'active' : ''}
                            onClick={() => update({ autoSaveIntervalSec: sec })}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 4. COLOR & SCOPES */}
            {tab === 'color' && (
              <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                <div className="fcp-insp-section-header">Scopes & Color Grading Monitoring</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Scope Trace Brightness</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Adjust waveform, parade & vectorscope trace intensity
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ProSlider
                        style={{ width: 120 }}
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        defaultValue={1.0}
                        ariaLabel="Scope Brightness"
                        value={settings.scopeBrightness}
                        onChange={(scopeBrightness) => update({ scopeBrightness })}
                      />
                      <NumericInput
                        value={Math.round(settings.scopeBrightness * 100)}
                        min={50}
                        max={200}
                        step={5}
                        suffix="%"
                        ariaLabel="Scope Brightness Percent"
                        onChange={(pct) => update({ scopeBrightness: Number((pct / 100).toFixed(2)) })}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Scope Graticule Units</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Scale labels shown on Waveform and RGB Parade
                      </div>
                    </div>
                    <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                      {(
                        [
                          ['ire', 'IRE (0–100)'],
                          ['mv', 'mV (0–700)'],
                          ['rgb', 'RGB (0–255)'],
                        ] as const
                      ).map(([unit, label]) => (
                        <button
                          key={unit}
                          className={settings.scopeUnits === unit ? 'active' : ''}
                          onClick={() => update({ scopeUnits: unit })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Vectorscope Skin-Tone I-Line</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Display reference skin-tone indicator line on the Vectorscope
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      style={{ colorScheme: 'dark' }}
                      checked={settings.showSkinToneLine}
                      onChange={(e) => update({ showSkinToneLine: e.target.checked })}
                    />
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Gamut / Broadcast Safe Zebra Warning</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Highlight luma clipping (&gt;100 IRE) and illegal chroma in the Viewer
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      style={{ colorScheme: 'dark' }}
                      checked={settings.gamutWarning}
                      onChange={(e) => update({ gamutWarning: e.target.checked })}
                    />
                  </label>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default LUT Intensity</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Initial blend strength when applying new .cube 3D LUTs
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ProSlider
                        style={{ width: 120 }}
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={100}
                        ariaLabel="Default LUT Intensity"
                        value={defaultLutIntensity}
                        onChange={(v) => {
                          setDefaultLutIntensity(v);
                          try {
                            localStorage.setItem(DEFAULT_LUT_INTENSITY_KEY, String(v));
                          } catch {
                            // ignore
                          }
                        }}
                      />
                      <NumericInput
                        value={defaultLutIntensity}
                        min={0}
                        max={100}
                        suffix="%"
                        ariaLabel="Default LUT Intensity"
                        onChange={(v) => {
                          setDefaultLutIntensity(v);
                          try {
                            localStorage.setItem(DEFAULT_LUT_INTENSITY_KEY, String(v));
                          } catch {
                            // ignore
                          }
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 5. AUDIO & MONITORING */}
            {tab === 'audio' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Broadcast Audio & Live Monitoring Bus</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Audio Sample Rate</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          48 kHz is standard for video & broadcast delivery
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Loudness Target</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          ITU-R BS.1770-4 integrated loudness target for mastering
                        </div>
                      </div>
                      <select
                        className="fcp-select"
                        style={{ width: 220, borderRadius: 8 }}
                        value={settings.loudnessTarget}
                        onChange={(e) => update({ loudnessTarget: e.target.value as LoudnessTarget })}
                      >
                        <option value="none">Off (Unprocessed)</option>
                        <option value="web-14">-14 LUFS (YouTube / Streaming)</option>
                        <option value="ebu-23">-23 LUFS (EBU R128)</option>
                        <option value="atsc-24">-24 LUFS (ATSC Broadcast)</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Reference Level</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Nominal mixing headroom calibration
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {([0, -6, -12] as const).map((db) => (
                          <button
                            key={db}
                            className={settings.audioReferenceDb === db ? 'active' : ''}
                            onClick={() => update({ audioReferenceDb: db })}
                          >
                            {db} dBFS
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Monitoring Mode</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Check phase compatibility with non-destructive Mono sum
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                        {(
                          [
                            ['stereo', 'Stereo'],
                            ['mono', 'Mono Sum'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            className={settings.monitoringMode === mode ? 'active' : ''}
                            onClick={() => update({ monitoringMode: mode })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Monitor Dim (-20 dB)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Attenuate studio monitor output without affecting export levels (⌃M)
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.monitorDimEnabled}
                        onChange={(e) => update({ monitorDimEnabled: e.target.checked })}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Master Output Limiter (-1 dBTP)</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Prevent true-peak digital clipping on hot mixes
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.masterLimiter}
                        onChange={(e) => update({ masterLimiter: e.target.checked })}
                      />
                    </label>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">On-Device Whisper AI Transcription</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Whisper AI Language</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Auto-selects multilingual model for non-English speech
                        </div>
                      </div>
                      <select
                        className="fcp-select"
                        style={{ width: 220, borderRadius: 8 }}
                        value={settings.whisperLanguage}
                        onChange={(e) => update({ whisperLanguage: e.target.value })}
                      >
                        {WHISPER_LANGUAGES.map((lang) => (
                          <option key={lang.code} value={lang.code}>
                            {lang.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Whisper AI Model</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          100% local on-device WebGPU / WASM inference
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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
              </>
            )}

            {/* 6. SHORTCUTS */}
            {tab === 'shortcuts' && (
              <div
                className="fcp-insp-section"
                style={{
                  marginBottom: 0,
                  borderRadius: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  flex: 1,
                  minHeight: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div className="fcp-segmented" style={{ borderRadius: 8 }}>
                    {(
                      [
                        ['fcp', 'Final Cut Pro'],
                        ['premiere', 'Premiere Pro'],
                        ['resolve', 'DaVinci Resolve'],
                      ] as [Exclude<KeymapPreset, 'custom'>, string][]
                    ).map(([presetId, label]) => (
                      <button
                        key={presetId}
                        className={settings.keymapPreset === presetId ? 'active' : ''}
                        onClick={() => {
                          update({ keymapPreset: presetId, customKeybindings: {} });
                          setRecordingCmd(null);
                          setNotice(`Switched keymap preset to ${label}`);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    className="fcp-icon-btn"
                    style={{ borderRadius: 8 }}
                    disabled={customBindingCount === 0}
                    onClick={() => {
                      update({ customKeybindings: {} });
                      setRecordingCmd(null);
                      setNotice('Reset all custom shortcuts to preset defaults.');
                    }}
                  >
                    <RotateCcw size={12} /> Reset to Preset Defaults
                  </button>
                </div>

                {/* Search + Category filter */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                    <Search
                      size={12}
                      style={{
                        position: 'absolute',
                        left: 9,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--fcp-text-muted)',
                        pointerEvents: 'none',
                      }}
                    />
                    <input
                      className="fcp-input"
                      style={{ width: '100%', height: 28, paddingLeft: 28, borderRadius: 8 }}
                      placeholder="Filter commands or keys…"
                      value={shortcutQuery}
                      onChange={(e) => setShortcutQuery(e.target.value)}
                    />
                  </div>
                  <select
                    className="fcp-select"
                    style={{ height: 28, width: 132, borderRadius: 8 }}
                    value={shortcutCategory}
                    onChange={(e) => setShortcutCategory(e.target.value as CommandCategory | 'all')}
                  >
                    <option value="all">All Categories</option>
                    {(Object.keys(CATEGORY_LABELS) as CommandCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                {conflictsByCmd.size > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: 'rgba(246, 196, 108, 0.12)',
                      border: '1px solid rgba(246, 196, 108, 0.35)',
                      color: '#f6c46c',
                      fontSize: 11,
                    }}
                  >
                    <AlertTriangle size={13} />
                    <span>
                      {conflictsByCmd.size} command{conflictsByCmd.size === 1 ? '' : 's'} have conflicting shortcuts.
                      Click any binding to re-record.
                    </span>
                  </div>
                )}

                <div
                  style={{
                    flex: 1,
                    minHeight: 260,
                    maxHeight: 330,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    paddingRight: 2,
                  }}
                >
                  {filteredCommands.map((cmdId) => {
                    const meta = COMMAND_META[cmdId];
                    const combo = effectiveKeymap[cmdId] ?? '';
                    const isRecording = recordingCmd === cmdId;
                    const isOverridden = Boolean(settings.customKeybindings?.[cmdId]);
                    const conflicts = conflictsByCmd.get(cmdId);

                    return (
                      <div
                        key={cmdId}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: conflicts
                            ? 'rgba(255, 107, 107, 0.1)'
                            : 'var(--md-sys-color-surface-container-lowest)',
                          border: conflicts
                            ? '1px solid rgba(255, 107, 107, 0.45)'
                            : '1px solid var(--md-sys-color-outline-variant)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{meta.label}</span>
                            <span
                              style={{
                                fontSize: 9.5,
                                padding: '1px 6px',
                                borderRadius: 6,
                                background: 'rgba(255,255,255,0.06)',
                                color: 'var(--fcp-text-muted)',
                              }}
                            >
                              {CATEGORY_LABELS[meta.category]}
                            </span>
                            {conflicts && (
                              <span
                                title={`Conflicts with: ${conflicts.map((c) => COMMAND_META[c].label).join(', ')}`}
                                style={{
                                  fontSize: 9.5,
                                  color: '#ff8a80',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                }}
                              >
                                <AlertTriangle size={10} /> Conflict
                              </span>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <button
                            className={`fcp-kbd ${isRecording ? 'active' : ''}`}
                            style={{
                              cursor: 'pointer',
                              minWidth: 74,
                              textAlign: 'center',
                              borderRadius: 8,
                              padding: '3px 8px',
                              border: isRecording
                                ? '1px solid var(--md-sys-color-primary)'
                                : isOverridden
                                  ? '1px solid rgba(138, 180, 248, 0.6)'
                                  : undefined,
                              background: isRecording ? 'var(--md-sys-color-primary-container)' : undefined,
                            }}
                            title="Click to record a new shortcut (Esc to cancel)"
                            onClick={() => setRecordingCmd(isRecording ? null : cmdId)}
                          >
                            {isRecording ? 'Press keys…' : formatCombo(combo) || 'Unbound'}
                          </button>

                          {isOverridden && (
                            <button
                              className="fcp-icon-btn"
                              style={{ padding: '2px 5px', borderRadius: 6 }}
                              title="Reset to preset default"
                              onClick={() => {
                                const next = { ...settings.customKeybindings };
                                delete next[cmdId];
                                update({ customKeybindings: next });
                              }}
                            >
                              <RotateCcw size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {filteredCommands.length === 0 && (
                    <div style={{ textAlign: 'center', padding: 20, fontSize: 11.5, color: 'var(--fcp-text-muted)' }}>
                      No commands match &ldquo;{shortcutQuery}&rdquo;.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 7. APPEARANCE */}
            {tab === 'appearance' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Studio Theme & Accent</div>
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
                          borderRadius: 8,
                        }}
                        onClick={() => update({ theme: t.id })}
                      >
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 4,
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

                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Workspace Density, Timeline & Timecode</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>UI Density</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Adjust padding and panel breathing room
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Timecode Display Format</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Controls Viewer & Timeline HUD timecode readout
                        </div>
                      </div>
                      <div className="fcp-segmented" style={{ borderRadius: 8 }}>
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

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>Show Toolbar Text Labels</div>
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                          Display text labels alongside top toolbar icons
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        style={{ colorScheme: 'dark' }}
                        checked={settings.showToolbarLabels}
                        onChange={(e) => update({ showToolbarLabels: e.target.checked })}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* 8. STORAGE & BACKUP */}
            {tab === 'storage' && (
              <>
                {/* Live Storage Quota Bar */}
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div
                    className="fcp-insp-section-header"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                  >
                    <span>Browser Storage & Media Cache</span>
                    <span
                      style={{
                        fontSize: 10,
                        fontFamily: 'var(--font-mono)',
                        padding: '2px 7px',
                        borderRadius: 6,
                        background:
                          storageInfo?.backend === 'opfs'
                            ? 'rgba(109, 213, 140, 0.16)'
                            : 'rgba(246, 196, 108, 0.16)',
                        color: storageInfo?.backend === 'opfs' ? '#6dd58c' : '#f6c46c',
                      }}
                    >
                      {storageInfo?.backend === 'opfs' ? 'OPFS Active' : 'IndexedDB'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                      <span>
                        Used: <strong>{formatBytes(storageInfo?.usedBytes ?? 0)}</strong>
                        {storageInfo && storageInfo.quotaBytes > 0
                          ? ` of ${formatBytes(storageInfo.quotaBytes)}`
                          : ''}
                      </span>
                      <span style={{ color: 'var(--fcp-text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {storageInfo?.mediaCount ?? 0} cached media ({formatBytes(storageInfo?.mediaBytes ?? 0)})
                      </span>
                    </div>
                    <div
                      style={{
                        height: 8,
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.08)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.max(2, quotaPct)}%`,
                          height: '100%',
                          borderRadius: 8,
                          background: quotaPct > 85 ? '#ff6b6b' : 'var(--md-sys-color-primary)',
                          transition: 'width 0.25s ease',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 11.5 }}>
                        <input
                          type="checkbox"
                          style={{ colorScheme: 'dark' }}
                          checked={settings.autoSaveEnabled}
                          onChange={(e) => update({ autoSaveEnabled: e.target.checked })}
                        />
                        <span>Automatic Local Save</span>
                      </label>
                      <button
                        className="fcp-icon-btn"
                        style={{ borderRadius: 8 }}
                        onClick={async () => {
                          await clearAllMediaBlobs();
                          localStorage.removeItem('action_autosave_assets_v1');
                          await refreshStorageAndSnapshots();
                          setNotice('Cleared cached local media blobs.');
                        }}
                      >
                        <Trash2 size={12} /> Clear Media Cache
                      </button>
                    </div>
                  </div>
                </div>

                {/* Versioned Project Snapshots */}
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <History size={12} color="var(--md-sys-color-primary)" />
                    <span>Versioned Project Snapshots ({snapshots.length}/12)</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                    <input
                      className="fcp-input"
                      style={{ flex: 1, height: 29, borderRadius: 8 }}
                      placeholder="Snapshot label (e.g. Rough Cut v2)…"
                      value={snapshotLabel}
                      onChange={(e) => setSnapshotLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveSnapshot();
                      }}
                    />
                    <button className="fcp-icon-btn primary" style={{ borderRadius: 8 }} onClick={handleSaveSnapshot}>
                      <Save size={12} /> Save Snapshot
                    </button>
                  </div>

                  {snapshots.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', padding: '6px 2px' }}>
                      No versioned snapshots yet. Save a checkpoint above to restore later.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 150, overflowY: 'auto' }}>
                      {snapshots.map((snap) => (
                        <div
                          key={snap.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: 'var(--md-sys-color-surface-container-lowest)',
                            border: '1px solid var(--md-sys-color-outline-variant)',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 11.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {snap.label}
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--fcp-text-muted)', fontFamily: 'var(--font-mono)' }}>
                              {new Date(snap.savedAt).toLocaleString()} · {formatBytes(snap.sizeBytes)}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                            <button
                              className="fcp-icon-btn"
                              style={{ borderRadius: 8 }}
                              onClick={() => {
                                dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: snap.project });
                                setNotice(`Restored snapshot "${snap.label}"`);
                              }}
                            >
                              Restore
                            </button>
                            <button
                              className="fcp-icon-btn"
                              style={{ borderRadius: 8, color: '#ff8a80' }}
                              aria-label={`Delete snapshot ${snap.label}`}
                              onClick={async () => {
                                await deleteVersionedSnapshot(snap.id);
                                await refreshStorageAndSnapshots();
                                setNotice(`Deleted snapshot "${snap.label}"`);
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Project Bundles & Preferences */}
                <div className="fcp-insp-section" style={{ marginBottom: 0, borderRadius: 8 }}>
                  <div className="fcp-insp-section-header">Project Bundle & Preferences Backup</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="fcp-icon-btn" style={{ borderRadius: 8 }} onClick={handleExportBundle}>
                      <Download size={12} /> Export .actionbundle.json
                    </button>
                    <button
                      className="fcp-icon-btn"
                      style={{ borderRadius: 8 }}
                      onClick={() => importBundleRef.current?.click()}
                    >
                      <Upload size={12} /> Import .actionbundle.json
                    </button>
                    <input
                      ref={importBundleRef}
                      type="file"
                      accept=".json,.actionbundle.json,application/json"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        handleImportBundle(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />

                    <button className="fcp-icon-btn" style={{ borderRadius: 8 }} onClick={handleExportPrefsJson}>
                      <Download size={12} /> Export Prefs JSON
                    </button>
                    <button
                      className="fcp-icon-btn"
                      style={{ borderRadius: 8 }}
                      onClick={() => importJsonRef.current?.click()}
                    >
                      <Upload size={12} /> Import Prefs JSON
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
                      style={{ borderRadius: 8, color: '#ff6b6b' }}
                      onClick={() => {
                        dispatch({ type: 'RESET_DEMO_PROJECT' });
                        setNotice('Restored fresh Pacific Coast demo project.');
                      }}
                    >
                      <RotateCcw size={12} /> Reset Demo Project
                    </button>
                  </div>
                </div>
              </>
            )}

            {notice && (
              <div
                style={{
                  fontSize: 11,
                  color: '#6dd58c',
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'rgba(109, 213, 140, 0.1)',
                  border: '1px solid rgba(109, 213, 140, 0.25)',
                }}
              >
                {notice}
              </div>
            )}
          </div>
        </div>

        <div className="fcp-modal-footer" style={{ padding: '12px 18px' }}>
          <button
            className="fcp-icon-btn primary"
            style={{ borderRadius: 8 }}
            onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: false })}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
