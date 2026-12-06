import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Cloud,
  Download,
  Film,
  PanelLeft,
  PanelRight,
  Redo2,
  Settings,
  Share,
  Sliders,
  Sparkles,
  Type,
  Undo2,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { importLocalFile } from '../utils/demoMedia';
import { DriveSyncModal } from './DriveSyncModal';
import type { ThemeSeed } from '../types/editor';

const M3_THEMES: { id: ThemeSeed; label: string; color: string }[] = [
  { id: 'obsidian', label: 'OLED Black (Neutral)', color: '#141417' },
  { id: 'indigo', label: 'Pixel Indigo', color: '#8ab4f8' },
  { id: 'coral', label: 'Studio Coral', color: '#ffb2be' },
  { id: 'sage', label: 'Botanical Sage', color: '#82dbb0' },
  { id: 'amber', label: 'Golden Amber', color: '#f6c46c' },
];

export const TopToolbar: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);

  const showLabels = state.settings.showToolbarLabels;

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const imported = [];
    for (const file of Array.from(files)) {
      try {
        const asset = await importLocalFile(file, state.activeEventId);
        imported.push(asset);
      } catch {
        // skip unreadable file
      }
    }
    if (imported.length > 0) {
      dispatch({ type: 'ADD_ASSETS', assets: imported });
      dispatch({ type: 'SET_BROWSER_MODE', mode: 'libraries' });
    }
  };

  return (
    <header className="fcp-topbar">
      {/* Left: Brand, Browser Modes, Import & Undo/Redo */}
      <div className="fcp-topbar-group">
        <div className="fcp-brand-pill" title="Action — Final Cut Pro-style Magnetic Timeline Editor">
          <span className="fcp-brand-dot" />
          <span className="fcp-brand-name">Action</span>
        </div>

        <button
          id="btn-toggle-libraries"
          className={`fcp-icon-btn ${state.showLibrariesSidebar ? 'active' : ''}`}
          title="Show/Hide Libraries Sidebar"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'libraries' })}
        >
          <PanelLeft size={14} />
        </button>

        <div className="fcp-segmented" title="Browser Source">
          <button
            id="btn-browser-media"
            className={state.browserMode === 'libraries' ? 'active' : ''}
            title="Libraries & Media Browser"
            onClick={() => {
              if (!state.showBrowser) dispatch({ type: 'TOGGLE_PANEL', panel: 'browser' });
              dispatch({ type: 'SET_BROWSER_MODE', mode: 'libraries' });
            }}
          >
            <Film size={12} />
            {showLabels && <span>Media</span>}
          </button>
          <button
            id="btn-browser-titles"
            className={state.browserMode === 'titles' ? 'active' : ''}
            title="Titles & Generators Browser"
            onClick={() => {
              if (!state.showBrowser) dispatch({ type: 'TOGGLE_PANEL', panel: 'browser' });
              dispatch({ type: 'SET_BROWSER_MODE', mode: 'titles' });
            }}
          >
            <Type size={12} />
            {showLabels && <span>Titles</span>}
          </button>
        </div>

        <div className="fcp-toolbar-divider" />

        <button
          id="btn-import-media"
          className="fcp-icon-btn"
          title="Import Media (⌘I) — Video, GIF, Audio, Image"
          onClick={() => fileInputRef.current?.click()}
        >
          <Download size={13} />
          {showLabels && <span>Import</span>}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.gif,.webp,.avif,.svg,.mp4,.mov,.m4v,.webm,.mkv,.ogv,.avi,.3gp,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.aiff"
          style={{ display: 'none' }}
          onChange={(e) => {
            handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <button
          id="btn-undo"
          className="fcp-icon-btn"
          title="Undo (⌘Z)"
          disabled={state.past.length === 0}
          onClick={() => dispatch({ type: 'UNDO' })}
        >
          <Undo2 size={13} />
        </button>
        <button
          id="btn-redo"
          className="fcp-icon-btn"
          title="Redo (⇧⌘Z)"
          disabled={state.future.length === 0}
          onClick={() => dispatch({ type: 'REDO' })}
        >
          <Redo2 size={13} />
        </button>
      </div>

      {/* Center: Background Tasks Status & Active Project Pill */}
      <div className="fcp-topbar-group">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'var(--md-sys-color-surface-container-low)',
            border: '1px solid var(--md-sys-color-outline-variant)',
            borderRadius: 999,
            padding: '4px 15px',
            height: 30,
          }}
        >
          {state.exportProgress !== null ? (
            <span style={{ color: 'var(--md-sys-color-primary)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}>
              Exporting {Math.round(state.exportProgress * 100)}%
            </span>
          ) : (
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#6dd58c',
                display: 'inline-block',
                boxShadow: '0 0 8px rgba(109, 213, 140, 0.5)',
              }}
              title="Background Tasks: Idle (Auto-Save Active)"
            />
          )}
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              color: 'var(--md-sys-color-on-surface)',
              fontSize: 12,
            }}
          >
            {activeProject.name}
          </span>
          <span style={{ color: 'var(--md-sys-color-on-surface-variant)', fontSize: 10, fontFamily: 'var(--font-mono)' }}>
            {activeProject.width}×{activeProject.height} • {activeProject.fps}p
          </span>
        </div>
      </div>

      {/* Right: Dynamic Theme, Panel Toggles, Help Guide, Settings, Drive, Share */}
      <div className="fcp-topbar-group">
        <div className="m3-theme-picker" title="Material You Dynamic Color Theme">
          {M3_THEMES.map((t) => (
            <button
              key={t.id}
              id={`btn-theme-${t.id}`}
              className={`m3-theme-swatch ${state.settings.theme === t.id ? 'active' : ''}`}
              style={{
                background: t.color,
                boxShadow: t.id === 'obsidian' ? 'inset 0 0 0 1px rgba(255,255,255,0.35)' : undefined,
              }}
              title={t.label}
              onClick={() => dispatch({ type: 'UPDATE_SETTINGS', patch: { theme: t.id } })}
            />
          ))}
        </div>

        <button
          id="btn-toggle-browser"
          className={`fcp-icon-btn ${state.showBrowser ? 'active' : ''}`}
          title="Show/Hide Browser"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'browser' })}
        >
          <Film size={13} />
        </button>
        <button
          id="btn-toggle-effects-top"
          className={`fcp-icon-btn ${state.showEffectsDrawer ? 'active' : ''}`}
          title="Show/Hide Effects & Transitions (⌘5)"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'effects' })}
        >
          <Sparkles size={13} />
        </button>
        <button
          id="btn-toggle-inspector"
          className={`fcp-icon-btn ${state.showInspector ? 'active' : ''}`}
          title="Show/Hide Inspector (⌘4)"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'inspector' })}
        >
          <Sliders size={13} />
          <PanelRight size={13} />
        </button>

        <div className="fcp-toolbar-divider" />

        <button
          id="btn-shortcuts"
          className="fcp-icon-btn"
          title="Help Guide & Visual Reference (?)"
          onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: true })}
        >
          <BookOpen size={13} />
          {showLabels && <span>Help</span>}
        </button>

        <button
          id="btn-settings"
          className="fcp-icon-btn"
          title="Action Settings (⌘,)"
          onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: true })}
        >
          <Settings size={13} />
          {showLabels && <span>Settings</span>}
        </button>

        <button
          id="btn-google-drive"
          className="fcp-icon-btn"
          title="Google Drive Cloud Sync & Cloud Media"
          onClick={() => setDriveOpen(true)}
        >
          <Cloud size={14} color="var(--md-sys-color-primary)" />
          {showLabels && <span>Drive</span>}
        </button>

        <button
          id="btn-share-export"
          className="fcp-icon-btn primary"
          title="Share / Export Master File (⌘E)"
          onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: true })}
        >
          <Share size={13} />
          <span>Share</span>
        </button>
      </div>
      <DriveSyncModal open={driveOpen} onClose={() => setDriveOpen(false)} />
    </header>
  );
};
