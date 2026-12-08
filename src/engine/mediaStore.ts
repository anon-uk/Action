/**
 * Persistent local media & project snapshot store.
 *
 * Uses an OPFS + IndexedDB split storage architecture:
 * - Raw media blobs are stored in the Origin Private File System (OPFS) under
 *   `action-media/` when available, keeping IndexedDB lean and fast.
 * - Lightweight media metadata is stored in IndexedDB (`action_media_db_v1`),
 *   with automatic transparent fallback to storing/loading raw blobs directly
 *   in IndexedDB so existing saved blobs continue to load seamlessly.
 * - A 50 MB proactive quota headroom guard prevents exhausting browser storage.
 * - Versioned project snapshots are stored in a 12-entry ring buffer in
 *   IndexedDB (`action_snapshots_db_v1`).
 */

const MEDIA_DB_NAME = 'action_media_db_v1';
const MEDIA_STORE_NAME = 'blobs';
const MEDIA_DB_VERSION = 1;

const SNAPSHOT_DB_NAME = 'action_snapshots_db_v1';
const SNAPSHOT_STORE_NAME = 'snapshots';
const SNAPSHOT_DB_VERSION = 1;
const MAX_VERSIONED_SNAPSHOTS = 12;

const OPFS_MEDIA_DIR = 'action-media';

/** Minimum free storage headroom (50 MB) preserved before writing new media or snapshots. */
export const STORAGE_QUOTA_HEADROOM_BYTES = 50 * 1024 * 1024;

interface StoredMediaRecord {
  id: string;
  /** Present when stored in IndexedDB (legacy or fallback); omitted when binary lives in OPFS. */
  blob?: Blob;
  name: string;
  type: string;
  size: number;
  savedAt: number;
  storage?: 'opfs' | 'indexeddb';
  opfsFileName?: string;
}

export interface StorageQuotaInfo {
  usedBytes: number;
  quotaBytes: number;
  mediaCount: number;
  mediaBytes: number;
  localStorageBytes: number;
  backend: 'opfs' | 'indexeddb';
}

export interface VersionedSnapshot<T = unknown> {
  id: string;
  label: string;
  savedAt: number;
  sizeBytes: number;
  project: T;
}

let opfsSupportedCache: boolean | null = null;

function toOpfsFileName(assetId: string): string {
  return `${encodeURIComponent(assetId)}.bin`;
}

function fromOpfsFileName(fileName: string): string {
  const base = fileName.endsWith('.bin') ? fileName.slice(0, -4) : fileName;
  try {
    return decodeURIComponent(base);
  } catch {
    return base;
  }
}

async function getOpfsMediaDir(create = true): Promise<FileSystemDirectoryHandle | null> {
  if (opfsSupportedCache === false) return null;
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    opfsSupportedCache = false;
    return null;
  }

  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_MEDIA_DIR, { create });
  } catch {
    if (create) {
      opfsSupportedCache = false;
    }
    return null;
  }
}

async function detectOpfsBackend(): Promise<'opfs' | 'indexeddb'> {
  if (opfsSupportedCache !== null) {
    return opfsSupportedCache ? 'opfs' : 'indexeddb';
  }
  const dir = await getOpfsMediaDir(true);
  if (!dir) {
    opfsSupportedCache = false;
    return 'indexeddb';
  }
  try {
    // Verify createWritable is supported (Safari main thread may lack it on older versions)
    const probeHandle = await dir.getFileHandle('.probe', { create: true });
    const supported = typeof probeHandle.createWritable === 'function';
    try {
      await dir.removeEntry('.probe');
    } catch {
      // ignore cleanup error
    }
    opfsSupportedCache = supported;
    return supported ? 'opfs' : 'indexeddb';
  } catch {
    opfsSupportedCache = false;
    return 'indexeddb';
  }
}

/**
 * Proactive 50 MB quota headroom guard via `navigator.storage.estimate()`.
 * Returns `false` if writing `additionalBytes` would leave less than 50 MB free.
 */
