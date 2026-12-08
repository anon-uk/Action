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
import { exportSingleStillFrame, getProjectDuration } from './engine/exporter';
import { audioEngine } from './engine/audioEngine';
import { formatCombo, getEffectiveKeymap, matchShortcut } from './utils/keymaps';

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

  // Keep live WebAudio monitoring bus synced with Monitor Dim & Stereo/Mono settings
  useEffect(() => {
    audioEngine.setMonitoringOptions({
      monitorDim: state.settings.monitorDimEnabled,
      monitorMono: state.settings.monitoringMode === 'mono',
    });
  }, [state.settings.monitorDimEnabled, state.settings.monitoringMode]);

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

  // Global Pro NLE Keyboard Shortcuts (keymaps.ts preset + custom overrides + pro shortcuts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.body.getAttribute('data-recording-shortcut') === 'true') {
        return;
      }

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

      const key = e.key.toLowerCase();

      // Escape always closes open modals
      if (e.key === 'Escape') {
        dispatch({ type: 'SET_SHARE_MODAL', open: false });
        dispatch({ type: 'SET_SHORTCUTS_MODAL', open: false });
        dispatch({ type: 'SET_SETTINGS_MODAL', open: false });
        return;
      }

      // Ctrl+Shift+S => Detach Audio
      if (e.ctrlKey && e.shiftKey && key === 's' && selectedClip && selectedClip.kind === 'video') {
        e.preventDefault();
        dispatch({ type: 'DETACH_AUDIO', clipId: selectedClip.id });
        showToast('Detached Audio (⌃⇧S)');
        return;
      }

      // ⌃M => Toggle Monitor Dim (-20 dB)
      if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === 'm') {
        e.preventDefault();
        const nextDim = !state.settings.monitorDimEnabled;
        dispatch({ type: 'UPDATE_SETTINGS', patch: { monitorDimEnabled: nextDim } });
        showToast(nextDim ? 'Monitor Dim -20 dB: ON (⌃M)' : 'Monitor Dim: OFF (⌃M)');
        return;
      }

      // ⇧H => Save Current Frame as Still PNG
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyH') {
        e.preventDefault();
        void exportSingleStillFrame(activeProject, state.assets, state.playhead, {
          format: 'png',
          filename: `${activeProject.name || 'Action'}_Still`,
        })
          .then(({ blob, filename }) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            showToast(`Saved Frame Still: ${filename} (⇧H)`);
          })
          .catch(() => {
            showToast('Failed to save still frame');
          });
        return;
      }

      // ⇧1 / ⇧2 / ⇧3 => Edit Insert Mode (All / Video Only / Audio Only)
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.code === 'Digit1') {
          e.preventDefault();
          dispatch({ type: 'SET_EDIT_INSERT_MODE', mode: 'all' });
          showToast('Edit Mode: All (Video + Audio) (⇧1)');
          return;
        }
        if (e.code === 'Digit2') {
          e.preventDefault();
          dispatch({ type: 'SET_EDIT_INSERT_MODE', mode: 'video-only' });
          showToast('Edit Mode: Video Only (⇧2)');
          return;
        }
        if (e.code === 'Digit3') {
          e.preventDefault();
          dispatch({ type: 'SET_EDIT_INSERT_MODE', mode: 'audio-only' });
          showToast('Edit Mode: Audio Only (⇧3)');
          return;
        }
      }

      // Match against active keymap preset + custom user bindings
      const effectiveMap = getEffectiveKeymap(
        state.settings.keymapPreset,
        state.settings.customKeybindings
      );
      const matchedCmd = matchShortcut(
        e,
        state.settings.keymapPreset,
        state.settings.customKeybindings
      );

      if (matchedCmd) {
        const badge = formatCombo(effectiveMap[matchedCmd] ?? '');
        switch (matchedCmd) {
          // Transport
          case 'play-pause':
            e.preventDefault();
            dispatch({ type: 'SET_PLAYING', isPlaying: !state.isPlaying });
            return;
          case 'shuttle-reverse':
            e.preventDefault();
            dispatch({ type: 'SHUTTLE', direction: 'j' });
            return;
          case 'shuttle-stop':
            e.preventDefault();
            dispatch({ type: 'SHUTTLE', direction: 'k' });
            return;
          case 'shuttle-forward':
            e.preventDefault();
            dispatch({ type: 'SHUTTLE', direction: 'l' });
            return;
          case 'toggle-loop':
            e.preventDefault();
            dispatch({ type: 'TOGGLE_LOOP' });
            return;
          case 'step-back': {
            e.preventDefault();
            const step = 1 / activeProject.fps;
            dispatch({ type: 'SET_PLAYHEAD', time: Math.max(0, state.playhead - step) });
            return;
          }
          case 'step-forward': {
            e.preventDefault();
            const step = 1 / activeProject.fps;
            dispatch({ type: 'SET_PLAYHEAD', time: state.playhead + step });
            return;
          }
          case 'step-back-10': {
            e.preventDefault();
            const step = 10 / activeProject.fps;
            dispatch({ type: 'SET_PLAYHEAD', time: Math.max(0, state.playhead - step) });
            return;
          }
          case 'step-forward-10': {
            e.preventDefault();
            const step = 10 / activeProject.fps;
            dispatch({ type: 'SET_PLAYHEAD', time: state.playhead + step });
            return;
          }
          case 'play-around':
            e.preventDefault();
            dispatch({ type: 'PLAY_AROUND_EDIT' });
            showToast(`Play Around Edit (${badge})`);
            return;
          case 'go-start':
            e.preventDefault();
            dispatch({ type: 'SET_PLAYHEAD', time: 0 });
            return;
          case 'go-end':
            e.preventDefault();
            dispatch({ type: 'SET_PLAYHEAD', time: getProjectDuration(activeProject) });
            return;

          // Tools
          case 'tool-select':
            dispatch({ type: 'SET_TOOL', tool: 'select' });
            return;
          case 'tool-trim':
            dispatch({ type: 'SET_TOOL', tool: 'trim' });
            return;
          case 'tool-position':
            dispatch({ type: 'SET_TOOL', tool: 'position' });
            return;
          case 'tool-range':
            dispatch({ type: 'SET_TOOL', tool: 'range' });
            return;
          case 'tool-blade':
            dispatch({ type: 'SET_TOOL', tool: 'blade' });
            return;
          case 'tool-zoom':
            dispatch({ type: 'SET_TOOL', tool: 'zoom' });
            return;
          case 'tool-hand':
            dispatch({ type: 'SET_TOOL', tool: 'hand' });
            return;

          // Editing
          case 'edit-connect':
            if (selectedAsset) {
              dispatch({ type: 'EDIT_CONNECT', assetId: selectedAsset.id });
              showToast(`Connected Clip (${badge})`);
            }
            return;
          case 'edit-insert':
            if (selectedAsset) {
              dispatch({ type: 'EDIT_INSERT', assetId: selectedAsset.id });
              showToast(`Inserted into Storyline (${badge})`);
            }
            return;
          case 'edit-append':
            if (selectedAsset) {
              dispatch({ type: 'EDIT_APPEND', assetId: selectedAsset.id });
              showToast(`Appended to Storyline (${badge})`);
            }
            return;
          case 'edit-overwrite':
            if (selectedAsset) {
              dispatch({ type: 'EDIT_OVERWRITE', assetId: selectedAsset.id });
              showToast(`Overwrote Storyline (${badge})`);
            }
            return;
          case 'blade-at-playhead':
            e.preventDefault();
            dispatch({ type: 'BLADE_AT', time: state.playhead });
            showToast(`Bladed Clip (${badge})`);
            return;
          case 'blade-all':
            e.preventDefault();
            dispatch({ type: 'BLADE_ALL', time: state.playhead });
            showToast(`Bladed All Tracks (${badge})`);
            return;
          case 'trim-start':
            e.preventDefault();
            dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'start' });
            showToast(`Trimmed Start to Playhead (${badge})`);
            return;
          case 'trim-end':
            e.preventDefault();
            dispatch({ type: 'TRIM_TO_PLAYHEAD', edge: 'end' });
            showToast(`Trimmed End to Playhead (${badge})`);
            return;
          case 'delete-ripple':
            e.preventDefault();
            if (state.timelineRange && state.timelineRange.end - state.timelineRange.start > 0.04) {
              dispatch({ type: 'DELETE_TIMELINE_RANGE' });
              showToast('Ripple Deleted Range');
            } else if (state.selectedClipIds.length > 0 || state.selectedTransitionId) {
              dispatch({ type: 'DELETE_SELECTED', replaceWithGap: false });
              showToast('Magnetic Ripple Delete');
            } else if (selectedAsset) {
              dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'rejected' });
            }
            return;
          case 'delete-gap':
            e.preventDefault();
            if (state.selectedClipIds.length > 0 || state.selectedTransitionId) {
              dispatch({ type: 'DELETE_SELECTED', replaceWithGap: true });
              showToast(`Replaced with Gap (${badge})`);
            }
            return;
          case 'toggle-disable':
            dispatch({ type: 'TOGGLE_DISABLE_SELECTED' });
            return;
          case 'add-transition':
            e.preventDefault();
            dispatch({ type: 'ADD_TRANSITION', transitionType: 'cross-dissolve' });
            showToast(`Added Cross Dissolve (${badge})`);
            return;
          case 'add-marker':
            dispatch({ type: 'ADD_MARKER' });
            showToast(`Added Marker (${badge})`);
            return;
          case 'copy-clip':
            e.preventDefault();
            dispatch({ type: 'COPY_CLIP' });
            showToast(`Copied Clip (${badge})`);
            return;
          case 'paste-clip':
            e.preventDefault();
            dispatch({ type: 'PASTE_CLIP' });
            showToast(`Pasted Clip (${badge})`);
            return;
          case 'paste-attributes':
            e.preventDefault();
            dispatch({ type: 'PASTE_ATTRIBUTES' });
            showToast(`Pasted Attributes (${badge})`);
            return;
          case 'undo':
            e.preventDefault();
            dispatch({ type: 'UNDO' });
            showToast(`Undo (${badge})`);
            return;
          case 'redo':
            e.preventDefault();
            dispatch({ type: 'REDO' });
            showToast(`Redo (${badge})`);
            return;
          case 'create-compound':
            if (state.selectedClipIds.length > 0) {
              e.preventDefault();
              dispatch({ type: 'CREATE_COMPOUND_CLIP' });
              showToast(`Created Compound Clip (${badge})`);
            }
            return;
          case 'break-compound':
            if (state.selectedClipIds[0]) {
              e.preventDefault();
              dispatch({ type: 'BREAK_APART_COMPOUND_CLIP', clipId: state.selectedClipIds[0] });
              showToast(`Broke Apart Compound Clip (${badge})`);
            }
            return;
          case 'freeze-frame':
            e.preventDefault();
            dispatch({ type: 'INSERT_FREEZE_FRAME', clipId: state.selectedClipIds[0] });
            showToast(`Inserted Freeze Frame (${badge})`);
            return;
          case 'toggle-snapping':
            dispatch({ type: 'TOGGLE_SNAPPING' });
            return;
          case 'toggle-skimming':
            dispatch({ type: 'TOGGLE_SKIMMING' });
            return;
          case 'toggle-solo':
            e.preventDefault();
            dispatch({ type: 'TOGGLE_SOLO' });
            return;

          // Navigation
          case 'prev-edit': {
            e.preventDefault();
            const cuts = activeProject.clips
              .filter((c) => c.lane === 0)
              .flatMap((c) => [c.startTime, c.startTime + c.duration])
              .filter((t) => t < state.playhead - 0.04)
              .sort((a, b) => b - a);
            dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] ?? 0 });
            return;
          }
          case 'next-edit': {
            e.preventDefault();
            const cuts = activeProject.clips
              .filter((c) => c.lane === 0)
              .flatMap((c) => [c.startTime, c.startTime + c.duration])
              .filter((t) => t > state.playhead + 0.04)
              .sort((a, b) => a - b);
            if (cuts[0] !== undefined) dispatch({ type: 'SET_PLAYHEAD', time: cuts[0] });
            return;
          }
          case 'prev-marker':
            e.preventDefault();
            dispatch({ type: 'JUMP_MARKER', direction: 'prev' });
            return;
          case 'next-marker':
            e.preventDefault();
            dispatch({ type: 'JUMP_MARKER', direction: 'next' });
            return;
          case 'zoom-in':
            e.preventDefault();
            dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom * 1.25 });
            return;
          case 'zoom-out':
            e.preventDefault();
            dispatch({ type: 'SET_ZOOM', zoom: state.timelineZoom / 1.25 });
            return;
          case 'zoom-fit': {
            e.preventDefault();
            const dur = Math.max(4, getProjectDuration(activeProject) + 2);
            dispatch({
              type: 'SET_ZOOM',
              zoom: Math.min(180, Math.max(14, (window.innerWidth - 120) / dur)),
            });
            showToast(`Zoom to Fit (${badge})`);
            return;
          }

          // Panels
          case 'toggle-inspector':
            e.preventDefault();
            dispatch({ type: 'TOGGLE_PANEL', panel: 'inspector' });
            return;
          case 'toggle-effects':
            e.preventDefault();
            dispatch({ type: 'TOGGLE_PANEL', panel: 'effects' });
            return;
          case 'toggle-scopes':
            e.preventDefault();
            dispatch({ type: 'TOGGLE_PANEL', panel: 'scopes' });
            return;
          case 'toggle-animation':
            if (state.selectedClipIds[0]) {
              e.preventDefault();
              dispatch({ type: 'TOGGLE_CLIP_ANIMATION', clipId: state.selectedClipIds[0] });
              showToast(`Toggled Video Animation (${badge})`);
            }
            return;
          case 'overlay-transform':
            dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'transform' });
            return;
          case 'overlay-crop':
            dispatch({ type: 'SET_VIEWER_OVERLAY', mode: 'crop' });
            return;
          case 'open-export':
            e.preventDefault();
            dispatch({ type: 'SET_SHARE_MODAL', open: true });
            return;
          case 'open-settings':
            e.preventDefault();
            dispatch({ type: 'SET_SETTINGS_MODAL', open: !state.showSettingsModal });
            return;
          case 'open-shortcuts':
            dispatch({ type: 'SET_SHORTCUTS_MODAL', open: !state.showShortcutsModal });
            return;

          // Audition / Browser
          case 'mark-in':
            if (selectedAsset) {
              const t =
                state.skimmerSource === 'browser' && state.skimmerAssetId === selectedAsset.id
                  ? state.skimmerTime
                  : 0;
              dispatch({ type: 'SET_ASSET_RANGE', assetId: selectedAsset.id, rangeIn: t });
            }
            return;
          case 'mark-out':
            if (selectedAsset) {
              const t =
                state.skimmerSource === 'browser' && state.skimmerAssetId === selectedAsset.id
                  ? state.skimmerTime
                  : selectedAsset.duration;
              dispatch({ type: 'SET_ASSET_RANGE', assetId: selectedAsset.id, rangeOut: t });
            }
            return;
          case 'rate-favorite':
            if (selectedAsset) {
              dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'favorite' });
              showToast(`Marked Favorite (${badge})`);
            }
            return;
          case 'rate-unrate':
            if (selectedAsset) {
              dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'none' });
            }
            return;
          case 'rate-reject':
            e.preventDefault();
            if (state.timelineRange && state.timelineRange.end - state.timelineRange.start > 0.04) {
              dispatch({ type: 'DELETE_TIMELINE_RANGE' });
              showToast('Ripple Deleted Range');
            } else if (state.selectedClipIds.length > 0 || state.selectedTransitionId) {
              dispatch({ type: 'DELETE_SELECTED', replaceWithGap: false });
              showToast('Magnetic Ripple Delete');
            } else if (selectedAsset) {
              dispatch({ type: 'RATE_ASSET', assetId: selectedAsset.id, rating: 'rejected' });
            }
            return;
        }
      }

      // Additional Pro NLE Shortcuts not overridden by preset
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        // `/` => Play Around Edit
        if (e.code === 'Slash' && !e.shiftKey) {
          e.preventDefault();
          dispatch({ type: 'PLAY_AROUND_EDIT' });
          showToast('Play Around Edit (/)');
          return;
        }

        // `,` / `.` => Nudge selected clips left/right (⇧ for 10×)
        if ((e.code === 'Comma' || e.code === 'Period') && state.selectedClipIds.length > 0) {
          e.preventDefault();
          const baseFrames = state.settings.nudgeFrames || 1;
          const step = e.shiftKey ? baseFrames * 10 : baseFrames;
          const frames = e.code === 'Comma' ? -step : step;
          dispatch({ type: 'NUDGE_CLIPS', frames });
          showToast(`Nudged ${frames > 0 ? `+${frames}` : frames}f`);
          return;
        }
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
