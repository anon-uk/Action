import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useEditor } from '../store/editorStore';

const SHORTCUT_GROUPS = [
  {
    title: 'Playback & Navigation',
    items: [
      ['Space', 'Play / Pause'],
      ['J / K / L', 'Reverse / Pause / Forward Shuttle (1x, 2x, 4x)'],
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
      ['⇧Delete', 'Replace with Gap Clip'],
      ['⌘C / ⌘V', 'Copy / Paste Clip'],
      ['⇧⌘V', 'Paste Attributes (Color, FX, Transform)'],
      ['V / M / ⌘T', 'Disable Clip / Add Marker / Cross Dissolve'],
    ],
  },
  {
    title: 'Tools & Workspace',
    items: [
      ['A / T / P / R / B / Z / H', 'Select / Trim / Position / Range / Blade / Zoom / Hand'],
      ['S / N / ⌥S', 'Skimming / Snapping / Solo Selected'],
      ['I / O', 'Set In / Out Range on Browser Clip'],
      ['F / U', 'Mark Browser Clip Favorite / Unrated'],
      ['⌘4 / ⌘5 / ⌘7', 'Inspector / Effects / Video Scopes'],
      ['⇧Z', 'Zoom Timeline to Fit'],
      ['⌘Z / ⇧⌘Z', 'Undo / Redo'],
      ['⌘E', 'Share / Export Master File'],
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const { state, dispatch } = useEditor();
  if (!state.showShortcutsModal) return null;

  return (
    <div className="fcp-modal-backdrop" onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false })}>
      <div className="fcp-modal" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} color="var(--fcp-accent-blue)" />
            <span>Final Cut Pro Command Reference</span>
          </div>
          <button
            className="fcp-icon-btn"
            onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false })}
          >
            <X size={15} />
          </button>
        </div>

        <div className="fcp-modal-body" style={{ gap: 16 }}>
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 11.5,
                  color: 'var(--fcp-accent-blue)',
                  marginBottom: 8,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                {group.title}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 16px' }}>
                {group.items.map(([key, desc]) => (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '4px 0',
                      borderBottom: '1px solid rgba(255,255,255,0.05)',
                    }}
                  >
                    <span style={{ color: 'var(--fcp-text-secondary)', fontSize: 11 }}>{desc}</span>
                    <span className="fcp-kbd">{key}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="fcp-modal-footer">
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
