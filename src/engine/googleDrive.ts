import type { FcpProject, MediaAsset } from '../types/editor';

export interface DriveProjectFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

export interface ActionProjectSnapshot {
  version: 1;
  savedAt: string;
  project: FcpProject;
  assetMetadata: Omit<MediaAsset, 'srcUrl'>[];
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const LOCAL_SNAPSHOT_KEY = 'action_cloud_project_snapshots_v1';

/**
 * Authenticates via Chrome Extension `chrome.identity.getAuthToken` when running
 * as a Chrome Extension, or accepts a Google OAuth 2.0 access token / GIS token
 * in the web app.
 */
export async function getChromeExtensionDriveToken(): Promise<string | null> {
  const g = globalThis as unknown as {
    chrome?: {
      permissions?: {
        request: (perms: { permissions?: string[]; origins?: string[] }) => Promise<boolean>;
      };
      identity?: {
        getAuthToken: (
          opts: { interactive: boolean },
          cb: (token?: string) => void
        ) => void;
      };
    };
  };

  if (!g.chrome?.permissions?.request) return null;

  try {
    // Must be called synchronously on user gesture before any await
    const granted = await g.chrome.permissions.request({
      permissions: ['identity'],
      origins: [
        'https://www.googleapis.com/*',
        'https://www.googleapis.com/upload/drive/*',
      ],
    });
    if (!granted || !g.chrome.identity?.getAuthToken) return null;

    return await new Promise((resolve) => {
      g.chrome!.identity!.getAuthToken({ interactive: true }, (token) => {
        resolve(token || null);
      });
    });
  } catch {
    return null;
  }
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
    const errText = await resp.text().catch(() => resp.statusText);
    throw new Error(`Google Drive API (${resp.status}): ${errText.slice(0, 140)}`);
  }
  return resp;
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

export async function saveProjectToDrive(
  token: string,
  snapshot: ActionProjectSnapshot,
  existingFileId?: string
): Promise<DriveProjectFile> {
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
  return (await res.json()) as DriveProjectFile;
}

export async function loadProjectFromDrive(
  token: string,
  fileId: string
): Promise<ActionProjectSnapshot> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${fileId}?alt=media`);
  return (await res.json()) as ActionProjectSnapshot;
}

export async function listDriveMediaFiles(token: string): Promise<DriveProjectFile[]> {
  const q = encodeURIComponent(
    "(mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/') and trashed = false"
  );
  const res = await driveFetch(
    token,
    `${DRIVE_API}/files?q=${q}&pageSize=24&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)`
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
  return new File([blob], file.name, { type: blob.type });
}

/* Local Cloud-Style Snapshot Helpers (instant save/restore without OAuth setup) */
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
  const next = [snapshot, ...list].slice(0, 10);
  try {
    localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}
