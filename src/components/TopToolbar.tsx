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
  Type,
  Undo2,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { importLocalFile } from '../utils/demoMedia';
import { DriveSyncModal } from './DriveSyncModal';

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
      {/* Left: Brand, Browser Mode, Import, Undo/Redo */}
      <div className="fcp-topbar-group">
        <div className="fcp-brand-pill" title="Action — Magnetic Timeline Video Editor">
          <span className="fcp-brand-dot" />
          <span className="fcp-brand-name">Action</span>
        </div>

        <button
          id="btn-toggle-libraries"
          className={`fcp-icon-btn ${state.showLibrariesSidebar ? 'active' : ''}`}
          title="Toggle Libraries Sidebar"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'libraries' })}
        >
          <PanelLeft size={14} />
        </button>

        <div className="fcp-segmented" title="Browser Source">
          <button
            id="btn-browser-media"
            className={state.browserMode === 'libraries' ? 'active' : ''}
            title="Media Browser"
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
            title="Titles & Generators"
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
          title="Import Media (⌘I)"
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

      {/* Center: Clean Active Project Title & Spec */}
      <div className="fcp-topbar-group">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'var(--md-sys-color-surface-container-low)',
            border: '1px solid var(--md-sys-color-outline-variant)',
            borderRadius: 999,
            padding: '4px 14px',
            height: 28,
          }}
        >
          {state.exportProgress !== null && (
            <span style={{ color: 'var(--md-sys-color-primary)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}>
              Exporting {Math.round(state.exportProgress * 100)}%
            </span>
          )}
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 600,
              color: 'var(--md-sys-color-on-surface)',
              fontSize: 12,
            }}
          >
            {activeProject.name}
          </span>
          <span style={{ color: 'var(--fcp-text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}>
            {activeProject.width}×{activeProject.height} • {activeProject.fps}p
          </span>
        </div>
      </div>

      {/* Right: Workspace Panels, Cloud, Help, Settings, Export */}
      <div className="fcp-topbar-group">
        <button
          id="btn-toggle-browser"
          className={`fcp-icon-btn ${state.showBrowser ? 'active' : ''}`}
          title="Show/Hide Browser"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'browser' })}
        >
          <Film size={13} />
        </button>
        <button
          id="btn-toggle-inspector"
          className={`fcp-icon-btn ${state.showInspector ? 'active' : ''}`}
          title="Show/Hide Inspector (⌘4)"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', panel: 'inspector' })}
        >
          <PanelRight size={13} />
        </button>

        <div className="fcp-toolbar-divider" />

        <button
          id="btn-google-drive"
          className="fcp-icon-btn"
          title="Cloud & Google Drive Sync"
          onClick={() => setDriveOpen(true)}
        >
          <Cloud size={14} />
          {showLabels && <span>Drive</span>}
        </button>

        <button
          id="btn-shortcuts"
          className="fcp-icon-btn"
          title="Help Guide & Shortcuts (?)"
          onClick={() => dispatch({ type: 'SET_SHORTCUTS_MODAL', open: true })}
        >
          <BookOpen size={13} />
        </button>

        <button
          id="btn-settings"
          className="fcp-icon-btn"
          title="Settings & Themes (⌘,)"
          onClick={() => dispatch({ type: 'SET_SETTINGS_MODAL', open: true })}
        >
          <Settings size={13} />
        </button>

        <button
          id="btn-share-export"
          className="fcp-icon-btn primary"
          title="Export Master Video (⌘E)"
          onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: true })}
        >
          <Share size={13} />
          <span>Export</span>
        </button>
      </div>
      <DriveSyncModal open={driveOpen} onClose={() => setDriveOpen(false)} />
    </header>
  );
};
