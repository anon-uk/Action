import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  FolderOpen,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import { useEditor } from '../store/editorStore';
import {
  downloadDriveMediaAsFile,
  getDriveUserInfo,
  getLinkedDriveFileId,
  getLocalSnapshots,
  getSavedClientId,
  getSavedDriveToken,
  isRunningInChromeExtension,
  listDriveMediaFiles,
  listDriveProjects,
  loadProjectFromDrive,
  saveLocalSnapshot,
  saveProjectToDrive,
  setSavedClientId,
  setSavedDriveToken,
  signInWithGoogleDrive,
  type ActionProjectSnapshot,
  type DriveProjectFile,
  type DriveUserInfo,
} from '../engine/googleDrive';
import { importLocalFile } from '../utils/demoMedia';

interface DriveSyncModalProps {
  open: boolean;
  onClose: () => void;
}

export const DriveSyncModal: React.FC<DriveSyncModalProps> = ({ open, onClose }) => {
  const { state, dispatch, activeProject } = useEditor();
  const [clientId, setClientId] = useState<string>(() => getSavedClientId());
  const [token, setToken] = useState<string>(() => getSavedDriveToken());
  const [userInfo, setUserInfo] = useState<DriveUserInfo | null>(null);
  const [connected, setConnected] = useState<boolean>(false);
  const [driveProjects, setDriveProjects] = useState<DriveProjectFile[]>([]);
  const [driveMedia, setDriveMedia] = useState<DriveProjectFile[]>([]);
  const [localSnapshots, setLocalSnapshots] = useState<ActionProjectSnapshot[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isExt = isRunningInChromeExtension();

  const refreshDrive = async (activeToken: string) => {
    setBusy(true);
    setError(null);
    try {
      const [user, projs, media] = await Promise.all([
        getDriveUserInfo(activeToken),
        listDriveProjects(activeToken),
        listDriveMediaFiles(activeToken),
      ]);
      setUserInfo(user);
      setDriveProjects(projs);
      setDriveMedia(media);
      setConnected(true);
      setSavedDriveToken(activeToken);
      setStatus(`Connected as ${user.displayName}`);
    } catch (e) {
      setConnected(false);
      setUserInfo(null);
      setError(e instanceof Error ? e.message : 'Failed to connect to Google Drive');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open) {
      setLocalSnapshots(getLocalSnapshots());
      setError(null);
      const saved = getSavedDriveToken();
      if (saved && !connected) {
        setToken(saved);
        refreshDrive(saved);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const buildSnapshot = (): ActionProjectSnapshot => ({
    version: 1,
    savedAt: new Date().toISOString(),
    project: activeProject,
    assetMetadata: state.assets.map(({ srcUrl: _omit, ...rest }) => rest),
  });

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    setSavedClientId(clientId);
    try {
      const newToken = await signInWithGoogleDrive(clientId);
      setToken(newToken);
      await refreshDrive(newToken);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Google Drive sign-in failed');
    }
  };

  const handleSignOut = () => {
    setSavedDriveToken('');
    setToken('');
    setConnected(false);
    setUserInfo(null);
    setDriveProjects([]);
    setDriveMedia([]);
    setStatus('Signed out of Google Drive');
  };

  const handleSaveToDrive = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const isUpdate = Boolean(getLinkedDriveFileId(activeProject.id));
      const saved = await saveProjectToDrive(token, buildSnapshot());
      setStatus(
        isUpdate
          ? `Updated "${saved.name}" in Google Drive`
          : `Saved "${saved.name}" to Google Drive / Action Video Projects`
      );
      await refreshDrive(token);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save to Drive');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFromDrive = async (fileId: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const snap = await loadProjectFromDrive(token, fileId);
      dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: snap.project });
      setStatus(`Loaded "${snap.project.name}" from Google Drive`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load from Drive');
    } finally {
      setBusy(false);
    }
  };

  const handleImportDriveMedia = async (file: DriveProjectFile) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const localFile = await downloadDriveMediaAsFile(token, file);
      const asset = await importLocalFile(localFile, state.activeEventId);
      dispatch({ type: 'ADD_ASSETS', assets: [asset] });
      setStatus(`Imported "${file.name}" from Google Drive into Browser`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import media from Drive');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLocalSnapshot = () => {
    const updated = saveLocalSnapshot(buildSnapshot());
    setLocalSnapshots(updated);
    setStatus(`Saved snapshot of "${activeProject.name}" locally`);
  };

  const handleDownloadProjectFile = () => {
    const blob = new Blob([JSON.stringify(buildSnapshot(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Action'}.actionproj.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fcp-modal-backdrop" onClick={onClose}>
      <div className="fcp-modal" style={{ width: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Cloud size={18} color="var(--md-sys-color-primary)" />
            <span>Google Drive Cloud Sync</span>
          </div>
          <button className="fcp-icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="fcp-modal-body">
          {/* Google Drive Account Card */}
          <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
            <div className="fcp-insp-section-header">
              <span>Google Drive Account</span>
              {connected && userInfo ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#6dd58c', fontSize: 11 }}>
                    <CheckCircle2 size={13} /> {userInfo.displayName}
                    {userInfo.emailAddress ? ` (${userInfo.emailAddress})` : ''}
                  </span>
                  <button className="fcp-icon-btn" style={{ height: 24, fontSize: 10 }} onClick={handleSignOut}>
                    <LogOut size={11} /> Sign Out
                  </button>
                </div>
              ) : (
                <span style={{ fontSize: 10, color: 'var(--fcp-text-muted)' }}>
                  {isExt ? 'Chrome Extension Mode' : 'Web OAuth 2.0'}
                </span>
              )}
            </div>

            {!connected ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="fcp-input"
                    style={{ flex: 1, height: 32 }}
                    placeholder="Google OAuth 2.0 Client ID (xxxxx.apps.googleusercontent.com)"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  />
                  <button
                    className="fcp-icon-btn primary"
                    style={{ height: 32 }}
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                  >
                    <LogIn size={13} /> Sign in with Google
                  </button>
                </div>

                <details style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)' }}>
                  <summary style={{ cursor: 'pointer', padding: '2px 0' }}>
                    Advanced: Connect with a direct OAuth Access Token
                  </summary>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <input
                      className="fcp-input"
                      style={{ flex: 1, height: 28 }}
                      type="password"
                      placeholder="Paste temporary Google OAuth 2.0 Access Token (drive.file)..."
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                    />
                    <button
                      className="fcp-icon-btn active"
                      style={{ height: 28 }}
                      disabled={!token || busy}
                      onClick={() => refreshDrive(token)}
                    >
                      Connect
                    </button>
                  </div>
                </details>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button className="fcp-icon-btn primary" disabled={busy} onClick={handleSaveToDrive}>
                  <CloudUpload size={13} />{' '}
                  {getLinkedDriveFileId(activeProject.id) ? 'Update Project in Drive' : 'Save Project to Drive'}
                </button>
                <button className="fcp-icon-btn" disabled={busy} onClick={() => refreshDrive(token)}>
                  <RefreshCw size={12} /> Refresh Drive Files
                </button>
              </div>
            )}
          </div>

          {/* Cloud Projects & Media Lists when Connected */}
          {connected && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                <div className="fcp-insp-section-header">
                  <span>Drive Projects ({driveProjects.length})</span>
                </div>
                <div style={{ maxHeight: 148, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {driveProjects.length === 0 ? (
                    <span style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>
                      No .actionproj.json files yet.
                    </span>
                  ) : (
                    driveProjects.map((f) => (
                      <button
                        key={f.id}
                        className="fcp-tree-item"
                        onClick={() => handleLoadFromDrive(f.id)}
                      >
                        <FolderOpen size={12} color="var(--md-sys-color-primary)" />
                        <span>{f.name}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
                <div className="fcp-insp-section-header">
                  <span>Import Drive Media ({driveMedia.length})</span>
                </div>
                <div style={{ maxHeight: 148, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {driveMedia.length === 0 ? (
                    <span style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>
                      No video/audio/image files found.
                    </span>
                  ) : (
                    driveMedia.map((f) => (
                      <button
                        key={f.id}
                        className="fcp-tree-item"
                        onClick={() => handleImportDriveMedia(f)}
                      >
                        <CloudDownload size={12} color="#6dd58c" />
                        <span>{f.name}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Instant Offline / Local Project Snapshots */}
          <div className="fcp-insp-section" style={{ marginBottom: 0 }}>
            <div className="fcp-insp-section-header">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <HardDrive size={13} /> Instant Snapshots & Portable Project
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="fcp-icon-btn active" onClick={handleSaveLocalSnapshot}>
                  Save Snapshot
                </button>
                <button className="fcp-icon-btn" onClick={handleDownloadProjectFile}>
                  Export
                </button>
                <label className="fcp-icon-btn" style={{ cursor: 'pointer' }}>
                  Import
                  <input
                    type="file"
                    accept=".json,.actionproj.json"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const parsed = JSON.parse(await file.text()) as ActionProjectSnapshot;
                        if (parsed?.project?.clips) {
                          dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: parsed.project });
                          setStatus(`Imported "${parsed.project.name}"`);
                          onClose();
                        }
                      } catch {
                        setError('Invalid .actionproj.json file');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
            {localSnapshots.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)' }}>
                Save a snapshot here to restore your Magnetic Timeline instantly across sessions.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
                {localSnapshots.map((s) => (
                  <button
                    key={s.project.id + s.savedAt}
                    className="fcp-tree-item"
                    onClick={() => {
                      dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: s.project });
                      setStatus(`Restored "${s.project.name}"`);
                      onClose();
                    }}
                  >
                    <FolderOpen size={12} color="#f7c948" />
                    <span style={{ flex: 1 }}>{s.project.name}</span>
                    <span style={{ fontSize: 9.5, color: 'var(--fcp-text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {new Date(s.savedAt).toLocaleTimeString()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {status && (
            <div style={{ color: '#6dd58c', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} /> {status}
            </div>
          )}
          {error && <div style={{ color: '#ff6b6b', fontSize: 11.5 }}>{error}</div>}
        </div>

        <div className="fcp-modal-footer">
          <button className="fcp-icon-btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
