import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Cloud,
  Download,
  Film,
  FolderPlus,
  History,
  LayoutGrid,
  Maximize2,
  Palette,
  PanelLeft,
  PanelRight,
  Redo2,
  RotateCcw,
  Settings,
  Share,
  SlidersHorizontal,
  Sparkles,
  Type,
  Undo2,
  Volume1,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { importLocalFile } from '../utils/demoMedia';
import { DriveSyncModal } from './DriveSyncModal';
import { OOBE_STORAGE_KEY, OobeSetupModal } from './OobeSetupModal';

/** Simple Google-colored Material clapboard icon */
export const GoogleClapboardIcon: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    {/* Clapper top slate bar with 4 Google brand color stripes */}
    <clipPath id="clapper-top-clip">
      <rect x="2" y="3.5" width="20" height="5.5" rx="2" />
    </clipPath>
    <g clipPath="url(#clapper-top-clip)">
      <path d="M1 3.5H7.5L5.2 9H1V3.5Z" fill="#4285F4" />
      <path d="M7.5 3.5H12.8L10.5 9H5.2L7.5 3.5Z" fill="#EA4335" />
      <path d="M12.8 3.5H18.1L15.8 9H10.5L12.8 3.5Z" fill="#FBBC05" />
      <path d="M18.1 3.5H23V9H15.8L18.1 3.5Z" fill="#34A853" />
    </g>
    {/* Clean Material slate body */}
    <rect
      x="2"
      y="9.8"
      width="20"
      height="10.7"
      rx="2.4"
      fill="#262930"
      stroke="rgba(255,255,255,0.16)"
      strokeWidth="1"
    />
    {/* Subtle slate divider lines */}
    <rect x="5" y="13.2" width="14" height="1.4" rx="0.7" fill="rgba(255,255,255,0.22)" />
    <rect x="5" y="16.2" width="8.5" height="1.4" rx="0.7" fill="#4285F4" fillOpacity="0.85" />
  </svg>
);

