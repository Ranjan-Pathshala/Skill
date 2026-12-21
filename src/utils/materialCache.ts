import { extractGoogleDriveFileId, unwrapProxyAndNormalizeDownloadUrl } from './mediaProxy.ts';

export interface MaterialCacheEntry {
  key: string;
  bytes: Uint8Array;
  mimeType: string;
  cachedAt: number;
  lastAccessAt: number;
  byteLength: number;
}

const DB_NAME = 'rp_material_bytes_cache_v1';
const DB_VERSION = 2;
const STORE_NAME = 'materials';
const META_STORE_NAME = 'materials_meta';
const MEMORY_MAX_ITEMS = 4;
const MEMORY_MAX_BYTES_PER_ITEM = 16 * 1024 * 1024;
const IDB_MAX_BYTES_PER_ITEM = 40 * 1024 * 1024;
const IDB_MAX_TOTAL_BYTES = 160 * 1024 * 1024;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const memoryCache = new Map<string, MaterialCacheEntry>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

export function normalizeMaterialCacheKey(rawUrl: string, materialId = ''): string {
  const cleanMatId = String(materialId || '').trim();
  const unwrapped = unwrapProxyAndNormalizeDownloadUrl(String(rawUrl || '').trim()) || String(rawUrl || '').trim();
  const driveId = extractGoogleDriveFileId(unwrapped);
  if (driveId) {
    return `drive:${driveId}`;
  }
  if (/^https?:\/\//i.test(unwrapped)) {
    return `url:${unwrapped.split('#')[0]}`;
  }
  if (cleanMatId) {
    return `mat:${cleanMatId}`;
  }
  return unwrapped ? `raw:${unwrapped.slice(0, 180)}` : '';
}

function cloneBytes(bytes: Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes.slice(0) : new Uint8Array(bytes);
}

