import type { FcpProject, MediaAsset } from '../types/editor';

export interface DriveProjectFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  mimeType?: string;
}

export interface DriveUserInfo {
  displayName: string;
  emailAddress: string;
}

export interface ActionProjectSnapshot {
  version: 1;
  savedAt: string;
  project: FcpProject;
  assetMetadata: Omit<MediaAsset, 'srcUrl'>[];
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file';
const LOCAL_SNAPSHOT_KEY = 'action_cloud_project_snapshots_v1';
const DRIVE_TOKEN_KEY = 'action_gdrive_token';
const DRIVE_CLIENT_ID_KEY = 'action_gdrive_client_id';
const DRIVE_FILE_MAP_KEY = 'action_gdrive_project_file_ids_v1';

export function getSavedDriveToken(): string {
  try {
    return localStorage.getItem(DRIVE_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedDriveToken(token: string): void {
  try {
    if (token) localStorage.setItem(DRIVE_TOKEN_KEY, token);
    else localStorage.removeItem(DRIVE_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getSavedClientId(): string {
  try {
    return localStorage.getItem(DRIVE_CLIENT_ID_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedClientId(clientId: string): void {
  try {
    if (clientId.trim()) localStorage.setItem(DRIVE_CLIENT_ID_KEY, clientId.trim());
    else localStorage.removeItem(DRIVE_CLIENT_ID_KEY);
  } catch {
    // ignore
  }
}

function getProjectDriveFileMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DRIVE_FILE_MAP_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function getLinkedDriveFileId(projectId: string): string | undefined {
  return getProjectDriveFileMap()[projectId];
}

export function setLinkedDriveFileId(projectId: string, fileId: string): void {
  try {
    const map = getProjectDriveFileMap();
    map[projectId] = fileId;
    localStorage.setItem(DRIVE_FILE_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function isRunningInChromeExtension(): boolean {
  const g = globalThis as unknown as { chrome?: { runtime?: { id?: string } } };
  return Boolean(g.chrome?.runtime?.id);
}

/**
 * Signs in with Google OAuth 2.0:
 * - In a Chrome Extension: requests optional `identity` + Drive host permissions synchronously on user gesture,
 *   then uses `chrome.identity.launchWebAuthFlow` (when Client ID is provided) or `chrome.identity.getAuthToken`.
 * - In the Web App: opens a clean Google OAuth 2.0 popup window using the provided Web OAuth Client ID
 *   and extracts the returned `access_token` from the redirect hash.
 */
export async function signInWithGoogleDrive(clientId?: string): Promise<string> {
  const g = globalThis as unknown as {
    chrome?: {
      permissions?: {
        request: (perms: { permissions?: string[]; origins?: string[] }) => Promise<boolean>;
      };
      identity?: {
        getRedirectURL: (path?: string) => string;
        launchWebAuthFlow: (
          details: { url: string; interactive: boolean },
          cb: (redirectUrl?: string) => void
        ) => void;
        getAuthToken: (
          opts: { interactive: boolean },
          cb: (token?: string) => void
        ) => void;
      };
    };
  };

  if (g.chrome?.permissions?.request) {
    // Must be called synchronously on user gesture before any await
    const granted = await g.chrome.permissions.request({
      permissions: ['identity'],
      origins: [
        'https://www.googleapis.com/*',
        'https://www.googleapis.com/upload/drive/*',
      ],
    });
    if (!granted) {
      throw new Error('Google Drive permission was declined.');
    }

    if (clientId?.trim() && g.chrome.identity?.launchWebAuthFlow && g.chrome.identity?.getRedirectURL) {
      const redirectUri = g.chrome.identity.getRedirectURL();
      const authUrl =
        `https://accounts.google.com/o/oauth2/v2/auth` +
        `?client_id=${encodeURIComponent(clientId.trim())}` +
        `&response_type=token` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&scope=${encodeURIComponent(DRIVE_SCOPES)}`;

      const finalUrl = await new Promise<string | undefined>((resolve) => {
        g.chrome!.identity!.launchWebAuthFlow({ url: authUrl, interactive: true }, resolve);
      });
      if (!finalUrl) throw new Error('Google sign-in was cancelled.');
      const hashParams = new URLSearchParams(finalUrl.split('#')[1] || '');
      const token = hashParams.get('access_token');
      if (!token) throw new Error('No access token returned by Google.');
      return token;
    }

    if (g.chrome.identity?.getAuthToken) {
      const token = await new Promise<string | undefined>((resolve) => {
        g.chrome!.identity!.getAuthToken({ interactive: true }, resolve);
      });
      if (token) return token;
    }
    throw new Error('Provide a Google OAuth Client ID to sign in via Chrome Extension.');
  }

  // Standard Web App OAuth 2.0 popup flow
  if (!clientId?.trim()) {
    throw new Error('Enter your Google Cloud OAuth 2.0 Client ID first (or use Advanced Access Token below).');
  }

  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  const stateNonce = Math.random().toString(36).slice(2);
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth` +
    `?client_id=${encodeURIComponent(clientId.trim())}` +
    `&response_type=token` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(DRIVE_SCOPES)}` +
    `&state=${encodeURIComponent(stateNonce)}` +
    `&prompt=consent`;

  const popup = window.open(authUrl, 'action_gdrive_oauth', 'width=520,height=640');
  if (!popup) {
    throw new Error('Popup blocked by browser. Allow popups for this site and try again.');
  }

  return await new Promise<string>((resolve, reject) => {
    const timer = window.setInterval(() => {
      try {
        if (popup.closed) {
          window.clearInterval(timer);
          reject(new Error('Google sign-in popup was closed.'));
          return;
        }
        if (popup.location.origin === window.location.origin && popup.location.hash) {
          const params = new URLSearchParams(popup.location.hash.slice(1));
          const token = params.get('access_token');
          const err = params.get('error');
          window.clearInterval(timer);
          popup.close();
          if (token) resolve(token);
          else reject(new Error(err || 'Google OAuth failed.'));
        }
      } catch {
        // Cross-origin while user is on accounts.google.com — keep polling
      }
    }, 250);
  });
}

async function driveFetch(token: string, url: string, init?: RequestInit): Promise<Response> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  if (!resp.ok) {
    if (resp.status === 401) {
      throw new Error('Google Drive session expired (401). Please sign in again.');
    }
    const errText = await resp.text().catch(() => resp.statusText);
    throw new Error(`Google Drive API (${resp.status}): ${errText.slice(0, 140)}`);
  }
  return resp;
}

export async function getDriveUserInfo(token: string): Promise<DriveUserInfo> {
  const res = await driveFetch(token, `${DRIVE_API}/about?fields=user(displayName,emailAddress)`);
  const data = (await res.json()) as { user?: DriveUserInfo };
  return data.user || { displayName: 'Google Drive User', emailAddress: '' };
}

export async function ensureActionDriveFolder(token: string): Promise<string> {
  const q = encodeURIComponent(
    "name = 'Action Video Projects' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
  );
  const res = await driveFetch(token, `${DRIVE_API}/files?q=${q}&fields=files(id,name)`);
  const data = (await res.json()) as { files?: { id: string }[] };
  if (data.files && data.files.length > 0) return data.files[0].id;

  const createRes = await driveFetch(token, `${DRIVE_API}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Action Video Projects',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listDriveProjects(token: string): Promise<DriveProjectFile[]> {
  const q = encodeURIComponent("name contains '.actionproj.json' and trashed = false");
  const res = await driveFetch(
    token,
    `${DRIVE_API}/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)`
  );
  const data = (await res.json()) as { files?: DriveProjectFile[] };
  return data.files || [];
}

/**
 * Saves or updates-in-place (PATCH) a `.actionproj.json` project file in Google Drive.
 */
export async function saveProjectToDrive(
  token: string,
  snapshot: ActionProjectSnapshot
): Promise<DriveProjectFile> {
  const existingFileId = getLinkedDriveFileId(snapshot.project.id);
  const folderId = existingFileId ? undefined : await ensureActionDriveFolder(token);
  const filename = `${snapshot.project.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Untitled'}.actionproj.json`;

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/json',
    ...(folderId ? { parents: [folderId] } : {}),
  };

  const boundary = 'action_drive_boundary_314159';
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json',
    '',
    JSON.stringify(snapshot, null, 2),
    `--${boundary}--`,
  ].join('\r\n');

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,name,modifiedTime`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime`;

  const res = await driveFetch(token, url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const saved = (await res.json()) as DriveProjectFile;
  if (saved.id) setLinkedDriveFileId(snapshot.project.id, saved.id);
  return saved;
}

/**
 * Uploads an exported MP4/WebM master video directly into Google Drive / Action Video Projects!
 */
export async function uploadVideoBlobToDrive(
  token: string,
  blob: Blob,
  filename: string
): Promise<DriveProjectFile> {
  const folderId = await ensureActionDriveFolder(token);
  const metadata = {
    name: filename,
    mimeType: blob.type || 'video/mp4',
    parents: [folderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, filename);

  const res = await driveFetch(
    token,
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
    {
      method: 'POST',
      body: form,
    }
  );
  return (await res.json()) as DriveProjectFile;
}

export async function loadProjectFromDrive(
  token: string,
  fileId: string
): Promise<ActionProjectSnapshot> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${fileId}?alt=media`);
  const snap = (await res.json()) as ActionProjectSnapshot;
  if (snap?.project?.id) setLinkedDriveFileId(snap.project.id, fileId);
  return snap;
}

export async function listDriveMediaFiles(token: string): Promise<DriveProjectFile[]> {
  const q = encodeURIComponent(
    "(mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/') and trashed = false"
  );
  const res = await driveFetch(
    token,
    `${DRIVE_API}/files?q=${q}&pageSize=30&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size,mimeType)`
  );
  const data = (await res.json()) as { files?: DriveProjectFile[] };
  return data.files || [];
}

export async function downloadDriveMediaAsFile(
  token: string,
  file: DriveProjectFile
): Promise<File> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${file.id}?alt=media`);
  const blob = await res.blob();
  return new File([blob], file.name, { type: file.mimeType || blob.type });
}

/* Local Cloud-Style Snapshot Helpers */
export function getLocalSnapshots(): ActionProjectSnapshot[] {
  try {
    const raw = localStorage.getItem(LOCAL_SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as ActionProjectSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalSnapshot(snapshot: ActionProjectSnapshot): ActionProjectSnapshot[] {
  const list = getLocalSnapshots().filter((s) => s.project.id !== snapshot.project.id);
  const next = [snapshot, ...list].slice(0, 12);
  try {
    localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}
