import React, { useState } from 'react';
import {
  AudioWaveform,
  HardDrive,
  Palette,
  RotateCcw,
  Settings,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { NumericInput } from './NumericInput';
import type { ThemeSeed, UiDensity } from '../types/editor';

type SettingsTab = 'appearance' | 'editing' | 'audio' | 'export';

const THEME_OPTIONS: { id: ThemeSeed; name: string; color: string }[] = [
  { id: 'obsidian', name: 'OLED Black (Neutral)', color: '#141417' },
  { id: 'indigo', name: 'Pixel Indigo', color: '#8ab4f8' },
  { id: 'coral', name: 'Studio Coral', color: '#ffb2be' },
  { id: 'sage', name: 'Botanical Sage', color: '#82dbb0' },
  { id: 'amber', name: 'Golden Amber', color: '#f6c46c' },
];

export const SettingsModal: React.FC = () => {
  const { state, dispatch } = useEditor();
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [notice, setNotice] = useState<string | null>(null);

  if (!state.showSettingsModal) return null;

  const { settings } = state;

  const update = (patch: Partial<typeof settings>) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch });
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'appearance', label: 'Appearance & UI', icon: <Palette size={14} /> },
    { id: 'editing', label: 'Editing & Timeline', icon: <Sliders size={14} /> },
    { id: 'audio', label: 'Playback & Audio', icon: <AudioWaveform size={14} /> },
    { id: 'export', label: 'Export & Storage', icon: <HardDrive size={14} /> },
  ];

  return (
    <div
      className="fcp-modal-backdrop"
      onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: false })}
    >
      <div
        className="fcp-modal"
        style={{ width: 680, height: 500, maxHeight: '86vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Settings size={18} color="var(--md-sys-color-primary)" />
            <span>Action Settings</span>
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
              width: 184,
              minWidth: 168,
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
            {tab === 'appearance' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Material You Dynamic Theme</div>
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
                          Display clear text labels alongside toolbar icons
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
                        <input
                          type="range"
                          className="fcp-range"
                          style={{ width: 110 }}
                          min={48}
                          max={92}
                          value={state.clipHeight}
                          onChange={(e) => dispatch({ type: 'SET_CLIP_HEIGHT', height: parseInt(e.target.value, 10) })}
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

            {tab === 'editing' && (
              <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                <div className="fcp-insp-section-header">Magnetic Timeline & Defaults</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Transition Duration</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Used when pressing ⌘T
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="range"
                        className="fcp-range"
                        style={{ width: 110 }}
                        min={0.25}
                        max={2.0}
                        step={0.05}
                        value={settings.defaultTransitionDuration}
                        onChange={(e) => update({ defaultTransitionDuration: parseFloat(e.target.value) })}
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
                        Duration for new images & titles
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="range"
                        className="fcp-range"
                        style={{ width: 110 }}
                        min={2}
                        max={10}
                        step={0.5}
                        value={settings.defaultStillDuration}
                        onChange={(e) => update({ defaultStillDuration: parseFloat(e.target.value) })}
                      />
                      <NumericInput
                        value={settings.defaultStillDuration}
                        min={2}
                        max={10}
                        step={0.5}
                        decimals={1}
                        suffix="s"
                        ariaLabel="Default Still Duration"
                        onChange={(v) => update({ defaultStillDuration: v })}
                      />
                    </div>
                  </div>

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
                        Preview frames on hover across Browser & Timeline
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
                </div>
              </div>
            )}

            {tab === 'audio' && (
              <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                <div className="fcp-insp-section-header">Playback & High-Res Audio Waveforms</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Default Project Frame Rate</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Frame rate for newly created projects
                      </div>
                    </div>
                    <div className="fcp-segmented">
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

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>Audio Reference Level</div>
                      <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                        Target nominal level for audio mixing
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
            )}

            {tab === 'export' && (
              <>
                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Default Export Preset</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', alignItems: 'center', gap: 10 }}>
                    <span className="fcp-insp-label">Resolution</span>
                    <select
                      className="fcp-select"
                      value={`${settings.defaultExportWidth}x${settings.defaultExportHeight}`}
                      onChange={(e) => {
                        const [w, h] = e.target.value.split('x').map(Number);
                        update({ defaultExportWidth: w, defaultExportHeight: h });
                      }}
                    >
                      <option value="1920x1080">1920 × 1080 (Full HD 1080p)</option>
                      <option value="1280x720">1280 × 720 (HD 720p)</option>
                      <option value="854x480">854 × 480 (Proxy 480p)</option>
                    </select>

                    <span className="fcp-insp-label">Format</span>
                    <select
                      className="fcp-select"
                      value={settings.defaultExportFormat}
                      onChange={(e) => update({ defaultExportFormat: e.target.value as 'mp4' | 'webm' })}
                    >
                      <option value="mp4">H.264 + AAC (.mp4)</option>
                      <option value="webm">VP9 / WebM (.webm)</option>
                    </select>

                    <span className="fcp-insp-label">Quality</span>
                    <select
                      className="fcp-select"
                      value={settings.defaultExportQuality}
                      onChange={(e) => update({ defaultExportQuality: e.target.value as 'high' | 'medium' })}
                    >
                      <option value="high">Master Quality (8 Mbps)</option>
                      <option value="medium">Web Optimized (3.5 Mbps)</option>
                    </select>
                  </div>
                </div>

                <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                  <div className="fcp-insp-section-header">Workspace Reset & Storage</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                  {notice && (
                    <div style={{ marginTop: 8, fontSize: 11, color: '#6dd58c' }}>{notice}</div>
                  )}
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