function putInMemoryCache(entry: MaterialCacheEntry): void {
  if (!entry.key || !entry.bytes || entry.byteLength <= 0 || entry.byteLength > MEMORY_MAX_BYTES_PER_ITEM) {
    return;
  }
  if (memoryCache.has(entry.key)) {
    memoryCache.delete(entry.key);
  }
  memoryCache.set(entry.key, {
    ...entry,
    bytes: cloneBytes(entry.bytes),
    lastAccessAt: Date.now(),
  });
  while (memoryCache.size > MEMORY_MAX_ITEMS) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

function getFromMemoryCache(key: string): MaterialCacheEntry | null {
  if (!key) return null;
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > CACHE_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  memoryCache.delete(key);
  const refreshed: MaterialCacheEntry = { ...hit, lastAccessAt: Date.now() };
  memoryCache.set(key, refreshed);
  return {
    ...refreshed,
    bytes: cloneBytes(hit.bytes),
  };
}

function openMaterialDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(META_STORE_NAME)) {
            db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
          }
        } catch {
          // ignore schema errors
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch { /* ignore */ }
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; resolve(null); };
      req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getCachedMaterialBytes(rawUrl: string, materialId = ''): Promise<MaterialCacheEntry | null> {
  const key = normalizeMaterialCacheKey(rawUrl, materialId);
  if (!key) return null;

  const memHit = getFromMemoryCache(key);
  if (memHit && memHit.bytes.byteLength > 32) {
    return memHit;
  }

  const db = await openMaterialDb();
  if (!db) return null;

  return await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(key);
      getReq.onsuccess = () => {
        const row = getReq.result as
          | {
              key?: string;
              bytes?: ArrayBuffer | Uint8Array;
              mimeType?: string;
              cachedAt?: number;
            }
          | undefined;
        if (!row || !row.bytes) {
          resolve(null);
          return;
        }
        const cachedAt = Number(row.cachedAt || 0);
        if (cachedAt > 0 && Date.now() - cachedAt > CACHE_TTL_MS) {
          try {
            const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
            const delTx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME], 'readwrite');
            delTx.objectStore(STORE_NAME).delete(key);
            if (hasMeta) delTx.objectStore(META_STORE_NAME).delete(key);
          } catch {
            // ignore
          }
          resolve(null);
          return;
        }
        const rawBuf = row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes);
        if (!rawBuf || rawBuf.byteLength <= 32) {
          resolve(null);
          return;
        }
        const entry: MaterialCacheEntry = {
          key,
          bytes: cloneBytes(rawBuf),
          mimeType: String(row.mimeType || ''),
          cachedAt: cachedAt || Date.now(),
          lastAccessAt: Date.now(),
          byteLength: rawBuf.byteLength,
        };
        putInMemoryCache(entry);
        resolve(entry);
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putCachedMaterialBytes(
  rawUrl: string,
  bytes: Uint8Array,
  mimeType = '',
  materialId = '',
): Promise<boolean> {
  const key = normalizeMaterialCacheKey(rawUrl, materialId);
  if (!key || !bytes || bytes.byteLength <= 32 || bytes.byteLength > IDB_MAX_BYTES_PER_ITEM) {
    return false;
  }

  const now = Date.now();
  const cloned = cloneBytes(bytes);
  const entry: MaterialCacheEntry = {
    key,
    bytes: cloned,
    mimeType: String(mimeType || ''),
    cachedAt: now,
    lastAccessAt: now,
    byteLength: cloned.byteLength,
  };
  putInMemoryCache(entry);

  const db = await openMaterialDb();
  if (!db) return true;

  return await new Promise((resolve) => {
    try {
      const hasMetaStore = db.objectStoreNames.contains(META_STORE_NAME);
      const txStores = hasMetaStore ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME];
      const tx = db.transaction(txStores, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        key,
        bytes: cloned.buffer,
        mimeType: entry.mimeType,
        cachedAt: now,
        lastAccessAt: now,
        byteLength: cloned.byteLength,
      });

      if (hasMetaStore) {
        const metaStore = tx.objectStore(META_STORE_NAME);
        metaStore.put({
          key,
          byteLength: cloned.byteLength,
          cachedAt: now,
          lastAccessAt: now,
        });
        const listReq = metaStore.getAll();
        listReq.onsuccess = () => {
          try {
            const rows = (Array.isArray(listReq.result) ? listReq.result : []) as Array<{
              key?: string;
              byteLength?: number;
              lastAccessAt?: number;
              cachedAt?: number;
            }>;
            const expired = rows.filter((r) => r.cachedAt && now - r.cachedAt > CACHE_TTL_MS);
            expired.forEach((r) => {
              if (r.key && r.key !== key) {
                store.delete(r.key);
                metaStore.delete(r.key);
              }
            });
            const active = rows
              .filter((r) => !(r.cachedAt && now - r.cachedAt > CACHE_TTL_MS))
              .sort((a, b) => Number(a.lastAccessAt || a.cachedAt || 0) - Number(b.lastAccessAt || b.cachedAt || 0));
            let totalBytes = active.reduce((sum, r) => sum + Number(r.byteLength || 0), 0);
            for (let i = 0; i < active.length && totalBytes > IDB_MAX_TOTAL_BYTES; i++) {
              const victim = active[i];
              if (!victim.key || victim.key === key) continue;
              store.delete(victim.key);
              metaStore.delete(victim.key);
              totalBytes -= Number(victim.byteLength || 0);
            }
          } catch {
            // ignore pruning error
          }
        };
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function clearMemoryMaterialCacheForTests(): void {
  memoryCache.clear();
}

export async function clearAllMaterialBytesCache(): Promise<void> {
  memoryCache.clear();
  if (typeof indexedDB === 'undefined') {
    dbPromise = null;
    return;
  }
  try {
    if (dbPromise) {
      const existingDb = await dbPromise.catch(() => null);
      if (existingDb) {
        try {
          const hasMeta = existingDb.objectStoreNames.contains(META_STORE_NAME);
          const tx = existingDb.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME], 'readwrite');
          tx.objectStore(STORE_NAME).clear();
          if (hasMeta) tx.objectStore(META_STORE_NAME).clear();
        } catch {
          // ignore
        }
        try {
          existingDb.close();
        } catch {
          // ignore
        }
      }
      dbPromise = null;
    }
    await new Promise<void>((resolve) => {
      try {
        const delReq = indexedDB.deleteDatabase(DB_NAME);
        delReq.onsuccess = () => resolve();
        delReq.onerror = () => resolve();
        delReq.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    dbPromise = null;
  }
}
