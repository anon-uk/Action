import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  FolderOpen,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  Settings2,
  Upload,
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
  const [showOAuthConfig, setShowOAuthConfig] = useState(false);
  const [userInfo, setUserInfo] = useState<DriveUserInfo | null>(null);
  const [connected, setConnected] = useState<boolean>(false);
  const [driveProjects, setDriveProjects] = useState<DriveProjectFile[]>([]);
  const [driveMedia, setDriveMedia] = useState<DriveProjectFile[]>([]);
  const [localSnapshots, setLocalSnapshots] = useState<ActionProjectSnapshot[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setError(e instanceof Error ? e.message : 'Unable to connect to Google Drive');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open) {
      setLocalSnapshots(getLocalSnapshots());
      setError(null);
      setStatus(null);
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
      const msg = e instanceof Error ? e.message : 'Google Drive sign-in failed';
      if (msg.toLowerCase().includes('client id')) {
        setShowOAuthConfig(true);
      }
      setError(msg);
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
          : `Saved "${saved.name}" to Action Video Projects`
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
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load project');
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
      setStatus(`Imported "${file.name}" into Browser`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import media');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLocalSnapshot = () => {
    const updated = saveLocalSnapshot(buildSnapshot());
    setLocalSnapshots(updated);
    setStatus(`Saved snapshot of "${activeProject.name}"`);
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
      <div
        className="fcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Cloud and Project Sync"
        style={{ width: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fcp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Cloud size={17} color="var(--md-sys-color-primary)" />
            <span>Cloud & Project Sync</span>
          </div>
          <button className="fcp-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="fcp-modal-body" style={{ gap: 14 }}>
          {/* Clean Google Drive Card — zero cluttered text boxes by default */}
          <div className="fcp-insp-section" style={{ marginBottom: 0, padding: 16 }}>
            {!connected ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 3 }}>Google Drive</div>
                  <div style={{ fontSize: 11.5, color: 'var(--fcp-text-secondary)', lineHeight: 1.45 }}>
                    Save projects to your Drive and import cloud media directly into your timeline.
                  </div>
                </div>
                <button
                  className="fcp-icon-btn primary"
                  style={{ height: 34, flexShrink: 0 }}
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                >
                  <LogIn size={13} />
                  <span>{busy ? 'Connecting...' : 'Sign in with Google'}</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CheckCircle2 size={15} color="#6dd58c" />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{userInfo?.displayName || 'Google Drive'}</div>
                      {userInfo?.emailAddress && (
                        <div style={{ fontSize: 10.5, color: 'var(--fcp-text-muted)' }}>{userInfo.emailAddress}</div>
                      )}
                    </div>
                  </div>
                  <button className="fcp-icon-btn" style={{ height: 26, fontSize: 11 }} onClick={handleSignOut}>
                    <LogOut size={12} /> Sign Out
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="fcp-icon-btn primary" disabled={busy} onClick={handleSaveToDrive}>
                    <CloudUpload size={13} />{' '}
                    {getLinkedDriveFileId(activeProject.id) ? 'Update in Drive' : 'Save Project to Drive'}
                  </button>
                  <button className="fcp-icon-btn" disabled={busy} onClick={() => refreshDrive(token)}>
                    <RefreshCw size={12} /> Refresh
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 4 }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--fcp-text-muted)', marginBottom: 6 }}>
                      DRIVE PROJECTS ({driveProjects.length})
                    </div>
                    <div style={{ maxHeight: 130, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {driveProjects.length === 0 ? (
                        <span style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>No saved projects yet.</span>
                      ) : (
                        driveProjects.map((f) => (
                          <button key={f.id} className="fcp-tree-item" onClick={() => handleLoadFromDrive(f.id)}>
                            <FolderOpen size={12} color="var(--md-sys-color-primary)" />
                            <span>{f.name}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--fcp-text-muted)', marginBottom: 6 }}>
                      DRIVE MEDIA ({driveMedia.length})
                    </div>
                    <div style={{ maxHeight: 130, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {driveMedia.length === 0 ? (
                        <span style={{ color: 'var(--fcp-text-muted)', fontSize: 11 }}>No media files found.</span>
                      ) : (
                        driveMedia.map((f) => (
                          <button key={f.id} className="fcp-tree-item" onClick={() => handleImportDriveMedia(f)}>
                            <CloudDownload size={12} color="#6dd58c" />
                            <span>{f.name}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Hidden-by-default OAuth config (only shown when developer clicks Configure) */}
            {showOAuthConfig && !connected && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: '1px solid var(--md-sys-color-outline-variant)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 10.5, color: 'var(--fcp-text-secondary)' }}>
                  Self-hosted OAuth Configuration (saved locally):
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="fcp-input"
                    style={{ flex: 1, height: 28 }}
                    placeholder="Google Cloud OAuth Client ID..."
                    value={clientId}
                    onChange={(e) => {
                      setClientId(e.target.value);
                      setSavedClientId(e.target.value);
                    }}
                  />
                  <button className="fcp-icon-btn active" style={{ height: 28 }} onClick={handleGoogleSignIn}>
                    Continue
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Local Project Snapshots & Portable File */}
          <div className="fcp-insp-section" style={{ marginBottom: 0, padding: 14 }}>
            <div className="fcp-insp-section-header" style={{ marginBottom: 10 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <HardDrive size={13} /> Local Backups
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="fcp-icon-btn active" style={{ height: 26 }} onClick={handleSaveLocalSnapshot}>
                  Save Snapshot
                </button>
                <button className="fcp-icon-btn" style={{ height: 26 }} onClick={handleDownloadProjectFile}>
                  <Download size={12} /> Export File
                </button>
                <label className="fcp-icon-btn" style={{ height: 26, cursor: 'pointer' }}>
                  <Upload size={12} /> Open File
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
                          onClose();
                        }
                      } catch {
                        setError('Invalid project file');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {localSnapshots.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--fcp-text-muted)' }}>
                Your timeline auto-saves in this browser. Save named snapshots or export a portable project file anytime.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 110, overflowY: 'auto' }}>
                {localSnapshots.map((s) => (
                  <button
                    key={s.project.id + s.savedAt}
                    className="fcp-tree-item"
                    onClick={() => {
                      dispatch({ type: 'LOAD_PROJECT_SNAPSHOT', project: s.project });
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
          {!connected && (
            <button
              className="fcp-icon-btn"
              style={{ marginRight: 'auto', fontSize: 11, color: 'var(--fcp-text-muted)' }}
              onClick={() => setShowOAuthConfig((v) => !v)}
            >
              <Settings2 size={12} /> {showOAuthConfig ? 'Hide OAuth Setup' : 'OAuth Setup'}
            </button>
          )}
          <button className="fcp-icon-btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
