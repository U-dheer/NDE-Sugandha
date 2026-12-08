import api from './api';
import { DEFAULT_BRANDING } from '../config/branding';

const CACHE_KEY = 'nde_branding_profile';

export function readBrandingCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeBrandingCache(profile) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(profile));
  } catch {
    /* ignore quota errors */
  }
}

export function getCachedBranding() {
  return readBrandingCache() || DEFAULT_BRANDING;
}

/** Sync print helpers — hydrate from IndexedDB first when offline. */
export async function ensureBrandingForPrint() {
  const cached = readBrandingCache();
  if (cached?.logoDataUri) return cached;
  const offline = await hydrateBrandingFromIndexedDB();
  return offline || cached || DEFAULT_BRANDING;
}

/** Load branding from IndexedDB into session cache (offline reps). */
export async function hydrateBrandingFromIndexedDB() {
  try {
    const { getOfflineBranding } = await import('../offline/repositories/branding.repo');
    const data = await getOfflineBranding();
    if (data) {
      writeBrandingCache(data);
      return data;
    }
  } catch {
    /* IndexedDB unavailable */
  }
  return null;
}

export async function getCachedBrandingAsync() {
  const cached = readBrandingCache();
  if (cached) return cached;
  const offline = await hydrateBrandingFromIndexedDB();
  return offline || DEFAULT_BRANDING;
}

export async function fetchBranding() {
  const res = await fetch('/api/branding', {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Failed to load branding');
  }
  const json = await res.json();
  if (!json.success || !json.data) {
    throw new Error('Invalid branding response');
  }
  writeBrandingCache(json.data);
  try {
    const { repDb } = await import('../offline/db');
    await repDb.open();
    const { persistBrandingForOffline } = await import('../offline/repositories/branding.repo');
    await persistBrandingForOffline(json.data);
  } catch {
    /* IndexedDB optional */
  }
  return json.data;
}

async function persistAfterMutation(profile) {
  if (!profile) return;
  writeBrandingCache(profile);
  try {
    const { repDb } = await import('../offline/db');
    await repDb.open();
    const { persistBrandingForOffline } = await import('../offline/repositories/branding.repo');
    await persistBrandingForOffline(profile);
  } catch {
    /* IndexedDB optional */
  }
}

export async function patchBranding(payload) {
  const res = await api.patch('/branding', payload);
  await persistAfterMutation(res.data?.data);
  return res.data;
}

export async function uploadBrandingLogo(file) {
  const form = new FormData();
  form.append('logo', file);
  const res = await api.post('/branding/logo', form);
  await persistAfterMutation(res.data?.data);
  return res.data;
}

export async function uploadBrandingFavicon(file) {
  const form = new FormData();
  form.append('favicon', file);
  const res = await api.post('/branding/favicon', form);
  await persistAfterMutation(res.data?.data);
  return res.data;
}
