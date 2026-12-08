/**
 * IndexedDB persistence for auth tokens + cached user profile.
 * Phase 1: survives tab close; enables offline session restore.
 */

const DB_NAME = 'vdrex_offline';
const DB_VERSION = 1;
const STORE = 'auth';
const AUTH_KEY = 'session';

let _cache = null;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function hydrateCache(record) {
  _cache = record || null;
}

export function getAccessTokenSync() {
  return _cache?.accessToken ?? null;
}

export function getRefreshTokenSync() {
  return _cache?.refreshToken ?? null;
}

export async function getAuth() {
  if (_cache) return _cache;
  try {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(AUTH_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    _cache = record;
    return record;
  } catch {
    return null;
  }
}

export async function setAuth({ accessToken, refreshToken, user }) {
  const existing = (await getAuth()) || {};
  const record = {
    accessToken: accessToken ?? existing.accessToken,
    refreshToken: refreshToken ?? existing.refreshToken,
    user: user !== undefined ? user : existing.user,
    savedAt: new Date().toISOString(),
  };
  _cache = record;

  // Keep sessionStorage in sync during migration period
  if (record.accessToken) sessionStorage.setItem('token', record.accessToken);
  if (record.refreshToken) sessionStorage.setItem('refreshToken', record.refreshToken);

  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record, AUTH_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return record;
}

export async function clearAuth() {
  _cache = null;
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('refreshToken');
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(AUTH_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

/** Migrate legacy sessionStorage tokens into IndexedDB on first load. */
export async function migrateFromSessionStorage() {
  const existing = await getAuth();
  if (existing?.accessToken) return existing;

  const accessToken = sessionStorage.getItem('token');
  const refreshToken = sessionStorage.getItem('refreshToken');
  if (!accessToken) return null;

  return setAuth({ accessToken, refreshToken, user: null });
}

/** Call once at app boot so api interceptors can read tokens synchronously. */
export async function initAuthStore() {
  await migrateFromSessionStorage();
  const auth = await getAuth();
  hydrateCache(auth);
  return auth;
}