async function hasStorageHeadroom(additionalBytes: number): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return true;
  }
  try {
    const estimate = await navigator.storage.estimate();
    const quota = estimate.quota;
    const usage = estimate.usage;
    if (typeof quota === 'number' && typeof usage === 'number' && quota > 0) {
      const remainingAfterWrite = quota - usage - additionalBytes;
      if (remainingAfterWrite < STORAGE_QUOTA_HEADROOM_BYTES) {
        console.warn(
          `[mediaStore] Storage quota guard triggered: writing ${(additionalBytes / 1048576).toFixed(1)} MB would leave ${(remainingAfterWrite / 1048576).toFixed(1)} MB (< 50 MB headroom).`
        );
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        db.createObjectStore(MEDIA_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open media DB'));
  });
}

function openSnapshotDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SNAPSHOT_DB_NAME, SNAPSHOT_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        const store = db.createObjectStore(SNAPSHOT_STORE_NAME, { keyPath: 'id' });
        store.createIndex('savedAt', 'savedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open snapshot DB'));
  });
}

async function putMediaRecord(record: StoredMediaRecord): Promise<void> {
  const db = await openMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      tx.objectStore(MEDIA_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function getMediaRecord(assetId: string): Promise<StoredMediaRecord | undefined> {
  const db = await openMediaDb();
  try {
    return await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).get(assetId);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function getAllMediaRecords(): Promise<StoredMediaRecord[]> {
  const db = await openMediaDb();
  try {
    return await new Promise<StoredMediaRecord[]>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredMediaRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeBlobToOpfs(assetId: string, blob: Blob): Promise<string | null> {
  const dir = await getOpfsMediaDir(true);
  if (!dir) return null;

  const fileName = toOpfsFileName(assetId);
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      opfsSupportedCache = false;
      return null;
    }
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (err) {
      try {
        await writable.abort();
      } catch {
        // ignore abort error
      }
      throw err;
    }
    opfsSupportedCache = true;
    return fileName;
  } catch {
    return null;
  }
}

async function readBlobFromOpfs(assetId: string, mimeType?: string): Promise<Blob | null> {
  const dir = await getOpfsMediaDir(false);
  if (!dir) return null;

  const fileName = toOpfsFileName(assetId);
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: false });
    const file = await fileHandle.getFile();
    if (mimeType && file.type !== mimeType) {
      return file.slice(0, file.size, mimeType);
    }
    return file;
  } catch {
    return null;
  }
}

async function deleteBlobFromOpfs(assetId: string): Promise<void> {
  const dir = await getOpfsMediaDir(false);
  if (!dir) return;
  try {
    await dir.removeEntry(toOpfsFileName(assetId));
  } catch {
    // Entry may not exist in OPFS
  }
}

export async function saveMediaBlob(
  assetId: string,
  blob: Blob,
  meta: { name: string; type: string }
): Promise<void> {
  try {
    const ok = await hasStorageHeadroom(blob.size);
    if (!ok) return;

    const resolvedType = meta.type || blob.type;
    const opfsFileName = await writeBlobToOpfs(assetId, blob);

    if (opfsFileName) {
      // Split storage: raw bytes live in OPFS, lightweight metadata lives in IndexedDB.
      try {
        await putMediaRecord({
          id: assetId,
          name: meta.name,
          type: resolvedType,
          size: blob.size,
          savedAt: Date.now(),
          storage: 'opfs',
          opfsFileName,
        });
      } catch {
        // Even if IDB metadata write fails, OPFS file is safely persisted.
      }
      return;
    }

    // Transparent fallback to IndexedDB
    await putMediaRecord({
      id: assetId,
      blob,
      name: meta.name,
      type: resolvedType,
      size: blob.size,
      savedAt: Date.now(),
      storage: 'indexeddb',
    });
  } catch {
    // Graceful fallback if storage quota exceeded or private browsing blocks storage
  }
}

