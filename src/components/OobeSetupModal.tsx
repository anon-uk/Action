import React, { useState } from 'react';
import {
  AudioWaveform,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Palette,
  Sparkles,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { GoogleClapboardIcon } from './TopToolbar';
import type { ColorWorkingSpace, ThemeSeed, UiDensity, WhisperModelTier } from '../types/editor';

export const OOBE_STORAGE_KEY = 'action_oobe_completed_v1';

interface OobeSetupModalProps {
  open: boolean;
  onClose: () => void;
}

const THEMES: { id: ThemeSeed; name: string; desc: string; swatch: string }[] = [
  { id: 'fcp', name: 'Final Cut Pro', desc: 'Authentic pro graphite', swatch: '#2c2c2e' },
  { id: 'obsidian', name: 'OLED Black', desc: 'Pure neutral darkroom', swatch: '#121215' },
  { id: 'indigo', name: 'Pixel Indigo', desc: 'Crisp studio blue', swatch: '#8ab4f8' },
  { id: 'sage', name: 'Botanical Sage', desc: 'Calm green accent', swatch: '#82dbb0' },
  { id: 'amber', name: 'Golden Amber', desc: 'Warm film accent', swatch: '#f6c46c' },
  { id: 'coral', name: 'Studio Coral', desc: 'Expressive rose', swatch: '#ffb2be' },
];

const WORKFLOW_PRESETS = [
  { id: 'web-1080', label: 'YouTube / Web', spec: '1920×1080 • 30p', width: 1920, height: 1080, fps: 30 as const },
  { id: 'cinema-4k', label: '4K Cinema', spec: '3840×2160 • 24p', width: 3840, height: 2160, fps: 24 as const },
  { id: 'vertical-60', label: 'Reels / Shorts', spec: '1080×1920 • 60p', width: 1080, height: 1920, fps: 60 as const },
  { id: 'hd-60', label: 'Gaming / Action', spec: '1920×1080 • 60p', width: 1920, height: 1080, fps: 60 as const },
];

const WHISPER_TIERS: { id: WhisperModelTier; name: string; badge: string; desc: string }[] = [
  {
    id: 'base',
    name: 'Whisper Base (Recommended)',
    badge: 'Fast + Accurate',
    desc: 'Best balance of rapid on-device speed and high speech accuracy (~74 MB cached locally).',
  },
  {
    id: 'small',
    name: 'Whisper Small (Studio)',
    badge: 'Highest Accuracy',
    desc: 'Studio-grade transcription accuracy for complex accents and dialogue (~240 MB cached locally).',
  },
  {
    id: 'tiny',
    name: 'Whisper Tiny (Lightweight)',
    badge: 'Ultra-Fast',
    desc: 'Fastest download and lowest memory footprint for quick rough cuts (~40 MB cached locally).',
  },
];

export const OobeSetupModal: React.FC<OobeSetupModalProps> = ({ open, onClose }) => {
  const { state, dispatch } = useEditor();
  const [step, setStep] = useState(0);
  const [startMode, setStartMode] = useState<'demo' | 'blank'>('blank');
  const [selectedWorkflow, setSelectedWorkflow] = useState('web-1080');

  if (!open) return null;

  const { settings } = state;

  const finishSetup = () => {
    try {
      localStorage.setItem(OOBE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    const wf = WORKFLOW_PRESETS.find((w) => w.id === selectedWorkflow) || WORKFLOW_PRESETS[0];
    dispatch({
      type: 'UPDATE_SETTINGS',
      patch: {
        defaultExportWidth: wf.width,
        defaultExportHeight: wf.height,
        defaultFps: wf.fps,
      },
    });
    if (startMode === 'blank') {
      dispatch({
        type: 'CREATE_PROJECT',
        name: 'Untitled Sequence',
        width: wf.width,
        height: wf.height,
        fps: wf.fps,
      });
    } else {
      dispatch({
        type: 'UPDATE_PROJECT_PROPERTIES',
        patch: { width: wf.width, height: wf.height, fps: wf.fps },
      });
    }
    onClose();
  };

  const skipSetup = () => {
    try {
      localStorage.setItem(OOBE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    onClose();
  };

  const steps = [
    { label: 'Appearance', icon: <Palette size={13} /> },
    { label: 'Sequence', icon: <Film size={13} /> },
    { label: 'AI & Audio', icon: <AudioWaveform size={13} /> },
    { label: 'Launch', icon: <Sparkles size={13} /> },
  ];

  return (
    <div className="fcp-modal-backdrop" onClick={skipSetup}>
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Action Studio Setup"
        style={{ width: 640, maxWidth: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GoogleClapboardIcon size={24} />
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>Welcome to Action Studio</div>
              <div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--fcp-text-muted)' }}>
                Configure your editing workspace in 4 quick steps
              </div>
            </div>
          </div>
          <button className="fcp-icon-btn" title="Skip Setup" onClick={skipSetup}>
            <X size={15} />
          </button>
        </div>

        {/* Step Indicator Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '10px 22px',
            borderBottom: '1px solid var(--md-sys-color-outline-variant)',
            background: 'var(--md-sys-color-surface-container-low)',
          }}
        >
          {steps.map((s, idx) => (
            <button
              key={s.label}
              onClick={() => setStep(idx)}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                height: 28,
                borderRadius: 999,
                border:
                  step === idx
                    ? '1px solid var(--md-sys-color-primary)'
                    : '1px solid var(--md-sys-color-outline-variant)',
                background:
                  step === idx
                    ? 'var(--md-sys-color-surface-container-highest)'
                    : 'transparent',
                color:
                  step === idx
                    ? 'var(--md-sys-color-on-surface)'
                    : idx < step
                    ? 'var(--md-sys-color-primary)'
                    : 'var(--fcp-text-muted)',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {idx < step ? <Check size={12} /> : s.icon}
              <span>{s.label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="fcp-modal-body" style={{ minHeight: 290 }}>
          {/* STEP 0: APPEARANCE */}
          {step === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>Choose Your Studio Theme</div>
                <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', marginBottom: 10 }}>
                  Pick pure neutral OLED Black for color-critical grading, or a subtle Material accent.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      className={`fcp-tree-item ${settings.theme === t.id ? 'active' : ''}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        border:
                          settings.theme === t.id
                            ? '1.5px solid var(--md-sys-color-primary)'
                            : '1px solid var(--md-sys-color-outline-variant)',
                        alignItems: 'center',
                      }}
                      onClick={() => dispatch({ type: 'UPDATE_SETTINGS', patch: { theme: t.id } })}
                    >
                      <span
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 6,
                          background: t.swatch,
                          border:
                            t.id === 'obsidian'
                              ? '1.5px solid rgba(255,255,255,0.48)'
                              : '1px solid rgba(255,255,255,0.2)',
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontWeight: 600, fontSize: 11.5 }}>{t.name}</div>
                        <div style={{ fontSize: 10, color: 'var(--fcp-text-muted)' }}>{t.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Interface Density</div>
                  <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                    Control spacing across panels and toolbars
                  </div>
                </div>
                <div className="fcp-segmented">
                  {(['compact', 'comfortable', 'spacious'] as UiDensity[]).map((d) => (
                    <button
                      key={d}
                      className={settings.uiDensity === d ? 'active' : ''}
                      style={{ textTransform: 'capitalize' }}
                      onClick={() => dispatch({ type: 'UPDATE_SETTINGS', patch: { uiDensity: d } })}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 1: SEQUENCE & COLOR */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>Default Sequence Format</div>
                <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', marginBottom: 10 }}>
                  Sets your resolution and frame rate for editing and master MP4 exports.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {WORKFLOW_PRESETS.map((wf) => (
                    <button
                      key={wf.id}
                      className={`fcp-tree-item ${selectedWorkflow === wf.id ? 'active' : ''}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        border:
                          selectedWorkflow === wf.id
                            ? '1.5px solid var(--md-sys-color-primary)'
                            : '1px solid var(--md-sys-color-outline-variant)',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 2,
                      }}
                      onClick={() => setSelectedWorkflow(wf.id)}
                    >
                      <span style={{ fontWeight: 600, fontSize: 12 }}>{wf.label}</span>
                      <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--fcp-text-muted)' }}>
                        {wf.spec}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Working Color Space</div>
                  <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                    Gamut profile for scopes and color grading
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
                      onClick={() => dispatch({ type: 'UPDATE_SETTINGS', patch: { colorSpace: id } })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ON-DEVICE WHISPER AI & AUDIO */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>
                  On-Device Auto-Captions (100% Local Whisper AI)
                </div>
                <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)', marginBottom: 10 }}>
                  Runs privately in your browser with WebGPU/WASM — no API keys, audio never leaves your device.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {WHISPER_TIERS.map((tier) => (
                    <button
                      key={tier.id}
                      className={`fcp-tree-item ${settings.whisperModel === tier.id ? 'active' : ''}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        border:
                          settings.whisperModel === tier.id
                            ? '1.5px solid var(--md-sys-color-primary)'
                            : '1px solid var(--md-sys-color-outline-variant)',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 3,
                        whiteSpace: 'normal',
                      }}
                      onClick={() => dispatch({ type: 'UPDATE_SETTINGS', patch: { whisperModel: tier.id } })}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                        <span style={{ fontWeight: 600, fontSize: 12 }}>{tier.name}</span>
                        <span
                          style={{
                            marginLeft: 'auto',
                            fontSize: 9.5,
                            fontFamily: 'var(--font-mono)',
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: 'var(--md-sys-color-surface-container-highest)',
                            color: 'var(--md-sys-color-primary)',
                          }}
                        >
                          {tier.badge}
                        </span>
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)', textAlign: 'left' }}>
                        {tier.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 11.5 }}>Master Output Limiter (-1 dBTP)</div>
                  <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>
                    Protect multi-track audio mixes from digital clipping
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.masterLimiter}
                  onChange={(e) => dispatch({ type: 'UPDATE_SETTINGS', patch: { masterLimiter: e.target.checked } })}
                />
              </label>
            </div>
          )}

          {/* STEP 3: LAUNCH */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontWeight: 600, fontSize: 12.5 }}>How would you like to start?</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  className={`fcp-tree-item ${startMode === 'demo' ? 'active' : ''}`}
                  style={{
                    padding: '14px',
                    borderRadius: 12,
                    border:
                      startMode === 'demo'
                        ? '1.5px solid var(--md-sys-color-primary)'
                        : '1px solid var(--md-sys-color-outline-variant)',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 4,
                    whiteSpace: 'normal',
                  }}
                  onClick={() => setStartMode('demo')}
                >
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Explore Demo Project</span>
                  <span style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)', textAlign: 'left' }}>
                    Open Pacific Coast Edit with footage, B-roll, titles, transitions, and audio tracks ready to test.
                  </span>
                </button>
                <button
                  className={`fcp-tree-item ${startMode === 'blank' ? 'active' : ''}`}
                  style={{
                    padding: '14px',
                    borderRadius: 12,
                    border:
                      startMode === 'blank'
                        ? '1.5px solid var(--md-sys-color-primary)'
                        : '1px solid var(--md-sys-color-outline-variant)',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 4,
                    whiteSpace: 'normal',
                  }}
                  onClick={() => setStartMode('blank')}
                >
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Start Clean Sequence</span>
                  <span style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)', textAlign: 'left' }}>
                    Start with an empty media browser and timeline—no sample media—ready for your own footage.
                  </span>
                </button>
              </div>

              <div
                style={{
                  background: 'var(--md-sys-color-surface-container-low)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                  borderRadius: 12,
                  padding: '10px 14px',
                  fontSize: 11,
                  color: 'var(--fcp-text-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div>
                  <strong>Theme:</strong> {THEMES.find((t) => t.id === settings.theme)?.name} •{' '}
                  <strong>Format:</strong> {WORKFLOW_PRESETS.find((w) => w.id === selectedWorkflow)?.spec}
                </div>
                <div>
                  <strong>On-Device AI:</strong> Whisper {settings.whisperModel.toUpperCase()} •{' '}
                  <strong>Audio:</strong> {settings.audioSampleRate / 1000} kHz{' '}
                  {settings.masterLimiter ? '• -1 dBTP Limiter On' : ''}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="fcp-modal-footer" style={{ justifyContent: 'space-between' }}>
          <button className="fcp-icon-btn" onClick={skipSetup}>
            Skip Setup
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            {step > 0 && (
              <button className="fcp-icon-btn" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                <ChevronLeft size={14} /> Back
              </button>
            )}
            {step < steps.length - 1 ? (
              <button className="fcp-icon-btn primary" onClick={() => setStep((s) => s + 1)}>
                Next <ChevronRight size={14} />
              </button>
            ) : (
              <button className="fcp-icon-btn primary" onClick={finishSetup}>
                Launch Action Studio
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
