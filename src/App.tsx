import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EditorProvider, useEditor } from './store/editorStore';
import { TopToolbar } from './components/TopToolbar';
import { BrowserPane } from './components/BrowserPane';
import { ViewerPane } from './components/ViewerPane';
import { InspectorPane } from './components/InspectorPane';
import { TimelinePane } from './components/TimelinePane';
import { ShareModal } from './components/ShareModal';
import { HelpGuideModal } from './components/HelpGuideModal';
import { SettingsModal } from './components/SettingsModal';
import { getProjectDuration } from './engine/exporter';

const EditorWorkspace: React.FC = () => {
  const { state, dispatch, activeProject, selectedAsset, selectedClip } = useEditor();
  const [upperRatio, setUpperRatio] = useState(55); // % height for Browser/Viewer/Inspector
  const [browserWidth, setBrowserWidth] = useState(440); // px
  const [inspectorWidth, setInspectorWidth] = useState(312); // px
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
  }, []);

  // Draggable horizontal splitter between Upper Workspace and Magnetic Timeline
  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startRatio = upperRatio;
    const totalH = Math.max(400, window.innerHeight - 64);

    const onMove = (ev: MouseEvent) => {
      const dy = ev.clientY - startY;
      const next = Math.min(72, Math.max(32, startRatio + (dy / totalH) * 100));
      setUpperRatio(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Draggable vertical splitter: Browser | Viewer
  const startBrowserResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = browserWidth;
    const maxW = Math.max(320, window.innerWidth - inspectorWidth - 360);
    const onMove = (ev: MouseEvent) => {
      setBrowserWidth(Math.min(maxW, Math.max(240, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Draggable vertical splitter: Viewer | Inspector
  const startInspectorResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    const maxW = Math.max(300, window.innerWidth - browserWidth - 360);
    const onMove = (ev: MouseEvent) => {
      setInspectorWidth(Math.min(maxW, Math.max(255, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Global Final Cut Pro Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Ctrl+Shift+S => Detach Audio
      if (e.ctrlKey && e.shiftKey && key === 's' && selectedClip && selectedClip.kind === 'video') {
        e.preventDefault();
        dispatch({ type: 'DETACH_AUDIO', clipId: selectedClip.id });
        showToast('Detached Audio (⌃⇧S)');
        return;
      }

      // Mod shortcuts
      if (mod) {
        if (key === 'z') {
          e.preventDefault();
          dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
          showToast(e.shiftKey ? 'Redo (⇧⌘Z)' : 'Undo (⌘Z)');
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          if (e.shiftKey) {
            dispatch({ type: 'BLADE_ALL', time: state.playhead });
            showToast('Bladed All Tracks (⇧⌘B)');
          } else {
            dispatch({ type: 'BLADE_AT', time: state.playhead });
            showToast('Bladed Clip (⌘B)');
          }
          return;
        }
        if (key === 'c') {
          e.preventDefault();
          dispatch({ type: 'COPY_CLIP' });
          showToast('Copied Clip (⌘C)');
          return;
        }
        if (key === 'v') {
          e.preventDefault();
          if (e.shiftKey) {
            dispatch({ type: 'PASTE_ATTRIBUTES' });
            showToast('Pasted Attributes (⇧⌘V)');
          } else {
            dispatch({ type: 'PASTE_CLIP' });
            showToast('Pasted Clip (⌘V)');
          }
          return;
        }
        if (key === 't') {
          e.preventDefault();
          dispatch({ type: 'ADD_TRANSITION', transitionType: 'cross-dissolve' });
          showToast('Added Cross Dissolve (⌘T)');
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          dispatch({ type: 'SET_SHARE_MODAL', open: true });
          return;
        }
        if (key === 'l') {
          e.preventDefault();
          dispatch({ type: 'TOGGLE_LOOP' });
          return;
        }
        if (key === '4') {
          e.preventDefault();
          dispatch({ type: 'TOGGLE_PANEL', panel: 'inspector' });
          return;
        }
        if (key === '5') {
          e.preventDefault();
          dispatch({ type: 'TOGGLE_PANEL', panel: 'effects' });
          return;
        }
        if (key === '7') {
          e.preventDefault();
          dispatch({ type: 'TOGGLE_PANEL', panel: 'scopes' });
          return;
        }
        if (key === ',') {
          e.preventDefault();
          dispatch({ type: 'SET_SETTINGS_MODAL', open: !state.showSettingsModal });
          return;
        }
        if (key === 'g' && e.shiftKey && state.selectedClipIds[0]) {
          e.preventDefault();
          dispatch({ type: 'BREAK_APART_COMPOUND_CLIP', clipId: state.selectedClipIds[0] });
          showToast('Broke Apart Compound Clip (⇧⌘G)');
          return;
        }
        if (key === '=' || key === '+') {
          e.preventDefault();
          dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom * 1.25 });
          return;
        }
        if (key === '-') {
          e.preventDefault();
          dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom / 1.25 });
          return;
        }
        return;
      }

      // Control shortcuts (⌃V Video Animation, ⌃' Next Marker, ⌃; Prev Marker)
      if (e.ctrlKey && !e.metaKey) {
        if (key === 'v' && state.selectedClipIds[0]) {
          e.preventDefault();
          dispatch({ type: 'TOGGLE_CLIP_ANIMATION', clipId: state.selectedClipIds[0] });
          showToast('Toggled Video Animation (⌃V)');
          return;
        }
        if (e.code === 'Quote') {
          e.preventDefault();
          dispatch({ type: 'JUMP_MARKER', direction: 'next' });
          return;
        }
        if (e.code === 'Semicolon') {
          e.preventDefault();
          dispatch({ type: 'JUMP_MARKER', direction: 'prev' });
          return;
        }
      }

      // Option/Alt shortcuts: ⌥[ Trim Start, ⌥] Trim End, ⌥G New Compound Clip
      if (e.altKey) {
        if (e.code === 'BracketLeft') {
          e.preventDefault();
          dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'start' });
          showToast('Trimmed Start to Playhead (⌥[)');
          return;
        }
        if (e.code === 'BracketRight') {
          e.preventDefault();
          dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'end' });
          showToast('Trimmed End to Playhead (⌥])');
          return;
        }
        if (e.code === 'KeyG' && state.selectedClipIds.length > 0) {
          e.preventDefault();
          dispatch({ type: 'CREATE_COMPOUND_CLIP' });
          showToast('Created Compound Clip (⌥G)');
          return;
        }
      }

      // Single-key FCP shortcuts
      switch (key) {
        case ' ':
          e.preventDefault();
          dispatch({ type: 'SET_PLAYING', isPlaying: !state.isPlaying });
          break;
        case 'j':
          e.preventDefault();
          dispatch({ type: 'SHUTTLE', direction: 'j' });
          break;
        case 'k':
          e.preventDefault();
          dispatch({ type: 'SHUTTLE', direction: 'k' });
          break;
        case 'l':
          e.preventDefault();
          dispatch({ type: 'SHUTTLE', direction: 'l' });
          break;

        // Tools: A T P R B Z H
        case 'a':
          dispatch({ type: 'SET_TOOL', tool: 'select' });
          break;
        case 't':
          if (e.shiftKey) dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'transform' });
          else dispatch({ type: 'SET_TOOL', tool: 'trim' });
          break;
        case 'c':
          if (e.shiftKey) dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'crop' });
          break;
        case 'p':
          dispatch({ type: 'SET_TOOL', tool: 'position' });
          break;
        case 'r':
          dispatch({ type: 'SET_TOOL', tool: 'range' });
          break;
        case 'b':
          dispatch({ type: 'SET_TOOL', tool: 'blade' });
          break;
        case 'z':
          if (e.shiftKey) {
            const dur = Math.max(4, getProjectDuration(activeProject) + 2);
            dispatch({
              type: 'SET_ZOOM',
              zoom: Math.min(180, Math.max(14, (window.innerWidth - 120) / dur)),
            });
            showToast('Zoom to Fit (⇧Z)');
          } else {
            dispatch({ type: 'SET_TOOL', tool: 'zoom' });
          }
          break;
        case 'h':
          dispatch({ type: 'SET_TOOL', tool: 'hand' });
          break;

        // Magnetic Edit Commands: Q W E D
        case 'q':
          if (selectedAsset) {
            dispatch({ type: 'EDIT_CONNECT', assetId: selectedAsset.id });
            showToast('Connected Clip (Q)');
          }
          break;
        case 'w':
          if (selectedAsset) {
            dispatch({ type: 'EDIT_INSERT', assetId: selectedAsset.id });
            showToast('Inserted into Storyline (W)');
          }
          break;
        case 'e':
          if (selectedAsset) {
            dispatch({ type: 'EDIT_APPEND', assetId: selectedAsset.id });
            showToast('Appended to Storyline (E)');
          }
          break;
        case 'd':
          if (selectedAsset) {
            dispatch({ type: 'EDIT_OVERWRITE', assetId: selectedAsset.id });
            showToast('Overwrote Storyline (D)');
          }
          break;

        // Toggles: S (Skimming), Alt+S (Solo), N (Snapping), V (Disable), M (Marker)
        case 's':
          if (e.altKey) dispatch({ type: 'TOGGLE_SOLO' });
          else dispatch({ type: 'TOGGLE_SKIMMING' });
          break;
        case 'n':
          dispatch({ type: 'TOGGLE_SNAPPING' });
          break;
        case 'v':
          dispatch({ type: 'TOGGLE_DISABLE_SELECTED' });
          break;
        case 'm':
          dispatch({ type: 'ADD_MARKER' });
          showToast('Added Marker (M)');
          break;

        // Browser In/Out & Rating: I, O, F, U
        case 'i':
          if (selectedAsset) {
            const t =
              state.skimmerSource === 'browser' && state.skimmerAssetId === selectedAsset.id
                ? state.skimmerTime
                : 0;
            dispatch({ type: 'SET_ASSET_RANGE', assetId: selectedAsset.id, rangeIn: t });
          }
          break;
        case 'o':
          if (selectedAsset) {
            const t =
              state.skimmerSource === 'browser' && state.skimmerAssetId === selectedAsset.id
                ? state.skimmerTime
                : selectedAsset.duration;
            dispatch({ type: 'SET_ASSET_RANGE', assetId: selectedAsset.id, rangeOut: t });
          }
          break;
        case 'f':
          if (selectedAsset) {
            dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'favorite' });
            showToast('Marked Favorite (F)');
          }
          break;
        case 'u':
          if (selectedAsset) {
            dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'none' });
          }
          break;

        // Delete / Range Ripple Delete / Replace with Gap
        case 'backspace':
        case 'delete':
          e.preventDefault();
          if (state.timelineRange && state.timelineRange.end - state.timelineRange.start > 0.04) {
            dispatch({ type: 'DELETE_TIMELINE_RANGE' });
            showToast('Ripple Deleted Range');
          } else if (state.selectedClipIds.length > 0 || state.selectedTransitionId) {
            dispatch({ type: 'DELETE_SELECTED', replaceWithGap: e.shiftKey });
            showToast(e.shiftKey ? 'Replaced with Gap (⇧⌫)' : 'Magnetic Ripple Delete');
          } else if (selectedAsset) {
            dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'rejected' });
          }
          break;

        // Frame & Edit Navigation
        case 'arrowleft': {
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) / activeProject.fps;
          dispatch({ type: 'SET_PLAYHEAD', time: Math.max(0, state.playhead - step) });
          break;
        }
        case 'arrowright': {
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) / activeProject.fps;
          dispatch({ type: 'SET_PLAYHEAD', time: state.playhead + step });
          break;
        }
        case 'arrowup': {
          e.preventDefault();
          const cuts = activeProject.clips
            .filter((c) => c.lane === 0)
            .flatMap((c) => [c.startTime, c.startTime + c.duration])
            .filter((t) => t < state.playhead - 0.04)
            .sort((a, b) => b - a);
          dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] ?? 0 });
          break;
        }
        case 'arrowdown': {
          e.preventDefault();
          const cuts = activeProject.clips
            .filter((c) => c.lane === 0)
            .flatMap((c) => [c.startTime, c.startTime + c.duration])
            .filter((t) => t > state.playhead + 0.04)
            .sort((a, b) => a - b);
          if (cuts[0] !== undefined) dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] });
          break;
        }
        case 'home':
          e.preventDefault();
          dispatch({ type: 'SET_PLAYHEAD', time: 0 });
          break;
        case 'end':
          e.preventDefault();
          dispatch({ type: 'SET_PLAYHEAD', time: getProjectDuration(activeProject) });
          break;
        case '?':
          dispatch({ type: 'SET_SHORTCUTS_MODAL', open: !state.showShortcutsModal });
          break;
        case 'escape':
          dispatch({ type: 'SET_SHARE_MODAL', open: false });
          dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false });
          dispatch({ type: 'SET_SETTINGS_MODAL', open: false });
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, activeProject, selectedAsset, selectedClip, dispatch, showToast]);

  return (
    <div className="fcp-shell">
      <TopToolbar />
      <main className="fcp-upper-workspace" style={{ flex: `0 0 ${upperRatio}%` }}>
        {state.showBrowser && (
          <>
            <BrowserPane widthPx={browserWidth} />
            <div
              id="handle-resize-browser"
              className="fcp-split-handle-v"
              title="Drag to resize Browser / Viewer width"
              onMouseDown={startBrowserResize}
            />
          </>
        )}
        <ViewerPane />
        {state.showInspector && (
          <>
            <div
              id="handle-resize-inspector"
              className="fcp-split-handle-v"
              title="Drag to resize Viewer / Inspector width"
              onMouseDown={startInspectorResize}
            />
            <InspectorPane widthPx={inspectorWidth} />
          </>
        )}
      </main>

      {/* Expressive Draggable Horizontal Split Handle */}
      <div
        id="handle-resize-timeline"
        className="fcp-split-handle-h"
        title="Drag to resize Viewer / Timeline height"
        onMouseDown={startVerticalResize}
      />

      <TimelinePane />
      <ShareModal />
      <HelpGuideModal />
      <SettingsModal />

      {/* Material 3 Expressive Floating Action Snackbar */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 18px',
            borderRadius: 999,
            background: 'var(--md-sys-color-primary-container)',
            color: 'var(--md-sys-color-on-primary-container)',
            border: '1px solid var(--md-sys-color-outline-variant)',
            fontFamily: 'var(--font-display)',
            fontWeight: 700,
            fontSize: 12,
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.5)',
            zIndex: 150,
            pointerEvents: 'none',
            animation: 'm3-dialog-enter 0.24s var(--md-spring-fast-spatial) both',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <EditorProvider>
      <EditorWorkspace />
    </EditorProvider>
  );
}