export const TopToolbar: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const appMenuRef = useRef<HTMLDivElement | null>(null);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);
  const projectMenuRef = useRef<HTMLDivElement | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [oobeOpen, setOobeOpen] = useState(() => {
    try {
      return !localStorage.getItem(OOBE_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  const showLabels = state.settings.showToolbarLabels;
  const editInsertMode = state.editInsertMode ?? state.settings.defaultEditMode ?? 'all';
  const pastLabels = state.historyLabels?.past ?? state.past.map((_, i) => `Edit ${i + 1}`);
  const futureLabels = state.historyLabels?.future ?? state.future.map((_, i) => `Redo ${i + 1}`);

  // Close open popovers on outside click or Escape
  useEffect(() => {
    if (!appMenuOpen && !historyOpen && !projectMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (appMenuOpen && appMenuRef.current && !appMenuRef.current.contains(target)) {
        setAppMenuOpen(false);
      }
      if (historyOpen && historyMenuRef.current && !historyMenuRef.current.contains(target)) {
        setHistoryOpen(false);
      }
      if (projectMenuOpen && projectMenuRef.current && !projectMenuRef.current.contains(target)) {
        setProjectMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAppMenuOpen(false);
        setHistoryOpen(false);
        setProjectMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [appMenuOpen, historyOpen, projectMenuOpen]);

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
      {/* Left: Google Clapboard App Options Trigger, Browser Mode, Import, Undo/Redo */}
      <div className="fcp-topbar-group">
        <div ref={appMenuRef} style={{ position: 'relative' }}>
          <button
            id="btn-app-menu"
            className={`fcp-app-menu-btn ${appMenuOpen ? 'active' : ''}`}
            title="Application Options"
            aria-label="Application Options"
            aria-expanded={appMenuOpen}
            onClick={() => setAppMenuOpen((v) => !v)}
          >
            <GoogleClapboardIcon size={21} />
          </button>

          {appMenuOpen && (
            <div className="fcp-app-menu-popover" role="menu">
              {/* Header */}
              <div className="fcp-app-menu-header">
                <GoogleClapboardIcon size={22} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--md-sys-color-on-surface)' }}>
                      Action Studio
                    </span>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontFamily: 'var(--font-mono)',
                        padding: '1px 6px',
                        borderRadius: 999,
                        background: 'var(--md-sys-color-surface-container-highest)',
                        color: 'var(--md-sys-color-on-surface-variant)',
                      }}
                    >
                      v2.0.0
                    </span>
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {activeProject.width}×{activeProject.height} • {activeProject.fps}p • {state.settings.colorSpace.toUpperCase()}
                  </div>
                </div>
              </div>

              <div className="fcp-app-menu-section">Project & File</div>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  const name = `Sequence ${state.projects.length + 1}`;
                  dispatch({
                    type: 'CREATE_PROJECT',
                    name,
                    width: state.settings.defaultExportWidth,
                    height: state.settings.defaultExportHeight,
                    fps: state.settings.defaultFps,
                  });
                  setAppMenuOpen(false);
                }}
              >
                <FolderPlus size={14} />
                <span>New Sequence</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'SET_SETTINGS_MODAL', open: true, tab: 'project' });
                  setAppMenuOpen(false);
                }}
              >
                <SlidersHorizontal size={14} />
                <span>Sequence Properties…</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                <Download size={14} />
                <span>Import Media…</span>
                <kbd>⌘I</kbd>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  dispatch({ type: 'SET_SHARE_MODAL', open: true });
                }}
              >
                <Share size={14} />
                <span>Export Master Video…</span>
                <kbd>⌘E</kbd>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  setDriveOpen(true);
                }}
              >
                <Cloud size={14} />
                <span>Cloud & Google Drive…</span>
              </button>

              <div className="fcp-app-menu-divider" />
              <div className="fcp-app-menu-section">Workspace Presets</div>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'APPLY_WORKSPACE_PRESET', preset: 'editing' });
                  setAppMenuOpen(false);
                }}
              >
                <LayoutGrid size={14} />
                <span>Standard Editing</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'APPLY_WORKSPACE_PRESET', preset: 'color' });
                  setAppMenuOpen(false);
                }}
              >
                <Palette size={14} />
                <span>Color Grading & Scopes</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'APPLY_WORKSPACE_PRESET', preset: 'focus' });
                  setAppMenuOpen(false);
                }}
              >
                <Maximize2 size={14} />
                <span>Focus Timeline</span>
              </button>

              <div className="fcp-app-menu-divider" />
              <div className="fcp-app-menu-section">Application</div>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'SET_SETTINGS_MODAL', open: true, tab: 'project' });
                  setAppMenuOpen(false);
                }}
              >
                <Settings size={14} />
                <span>Preferences & Settings…</span>
                <kbd>⌘,</kbd>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  setAppMenuOpen(false);
                  setOobeOpen(true);
                }}
              >
                <Sparkles size={14} />
                <span>Run Studio Setup…</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'SET_SHORTCUTS_MODAL', open: true });
                  setAppMenuOpen(false);
                }}
              >
                <BookOpen size={14} />
                <span>Help Guide & Shortcuts</span>
                <kbd>?</kbd>
              </button>
              <button
                className="fcp-app-menu-item danger"
                onClick={() => {
                  dispatch({ type: 'RESET_DEMO_PROJECT' });
                  setAppMenuOpen(false);
                }}
              >
                <RotateCcw size={14} />
                <span>Reset Demo Project</span>
              </button>
            </div>
          )}
        </div>

        <button
          id="btn-toggle-libraries"
          className={`fcp-icon-btn ${state.showBrowser && state.browserMode === 'libraries' && state.showLibrariesSidebar ? 'active' : ''}`}
          title="Show/Hide Libraries Sidebar"
          onClick={() => {
            if (!state.showBrowser) {
              dispatch({ type: 'TOGGLE_PANEL', panel: 'browser' });
              dispatch({ type: 'SET_BROWSER_MODE', mode: 'libraries' });
              if (!state.showLibrariesSidebar) dispatch({ type: 'TOGGLE_PANEL', panel: 'libraries' });
            } else if (state.browserMode !== 'libraries') {
              dispatch({ type: 'SET_BROWSER_MODE', mode: 'libraries' });
              if (!state.showLibrariesSidebar) dispatch({ type: 'TOGGLE_PANEL', panel: 'libraries' });
            } else {
              dispatch({ type: 'TOGGLE_PANEL', panel: 'libraries' });
            }
          }}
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

        {/* Visual Undo History Popover */}
        <div ref={historyMenuRef} style={{ position: 'relative' }}>
          <button
            id="btn-history-popover"
            className={`fcp-icon-btn ${historyOpen ? 'active' : ''}`}
            title={`Edit History (${state.past.length} undo, ${state.future.length} redo)`}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <History size={13} />
          </button>

          {historyOpen && (
            <div
              className="fcp-app-menu-popover"
              role="menu"
              style={{ width: 256, maxHeight: 340, overflowY: 'auto', left: 0 }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px 4px',
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: 'var(--fcp-text-muted)',
                }}
              >
                <span>Edit History</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {state.past.length} / {state.past.length + state.future.length}
                </span>
              </div>

              {state.past.length === 0 && state.future.length === 0 ? (
                <div
                  style={{
                    padding: '12px 10px',
                    fontSize: 11,
                    color: 'var(--fcp-text-muted)',
                    textAlign: 'center',
                  }}
                >
                  No edits recorded yet
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 1, padding: '2px 4px 6px' }}>
                  {/* Future (Redo) entries shown at top, furthest future first */}
                  {state.future
                    .map((_, idx) => ({ idx, label: futureLabels[idx] || `Redo ${idx + 1}` }))
                    .reverse()
                    .map((item) => (
                      <button
                        key={`future-${item.idx}`}
                        className="fcp-app-menu-item"
                        style={{ opacity: 0.62, fontSize: 11 }}
                        onClick={() => {
                          dispatch({ type: 'JUMP_HISTORY', stack: 'future', index: item.idx });
                          setHistoryOpen(false);
                        }}
                      >
                        <Redo2 size={11} />
                        <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.label}
                        </span>
                        <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.7 }}>Redo</span>
                      </button>
                    ))}

                  {/* Current state */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'rgba(66, 133, 244, 0.16)',
                      color: 'var(--md-sys-color-primary)',
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  >
                    <Check size={12} />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Current State
                    </span>
                    <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)' }}>NOW</span>
                  </div>

                  {/* Past (Undo) entries, most recent first */}
                  {state.past
                    .map((_, idx) => ({ idx, label: pastLabels[idx] || `Edit ${idx + 1}` }))
                    .reverse()
                    .map((item) => (
                      <button
                        key={`past-${item.idx}`}
                        className="fcp-app-menu-item"
                        style={{ fontSize: 11 }}
                        onClick={() => {
                          dispatch({ type: 'JUMP_HISTORY', stack: 'past', index: item.idx });
                          setHistoryOpen(false);
                        }}
                      >
                        <Undo2 size={11} />
                        <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.label}
                        </span>
                        <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.6 }}>
                          #{item.idx + 1}
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="fcp-toolbar-divider" />

        {/* Edit Insert Mode Compact Pill (All | V | A) */}
        <div
          id="toolbar-edit-insert-mode"
          className="fcp-segmented"
          title="Edit Insert Mode (All / Video Only / Audio Only)"
          style={{ flexShrink: 0 }}
        >
          {(
            [
              ['all', 'All', 'Insert Video + Audio'],
              ['video-only', 'V', 'Insert Video Only'],
              ['audio-only', 'A', 'Insert Audio Only'],
            ] as const
          ).map(([mode, label, tip]) => (
            <button
              key={mode}
              className={editInsertMode === mode ? 'active' : ''}
              title={tip}
              style={{ padding: '0 6px', fontSize: 10.5, fontWeight: 600 }}
              onClick={() => dispatch({ type: 'SET_EDIT_INSERT_MODE', mode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Center: Multi-Project Switcher & Active Sequence Spec */}
      <div className="fcp-topbar-group" style={{ minWidth: 0 }}>
        <div ref={projectMenuRef} style={{ position: 'relative' }}>
          <button
            id="btn-project-switcher"
            type="button"
            title="Switch Sequence or Edit Sequence Properties"
            aria-expanded={projectMenuOpen}
            onClick={() => setProjectMenuOpen((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: 'var(--md-sys-color-surface-container-low)',
              border: '1px solid var(--md-sys-color-outline-variant)',
              borderRadius: 8,
              padding: '4px 10px',
              height: 28,
              cursor: 'pointer',
              maxWidth: 320,
            }}
          >
            {state.exportProgress !== null && (
              <span style={{ color: 'var(--md-sys-color-primary)', fontSize: 10.5, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                {Math.round(state.exportProgress * 100)}%
              </span>
            )}
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 600,
                color: 'var(--md-sys-color-on-surface)',
                fontSize: 11.5,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {activeProject.name}
            </span>
            <span style={{ color: 'var(--fcp-text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
              {activeProject.width}×{activeProject.height} • {activeProject.fps}p
            </span>
            <ChevronDown size={12} color="var(--fcp-text-muted)" style={{ flexShrink: 0 }} />
          </button>

          {projectMenuOpen && (
            <div
              className="fcp-app-menu-popover"
              role="menu"
              style={{ width: 260, left: '50%', transform: 'translateX(-50%)' }}
            >
              <div className="fcp-app-menu-section">Sequences ({state.projects.length})</div>
              {state.projects.map((proj) => (
                <button
                  key={proj.id}
                  className="fcp-app-menu-item"
                  onClick={() => {
                    dispatch({ type: 'SET_ACTIVE_PROJECT', projectId: proj.id });
                    setProjectMenuOpen(false);
                  }}
                >
                  <Check
                    size={12}
                    style={{ opacity: proj.id === activeProject.id ? 1 : 0, color: 'var(--md-sys-color-primary)' }}
                  />
                  <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {proj.name}
                  </span>
                  <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--fcp-text-muted)' }}>
                    {proj.width}×{proj.height}
                  </span>
                </button>
              ))}
              <div className="fcp-app-menu-divider" />
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  const name = `Sequence ${state.projects.length + 1}`;
                  dispatch({
                    type: 'CREATE_PROJECT',
                    name,
                    width: state.settings.defaultExportWidth,
                    height: state.settings.defaultExportHeight,
                    fps: state.settings.defaultFps,
                  });
                  setProjectMenuOpen(false);
                }}
              >
                <FolderPlus size={13} />
                <span>New Sequence</span>
              </button>
              <button
                className="fcp-app-menu-item"
                onClick={() => {
                  dispatch({ type: 'SET_SETTINGS_MODAL', open: true, tab: 'project' });
                  setProjectMenuOpen(false);
                }}
              >
                <SlidersHorizontal size={13} />
                <span>Sequence Properties…</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Monitor Dim/Mono, Workspace Panels, Cloud, Help, Settings, Export */}
      <div className="fcp-topbar-group" style={{ flexShrink: 0 }}>
        {/* Compact Monitor Dim (-20 dB) / Mono Quick Toggle */}
        <div className="fcp-segmented" title="Audio Monitoring Controls" style={{ flexShrink: 0 }}>
          <button
            id="btn-monitor-dim"
            className={state.settings.monitorDimEnabled ? 'active' : ''}
            title="Monitor Dim (-20 dB)"
            style={{
              padding: '0 6px',
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              gap: 3,
            }}
            onClick={() =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                patch: { monitorDimEnabled: !state.settings.monitorDimEnabled },
              })
            }
          >
            <Volume1 size={11} />
            <span>DIM</span>
          </button>
          <button
            id="btn-monitor-mono"
            className={state.settings.monitoringMode === 'mono' ? 'active' : ''}
            title={
              state.settings.monitoringMode === 'mono'
                ? 'Monitoring: Mono (click for Stereo)'
                : 'Monitoring: Stereo (click for Mono check)'
            }
            style={{
              padding: '0 6px',
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
            }}
            onClick={() =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                patch: {
                  monitoringMode: state.settings.monitoringMode === 'mono' ? 'stereo' : 'mono',
                },
              })
            }
          >
            {state.settings.monitoringMode === 'mono' ? 'MONO' : 'ST'}
          </button>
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
          title="Settings & Preferences (⌘,)"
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
      <OobeSetupModal open={oobeOpen} onClose={() => setOobeOpen(false)} />
    </header>
  );
};
