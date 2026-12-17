import type { Track } from '../types';

const DB_NAME = 'alfsound-offline';
const DB_VERSION = 1;
const STORE = 'tracks';

export type OfflineTrackRecord = {
  id: string;
  track: Track;
  blob: Blob;
  mime: string;
  size: number;
  savedAt: number;
  /** Data URL of the cover art so it also renders without a connection. */
  thumbnail?: string;
};

export type OfflineTrackMeta = Omit<OfflineTrackRecord, 'blob'>;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open offline storage'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline storage request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Offline storage transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Offline storage transaction aborted'));
  });
}

export async function listOfflineMeta(): Promise<OfflineTrackMeta[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const rows = await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<OfflineTrackRecord[]>);
  return rows
    .map(({ blob: _blob, ...meta }) => meta)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export async function saveOfflineTrack(record: OfflineTrackRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(record);
  await txDone(tx);
}

export async function getOfflineRecord(id: string): Promise<OfflineTrackRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const record = await requestToPromise(
    tx.objectStore(STORE).get(id) as IDBRequest<OfflineTrackRecord | undefined>,
  );
  return record;
}

export async function deleteOfflineTrack(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
}

/** Return a cached object URL for a downloaded track, creating it from IndexedDB when needed. */
export async function getOrCreateOfflineUrl(
  id: string,
  cache: Map<string, string>,
): Promise<string | null> {
  const existing = cache.get(id);
  if (existing) return existing;
  const record = await getOfflineRecord(id);
  if (!record || !record.blob) return null;
  const url = URL.createObjectURL(record.blob);
  cache.set(id, url);
  return url;
}

export function revokeOfflineUrl(id: string, cache: Map<string, string>): void {
  const url = cache.get(id);
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore
  }
  cache.delete(id);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image'));
    reader.readAsDataURL(blob);
  });
}

/** Fetch the cover image via the local proxy and inline it as a data URL for offline use. */
export async function fetchThumbnailDataUrl(videoId: string): Promise<string | undefined> {
  try {
    const res = await fetch(`/api/thumb?id=${encodeURIComponent(videoId)}`);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!blob.size) return undefined;
    return await blobToDataUrl(blob);
  } catch {
    return undefined;
  }
}
