import React, { useState } from 'react';
import { CheckCircle2, CloudUpload, Download, Film, X } from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { exportTimelineVideo, getProjectDuration } from '../engine/exporter';
import { getSavedDriveToken, uploadVideoBlobToDrive } from '../engine/googleDrive';
import { formatTimecode } from '../utils/timecode';
import type { ExportSettings } from '../types/editor';

export const ShareModal: React.FC = () => {
  const { state, dispatch, activeProject } = useEditor();
  const [settings, setSettings] = useState<ExportSettings>({
    filename: activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Action_Master',
    width: 1280,
    height: 720,
    fps: 30,
    format: 'mp4',
    quality: 'high',
  });
  const [exporting, setExporting] = useState(false);
  const [doneResult, setDoneResult] = useState<{ url: string; blob: Blob; filename: string } | null>(null);
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [driveStatus, setDriveStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!state.showShareModal) return null;

  const duration = getProjectDuration(activeProject);
  const driveToken = getSavedDriveToken();

  const handleExport = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDriveStatus(null);
    setDoneResult(null);
    dispatch({ type: 'SET_PLAYING', isPlaying: false });
    dispatch({ type: 'SET_EXPORT_PROGRESS', progress: 0 });

    try {
      const result = await exportTimelineVideo(activeProject, state.assets, settings, (p) => {
        dispatch({ type: 'SET_EXPORT_PROGRESS', progress: p });
      });
      const url = URL.createObjectURL(result.blob);
      setDoneResult({ url, blob: result.blob, filename: result.filename });

      // Trigger download automatically
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
      setTimeout(() => dispatch({ type: 'SET_EXPORT_PROGRESS', progress: null }), 1200);
    }
  };

  const handleUploadToDrive = async () => {
    if (!doneResult || !driveToken) return;
    setUploadingDrive(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadVideoBlobToDrive(driveToken, doneResult.blob, doneResult.filename);
      setDriveStatus(`Uploaded "${uploaded.name}" to Google Drive / Action Video Projects`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Drive upload failed');
    } finally {
      setUploadingDrive(false);
    }
  };

  return (
    <div className="fcp-modal-backdrop" onClick={() => !exporting && dispatch({ type: 'SET_SHARE_MODAL', open: false })}>
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Export Master File"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Film size={16} color="var(--fcp-accent-blue)" />
            <span>Share — Export Master File</span>
          </div>
          <button
            className="fcp-icon-btn"
            aria-label="Close Export Dialog"
            disabled={exporting}
            onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: false })}
          >
            <X size={15} />
          </button>
        </div>

        <div className="fcp-modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: 10 }}>
            <span style={{ color: 'var(--fcp-text-secondary)', textAlign: 'right' }}>File Name</span>
            <input
              className="fcp-input"
              style={{ height: 30 }}
              value={settings.filename}
              disabled={exporting}
              onChange={(e) => setSettings({ ...settings, filename: e.target.value })}
            />

            <span style={{ color: 'var(--fcp-text-secondary)', textAlign: 'right' }}>Format</span>
            <select
              className="fcp-select"
              style={{ height: 30 }}
              value={settings.format}
              disabled={exporting}
              onChange={(e) => setSettings({ ...settings, format: e.target.value as 'mp4' | 'webm' })}
            >
              <option value="mp4">H.264 Video (.mp4 — WebCodecs)</option>
              <option value="webm">VP9 / WebM (.webm)</option>
            </select>

            <span style={{ color: 'var(--fcp-text-secondary)', textAlign: 'right' }}>Resolution</span>
            <select
              className="fcp-select"
              style={{ height: 30 }}
              value={`${settings.width}x${settings.height}`}
              disabled={exporting}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                setSettings({ ...settings, width: w, height: h });
              }}
            >
              <option value="1920x1080">1920 × 1080 (Full HD 1080p)</option>
              <option value="1280x720">1280 × 720 (HD 720p — Fast)</option>
              <option value="854x480">854 × 480 (Proxy 480p)</option>
            </select>

            <span style={{ color: 'var(--fcp-text-secondary)', textAlign: 'right' }}>Quality</span>
            <select
              className="fcp-select"
              style={{ height: 30 }}
              value={settings.quality}
              disabled={exporting}
              onChange={(e) => setSettings({ ...settings, quality: e.target.value as 'high' | 'medium' })}
            >
              <option value="high">Master Quality (8 Mbps)</option>
              <option value="medium">Web Optimized (3.5 Mbps)</option>
            </select>

            <span style={{ color: 'var(--fcp-text-secondary)', textAlign: 'right' }}>Duration</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              {formatTimecode(duration, settings.fps)} ({settings.fps} fps)
            </span>
          </div>

          {state.exportProgress !== null && (
            <div style={{ marginTop: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 11 }}>
                <span>Rendering timeline frames...</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{Math.round(state.exportProgress * 100)}%</span>
              </div>
              <div style={{ height: 8, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.round(state.exportProgress * 100)}%`,
                    height: '100%',
                    background: 'var(--fcp-accent-blue)',
                    transition: 'width 0.1s linear',
                  }}
                />
              </div>
            </div>
          )}

          {doneResult && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 14,
                background: 'rgba(109, 213, 140, 0.14)',
                border: '1px solid rgba(109, 213, 140, 0.35)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#6dd58c' }}>
                  <CheckCircle2 size={16} />
                  <span>Export complete: {doneResult.filename}</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {driveToken && (
                    <button
                      className="fcp-icon-btn active"
                      disabled={uploadingDrive}
                      onClick={handleUploadToDrive}
                    >
                      <CloudUpload size={12} /> {uploadingDrive ? 'Uploading...' : 'Save to Drive'}
                    </button>
                  )}
                  <a
                    href={doneResult.url}
                    download={doneResult.filename}
                    className="fcp-icon-btn primary"
                    style={{ textDecoration: 'none' }}
                  >
                    <Download size={12} /> Save Again
                  </a>
                </div>
              </div>
              {driveStatus && (
                <div style={{ fontSize: 11, color: '#a8c7fa' }}>{driveStatus}</div>
              )}
            </div>
          )}

          {errorMsg && (
            <div style={{ color: '#ff6b6b', fontSize: 11.5 }}>{errorMsg}</div>
          )}
        </div>

        <div className="fcp-modal-footer">
          <button
            className="fcp-icon-btn"
            disabled={exporting}
            onClick={() => dispatch({ type: 'SET_SHARE_MODAL', open: false })}
          >
            Cancel
          </button>
          <button className="fcp-icon-btn primary" disabled={exporting} onClick={handleExport}>
            <Download size={13} />
            <span>{exporting ? 'Exporting...' : 'Export Master File'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
