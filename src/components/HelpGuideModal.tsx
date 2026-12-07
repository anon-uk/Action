import React, { useMemo, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  BookOpen,
  Cloud,
  Keyboard,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';

type HelpTab = 'timeline' | 'editing' | 'audio' | 'color' | 'export' | 'shortcuts';

const SHORTCUT_GROUPS = [
  {
    title: 'Playback & Navigation',
    items: [
      ['Space', 'Play / Pause'],
      ['J / K / L', 'Reverse / Pause / Forward Shuttle (1×, 2×, 4×)'],
      ['← / →', 'Step 1 Frame Back / Forward'],
      ['⇧← / ⇧→', 'Jump 10 Frames Back / Forward'],
      ['↑ / ↓', 'Previous / Next Edit Point'],
      ['Home / End', 'Jump to Start / End of Timeline'],
      ['⌘L', 'Toggle Loop Playback'],
    ],
  },
  {
    title: 'Magnetic Timeline Editing',
    items: [
      ['Q / W / E / D', 'Connect / Insert / Append / Overwrite'],
      ['⌘B / ⇧⌘B', 'Blade Selected / Blade All Tracks'],
      ['⌥[ / ⌥]', 'Trim Start / Trim End to Playhead'],
      ['Delete / ⌫', 'Magnetic Ripple Delete (or Range Delete)'],
      ['⇧Delete', 'Replace Primary Clip with Gap Clip'],
      ['⌃⇧S', 'Detach Audio into Connected Track'],
      ['⌘C / ⌘V / ⇧⌘V', 'Copy / Paste Clip / Paste Attributes'],
      ['V / M / ⌘T', 'Disable Clip / Add Marker / Cross Dissolve'],
    ],
  },
  {
    title: 'Tools, Panels & System',
    items: [
      ['A / T / P / R / B / Z / H', 'Select / Trim / Position / Range / Blade / Zoom / Hand'],
      ['S / N / ⌥S', 'Skimming / Snapping / Solo Selected'],
      ['I / O / F / U', 'Browser In / Out / Favorite / Unrate'],
      ['⌘4 / ⌘5 / ⌘7', 'Inspector / Effects / Video Scopes'],
      ['⌘+ / ⌘- / ⇧Z', 'Zoom In / Zoom Out / Zoom to Fit'],
      ['⌘Z / ⇧⌘Z', 'Undo / Redo'],
      ['⌘E / ⌘, / ?', 'Share Export / Settings / Help Guide'],
    ],
  },
];

export const HelpGuideModal: React.FC = () => {
  const { state, dispatch } = useEditor();
  const [tab, setTab] = useState<HelpTab>('timeline');
  const [shortcutQuery, setShortcutQuery] = useState('');

  const filteredShortcuts = useMemo(() => {
    const q = shortcutQuery.trim().toLowerCase();
    if (!q) return SHORTCUT_GROUPS;
    return SHORTCUT_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        ([k, d]) => k.toLowerCase().includes(q) || d.toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [shortcutQuery]);

  if (!state.showShortcutsModal) return null;

  const tabs: { id: HelpTab; label: string; icon: React.ReactNode }[] = [
    { id: 'timeline', label: 'Magnetic Timeline', icon: <Layers size={14} /> },
    { id: 'editing', label: 'Skimming & Q/W/E/D', icon: <Sparkles size={14} /> },
    { id: 'audio', label: 'Audio & Waveforms', icon: <AudioWaveform size={14} /> },
    { id: 'color', label: 'Color & Scopes', icon: <Activity size={14} /> },
    { id: 'export', label: 'Export & Drive', icon: <Cloud size={14} /> },
    { id: 'shortcuts', label: 'All Shortcuts', icon: <Keyboard size={14} /> },
  ];

  return (
    <div
      className="fcp-modal-backdrop"
      onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false })}
    >
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Action Help Guide and Visual Reference"
        style={{ width: 820, height: 590, maxHeight: '88vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BookOpen size={18} color="var(--md-sys-color-primary)" />
            <span>Action Help Guide & Visual Reference</span>
          </div>
          <button
            className="fcp-icon-btn"
            aria-label="Close Help Guide"
            onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false })}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* Left Navigation Rail */}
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
                id={`btn-help-tab-${t.id}`}
                className={`fcp-tree-item ${tab === t.id ? 'active' : ''}`}
                style={{ padding: '8px 12px' }}
                onClick={() => setTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          {/* Right Guide Content */}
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
            {tab === 'timeline' && (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                  How the Magnetic Timeline Works
                </h3>
                <p style={{ margin: 0, color: 'var(--fcp-text-secondary)', fontSize: 12, lineHeight: 1.55 }}>
                  Just like Final Cut Pro, clips on the center <strong>Primary Storyline</strong> snap
                  together magnetically with zero accidental black gaps. Deleting, trimming, or reordering a
                  clip ripples downstream clips automatically — and any connected B-roll, titles, or audio
                  pinned to it move along in perfect sync.
                </p>

                {/* Visual Diagram: Magnetic Timeline & Connection Stems */}
                <div className="fcp-insp-section" style={{ padding: 14, marginBottom: 0 }}>
                  <svg viewBox="0 0 560 170" style={{ width: '100%', height: 'auto', display: 'block' }}>
                    {/* Primary Rail */}
                    <rect x="10" y="68" width="540" height="46" rx="10" fill="#0b0e15" stroke="#2d3b55" />
                    {/* Connected Title */}
                    <rect x="34" y="14" width="120" height="32" rx="8" fill="#5e5aa8" stroke="#9691e8" strokeWidth="1.5" />
                    <text x="46" y="34" fill="#fff" fontSize="11" fontWeight="600">Title (Lane +1)</text>
                    <line x1="50" y1="46" x2="50" y2="72" stroke="#8ab4f8" strokeWidth="2" />
                    <circle cx="50" cy="72" r="4" fill="#8ab4f8" />

                    {/* Connected B-Roll */}
                    <rect x="224" y="14" width="132" height="32" rx="8" fill="#356fa8" stroke="#8ab4f8" strokeWidth="1.5" />
                    <text x="236" y="34" fill="#fff" fontSize="11" fontWeight="600">B-Roll Cutaway</text>
                    <line x1="242" y1="46" x2="242" y2="72" stroke="#8ab4f8" strokeWidth="2" />
                    <circle cx="242" cy="72" r="4" fill="#8ab4f8" />

                    {/* Primary Clips */}
                    <rect x="18" y="74" width="174" height="34" rx="8" fill="#214568" stroke="#f7c948" strokeWidth="2" />
                    <text x="30" y="95" fill="#fff" fontSize="10.5" fontWeight="600">Clip 1 (Selected)</text>

                    <rect x="194" y="74" width="180" height="34" rx="8" fill="#214568" stroke="#3772ad" strokeWidth="1.5" />
                    <text x="234" y="95" fill="#fff" fontSize="10.5" fontWeight="600">Clip 2 (Magnetic)</text>

                    {/* Transition Pill */}
                    <rect x="166" y="81" width="56" height="20" rx="10" fill="rgba(42,64,104,0.92)" stroke="#d3e3fd" />
                    <text x="194" y="94" fill="#fff" fontSize="9.5" fontWeight="700" textAnchor="middle">Dissolve</text>

                    <rect x="376" y="74" width="166" height="34" rx="8" fill="#214568" stroke="#3772ad" strokeWidth="1.5" />
                    <text x="392" y="95" fill="#fff" fontSize="10.5" fontWeight="600">Primary Clip 3</text>

                    {/* Connected Audio */}
                    <rect x="18" y="128" width="440" height="30" rx="8" fill="#154e35" stroke="#4ad98b" strokeWidth="1.5" />
                    <text x="30" y="147" fill="#fff" fontSize="11" fontWeight="600">Connected Score Audio (Lane -1)</text>
                    <line x1="34" y1="108" x2="34" y2="128" stroke="#8ab4f8" strokeWidth="2" />
                    <circle cx="34" cy="108" r="4" fill="#8ab4f8" />
                  </svg>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">Ripple vs. Gap Delete</div>
                    <div style={{ fontSize: 11, color: 'var(--fcp-text-secondary)', lineHeight: 1.5 }}>
                      Press <span className="fcp-kbd">⌫</span> to magnetically close the gap. Press{' '}
                      <span className="fcp-kbd">⇧⌫</span> (or use Position Tool <span className="fcp-kbd">P</span>)
                      to leave a hatched <strong>Gap Clip</strong> in place.
                    </div>
                  </div>
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">Precision Trimming & Blade</div>
                    <div style={{ fontSize: 11, color: 'var(--fcp-text-secondary)', lineHeight: 1.5 }}>
                      Drag any clip edge to ripple-trim, press{' '}
                      <span style={{ whiteSpace: 'nowrap' }}>
                        <span className="fcp-kbd">⌥[</span> / <span className="fcp-kbd">⌥]</span>
                      </span>{' '}
                      to trim directly to the Playhead, or{' '}
                      <span style={{ whiteSpace: 'nowrap' }}>
                        <span className="fcp-kbd">⌘B</span> / <span className="fcp-kbd">⇧⌘B</span>
                      </span>{' '}
                      to razor-cut.
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === 'editing' && (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                  Skimming & Q / W / E / D Edit Commands
                </h3>
                <p style={{ margin: 0, color: 'var(--fcp-text-secondary)', fontSize: 12, lineHeight: 1.55 }}>
                  Move your cursor over any Browser filmstrip or Timeline clip with{' '}
                  <strong>Skimming (<span className="fcp-kbd">S</span>)</strong> enabled to preview frames
                  instantly along the crimson red Skimmer line without disturbing the white Playhead.
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {[
                    {
                      key: 'Q',
                      title: 'Connect at Playhead',
                      desc: 'Pins the selected Browser clip (or its yellow I/O range) as a Connected B-Roll or Audio clip above/below the Primary Storyline.',
                      color: '#8ab4f8',
                    },
                    {
                      key: 'W',
                      title: 'Insert into Storyline',
                      desc: 'Splits the Primary Storyline clip at the Playhead and magnetically pushes downstream clips right to make room.',
                      color: '#6dd58c',
                    },
                    {
                      key: 'E',
                      title: 'Append to End',
                      desc: 'Instantly adds the selected clip to the very end of the Primary Storyline — ideal for fast rough-cut assembly.',
                      color: '#f7c948',
                    },
                    {
                      key: 'D',
                      title: 'Overwrite Storyline',
                      desc: 'Replaces footage on the Primary Storyline starting at the Playhead without changing overall project duration.',
                      color: '#ffb2be',
                    },
                  ].map((item) => (
                    <div key={item.key} className="fcp-insp-section" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 9,
                            background: item.color,
                            color: '#0b0e15',
                            fontFamily: 'var(--font-display)',
                            fontWeight: 800,
                            fontSize: 13,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {item.key}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: 12 }}>{item.title}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--fcp-text-secondary)', lineHeight: 1.48 }}>
                        {item.desc}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'audio' && (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                  High-Resolution Audio Waveforms & Direct Mixing
                </h3>
                <p style={{ margin: 0, color: 'var(--fcp-text-secondary)', fontSize: 12, lineHeight: 1.55 }}>
                  Every audio track and video clip with audio renders a live, Retina-sharp rectified waveform
                  that dynamically reflects your volume gain, fade-in/fade-out envelopes, and FCP peak
                  clipping levels.
                </p>

                {/* Visual Diagram: Waveform Anatomy */}
                <div className="fcp-insp-section" style={{ padding: 14, marginBottom: 0 }}>
                  <svg viewBox="0 0 560 135" style={{ width: '100%', height: 'auto', display: 'block' }}>
                    <rect x="10" y="16" width="540" height="96" rx="12" fill="#103d29" stroke="#2a9868" strokeWidth="1.5" />
                    {/* Fade shading */}
                    <polygon points="10,16 74,16 10,112" fill="rgba(0,0,0,0.45)" />
                    <polygon points="486,16 550,16 550,112" fill="rgba(0,0,0,0.45)" />
                    {/* Sample waveform bars */}
                    {Array.from({ length: 82 }, (_, i) => {
                      const x = 18 + i * 6.4;
                      const env = Math.min(1, i / 10, (81 - i) / 10);
                      const amp = (0.28 + 0.72 * Math.abs(Math.sin(i * 0.42) * Math.cos(i * 0.17))) * env;
                      const h = Math.max(4, amp * 82);
                      const isRed = amp > 0.9;
                      const isYellow = amp > 0.72;
                      return (
                        <g key={i}>
                          <rect x={x} y={110 - h} width="4" height={h} rx="1" fill="#4ad98b" />
                          <rect x={x} y={110 - h * 0.6} width="4" height={h * 0.6} rx="1" fill="#25a361" />
                          {isYellow && (
                            <rect x={x} y={110 - h} width="4" height={Math.max(4, h - 58)} rx="1" fill="#f7c948" />
                          )}
                          {isRed && (
                            <rect x={x} y={110 - h} width="4" height="7" rx="1" fill="#ff5257" />
                          )}
                        </g>
                      );
                    })}
                    {/* Draggable Volume Line */}
                    <line x1="10" y1="54" x2="550" y2="54" stroke="#ffffff" strokeWidth="1.8" strokeDasharray="4 2" />
                    {/* Fade Handles */}
                    <circle cx="74" cy="22" r="5" fill="#ffffff" stroke="#0c0e14" strokeWidth="2" />
                    <circle cx="486" cy="22" r="5" fill="#ffffff" stroke="#0c0e14" strokeWidth="2" />

                    <text x="84" y="28" fill="#e8edf7" fontSize="10" fontWeight="600">← Drag Fade-In Handle</text>
                    <text x="195" y="11" fill="#f7c948" fontSize="10" fontWeight="700">Yellow (-6 dB) / Red (0 dB Clip)</text>
                    <text x="348" y="128" fill="#a8c7fa" fontSize="10" fontWeight="600">Drag horizontal white line up/down for dB</text>
                  </svg>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--fcp-text-secondary)', lineHeight: 1.55 }}>
                  <strong>Pro Tip:</strong> Right-click any video clip and choose{' '}
                  <strong>Detach Audio (<span className="fcp-kbd">⌃⇧S</span>)</strong> to separate its
                  soundtrack onto its own green connected audio lane for J-cuts and L-cuts.
                </div>
              </>
            )}

            {tab === 'color' && (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                  Color Wheels & Live Video Scopes (⌘7)
                </h3>
                <p style={{ margin: 0, color: 'var(--fcp-text-secondary)', fontSize: 12, lineHeight: 1.55 }}>
                  Open the <strong>Color Inspector</strong> tab on the right to grade Global, Shadows,
                  Midtones, and Highlights with interactive draggable color wheels, or apply one-click film
                  presets. Toggle <strong>Scopes (<span className="fcp-kbd">⌘7</span>)</strong> in the Viewer
                  header to inspect real-time Luma Waveform, RGB Parade, and Vectorscope (with skin-tone
                  I-line).
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  {[
                    ['Luma Waveform', 'Displays brightness from 0 IRE (black) to 100 IRE (white) left-to-right across the frame.'],
                    ['RGB Parade', 'Separates Red, Green, and Blue channels side-by-side to spot color casts and balance white point.'],
                    ['Vectorscope', 'Maps hue angle & saturation around a wheel with the golden skin-tone reference line.'],
                  ].map(([title, desc]) => (
                    <div key={title} className="fcp-insp-section" style={{ marginBottom: 0 }}>
                      <div className="fcp-insp-section-header">{title}</div>
                      <div style={{ fontSize: 11, color: 'var(--fcp-text-secondary)', lineHeight: 1.48 }}>
                        {desc}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'export' && (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 16 }}>
                  Export Master MP4 & Google Drive Cloud Sync
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">1. Share / Export Master File (⌘E)</div>
                    <div style={{ fontSize: 11.5, color: 'var(--fcp-text-secondary)', lineHeight: 1.5 }}>
                      Exports your edited timeline — including connected B-roll, titles, transitions, color
                      grading, effects, and 48 kHz stereo mixed audio — directly into a local{' '}
                      <strong>.mp4</strong> or <strong>.webm</strong> file. If connected to Google Drive,
                      click <strong>Save to Drive</strong> right from the export banner.
                    </div>
                  </div>
                  <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                    <div className="fcp-insp-section-header">2. Google Drive Cloud Sync & Portable Files</div>
                    <div style={{ fontSize: 11.5, color: 'var(--fcp-text-secondary)', lineHeight: 1.5 }}>
                      Click <strong>Drive</strong> in the top bar to sign in with Google OAuth 2.0, save or
                      update <code>.actionproj.json</code> project files inside your{' '}
                      <em>Action Video Projects</em> Drive folder, or import Drive video/audio/GIF assets.
                      You can also save instant offline snapshots or export/import portable{' '}
                      <code>.actionproj.json</code> files anytime.
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === 'shortcuts' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Search size={14} color="var(--fcp-text-muted)" />
                  <input
                    className="fcp-input"
                    style={{ flex: 1, height: 30 }}
                    placeholder="Search Final Cut Pro keyboard shortcuts (e.g. blade, trim, scopes)..."
                    value={shortcutQuery}
                    onChange={(e) => setShortcutQuery(e.target.value)}
                  />
                </div>
                {filteredShortcuts.map((group) => (
                  <div key={group.title}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 11,
                        color: 'var(--md-sys-color-primary)',
                        marginBottom: 8,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      {group.title}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 18px' }}>
                      {group.items.map(([key, desc]) => (
                        <div
                          key={key}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '5px 0',
                            borderBottom: '1px solid var(--md-sys-color-outline-variant)',
                          }}
                        >
                          <span style={{ color: 'var(--fcp-text-secondary)', fontSize: 11 }}>{desc}</span>
                          <span className="fcp-kbd">{key}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        <div className="fcp-modal-footer">
          <span style={{ marginRight: 'auto', fontSize: 11, color: 'var(--fcp-text-muted)' }}>
            Tip: Press <span className="fcp-kbd">?</span> anytime to open this Help Guide, or{' '}
            <span className="fcp-kbd">⌘,</span> for Settings.
          </span>
          <button
            className="fcp-icon-btn primary"
            onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false })}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