export async function loadMediaBlob(assetId: string): Promise<Blob | null> {
  try {
    let record: StoredMediaRecord | undefined;
    try {
      record = await getMediaRecord(assetId);
    } catch {
      record = undefined;
    }

    // 1. Prefer OPFS file if present
    const opfsBlob = await readBlobFromOpfs(assetId, record?.type);
    if (opfsBlob) {
      return opfsBlob;
    }

    // 2. Transparent fallback to IndexedDB (loads legacy and fallback blobs)
    return record?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(assetId: string): Promise<void> {
  await Promise.allSettled([
    deleteBlobFromOpfs(assetId),
    (async () => {
      const db = await openMediaDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
          tx.objectStore(MEDIA_STORE_NAME).delete(assetId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    })(),
  ]);
}

export async function getMediaStorageUsage(): Promise<{ count: number; totalBytes: number }> {
  const sizesById = new Map<string, number>();

  try {
    const records = await getAllMediaRecords();
    for (const r of records) {
      sizesById.set(r.id, r.size || r.blob?.size || 0);
    }
  } catch {
    // ignore IDB error and still inspect OPFS
  }

  try {
    const dir = await getOpfsMediaDir(false);
    if (dir && typeof dir.values === 'function') {
      for await (const handle of dir.values()) {
        if (handle.kind !== 'file' || handle.name === '.probe') continue;
        const id = fromOpfsFileName(handle.name);
        if (!sizesById.has(id) || (sizesById.get(id) ?? 0) === 0) {
          try {
            const file = await (handle as FileSystemFileHandle).getFile();
            sizesById.set(id, file.size);
          } catch {
            // ignore unreadable file
          }
        }
      }
    }
  } catch {
    // ignore OPFS enumeration errors
  }

  let totalBytes = 0;
  for (const size of sizesById.values()) {
    totalBytes += size;
  }
  return { count: sizesById.size, totalBytes };
}

export async function clearAllMediaBlobs(): Promise<void> {
  await Promise.allSettled([
    (async () => {
      const dir = await getOpfsMediaDir(false);
      if (!dir || typeof dir.values !== 'function') return;
      const names: string[] = [];
      for await (const handle of dir.values()) {
        names.push(handle.name);
      }
      await Promise.allSettled(names.map((name) => dir.removeEntry(name, { recursive: true })));
    })(),
    (async () => {
      const db = await openMediaDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
          tx.objectStore(MEDIA_STORE_NAME).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    })(),
  ]);
}

function measureLocalStorageBytes(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      const value = localStorage.getItem(key) ?? '';
      // UTF-16 code units occupy 2 bytes each
      total += (key.length + value.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}

export async function getStorageQuotaInfo(): Promise<StorageQuotaInfo> {
  const [usage, backend] = await Promise.all([getMediaStorageUsage(), detectOpfsBackend()]);
  const localStorageBytes = measureLocalStorageBytes();

  let usedBytes = usage.totalBytes + localStorageBytes;
  let quotaBytes = 0;

  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.estimate === 'function'
    ) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        usedBytes = est.usage;
      }
      if (typeof est.quota === 'number') {
        quotaBytes = est.quota;
      }
    }
  } catch {
    // Keep fallback estimates
  }

  return {
    usedBytes,
    quotaBytes,
    mediaCount: usage.count,
    mediaBytes: usage.totalBytes,
    localStorageBytes,
    backend,
  };
}

// ============================================================================
// Versioned Project Snapshots (12-entry ring buffer in action_snapshots_db_v1)
// ============================================================================

export async function saveVersionedSnapshot<T = unknown>(
  project: T,
  label = 'Auto Snapshot'
): Promise<VersionedSnapshot<T> | null> {
  try {
    let sizeBytes = 0;
    try {
      sizeBytes = new Blob([JSON.stringify(project)]).size;
    } catch {
      sizeBytes = 0;
    }

    const ok = await hasStorageHeadroom(sizeBytes);
    if (!ok) return null;

    const now = Date.now();
    const snapshot: VersionedSnapshot<T> = {
      id: `snap_${now}_${Math.random().toString(36).slice(2, 8)}`,
      label: label.trim() || 'Snapshot',
      savedAt: now,
      sizeBytes,
      project,
    };

    const db = await openSnapshotDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readwrite');
        const store = tx.objectStore(SNAPSHOT_STORE_NAME);
        store.put(snapshot);

        // Enforce 12-snapshot ring buffer within the same transaction
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const all = ((getAllReq.result as VersionedSnapshot[]) || []).sort(
            (a, b) => b.savedAt - a.savedAt
          );
          if (all.length > MAX_VERSIONED_SNAPSHOTS) {
            for (const stale of all.slice(MAX_VERSIONED_SNAPSHOTS)) {
              store.delete(stale.id);
            }
          }
        };

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }

    return snapshot;
  } catch {
    return null;
  }
}

export async function listVersionedSnapshots<T = unknown>(): Promise<VersionedSnapshot<T>[]> {
  try {
    const db = await openSnapshotDb();
    try {
      const records = await new Promise<VersionedSnapshot<T>[]>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as VersionedSnapshot<T>[]) || []);
        req.onerror = () => reject(req.error);
      });
      return records.sort((a, b) => b.savedAt - a.savedAt);
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function deleteVersionedSnapshot(id: string): Promise<void> {
  try {
    const db = await openSnapshotDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}
