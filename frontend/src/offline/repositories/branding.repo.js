import { repDb } from '../db';
import { writeBrandingCache } from '../../services/brandingApi';
import { setMeta } from './meta.repo';
import { DATASET_KEYS } from '../db';
import { applyPwaBranding, BRANDING_META_PATH, RUNTIME_CACHE } from '../../utils/pwaManifest';
import { applyBrandingCssVars } from '../../utils/brandingAssets';

const BRANDING_KEY = 'profile';

function blobToDataUri(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function cacheVersion(updatedAt) {
  if (!updatedAt) return '';
  const d = new Date(updatedAt);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

async function preloadThermalBranding(profile) {
  try {
    const { preloadReceiptBranding } = await import('../../services/escpos');
    await preloadReceiptBranding();
  } catch {
    /* thermal optional */
  }
  return profile;
}

/** Fetch company logo as base64 for offline storage (logo API, then square PWA icon). */
async function fetchLogoDataUriForProfile(profile, existing = null) {
  if (existing?.logoDataUri && existing.updatedAt === profile.updatedAt) {
    return existing.logoDataUri;
  }

  const v = cacheVersion(profile.updatedAt);
  const sources = [
    profile.logoUrl,
    v ? `/api/branding/pwa-icon/512?v=${v}` : '/api/branding/pwa-icon/512',
  ].filter(Boolean);

  for (const url of sources) {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (res.ok) {
        return await blobToDataUri(await res.blob());
      }
    } catch {
      /* try next source */
    }
  }

  return existing?.logoDataUri || null;
}

export async function storeBrandingProfile(profile, logoDataUri = null) {
  if (!profile) return null;
  await repDb.open();
  const stored = logoDataUri ? { ...profile, logoDataUri } : { ...profile };
  await repDb.transaction('rw', repDb.branding, repDb.meta, async () => {
    await repDb.branding.put({
      key: BRANDING_KEY,
      data: stored,
      updatedAt: profile.updatedAt || new Date().toISOString(),
    });
    await setMeta(DATASET_KEYS.branding, stored.updatedAt || new Date().toISOString());
  });
  writeBrandingCache(stored);
  applyBrandingCssVars(stored);
  await applyPwaBranding(stored);
  await preloadThermalBranding(stored);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nde:brandingUpdated', { detail: stored }));
  }
  return stored;
}

export async function getOfflineBranding() {
  await repDb.open();
  const row = await repDb.branding.get(BRANDING_KEY);
  return row?.data || null;
}

/** Persist branding to IndexedDB + PWA cache (online: fetch logo as base64). */
export async function persistBrandingForOffline(profile) {
  if (!profile) return null;
  const existing = await getOfflineBranding();
  let logoDataUri = null;

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    logoDataUri = await fetchLogoDataUriForProfile(profile, existing);
  } else {
    logoDataUri = existing?.logoDataUri || null;
  }

  return storeBrandingProfile(profile, logoDataUri);
}

export async function fetchAndStoreBranding() {
  const res = await fetch('/api/branding', { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Failed to fetch branding');
  const json = await res.json();
  if (!json.success || !json.data) throw new Error('Invalid branding response');
  return persistBrandingForOffline(json.data);
}

export async function mergeBrandingPull(brandingPayload) {
  if (!brandingPayload?.profile) return false;
  const existing = await getOfflineBranding();
  const logoDataUri = await fetchLogoDataUriForProfile(brandingPayload.profile, existing);
  await storeBrandingProfile(brandingPayload.profile, logoDataUri);
  return true;
}

/** Load IndexedDB branding into session + thermal cache (offline rep startup). */
export async function bootstrapBrandingForRep(role) {
  const isRep = role === 'sales_rep' || role === 'agent';
  if (!isRep) return null;

  const stored = await getOfflineBranding();
  if (!stored) return null;

  writeBrandingCache(stored);
  applyBrandingCssVars(stored);
  await preloadThermalBranding(stored);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nde:brandingUpdated', { detail: stored }));
  }
  return stored;
}

/** Apply cached PWA branding on cold start when offline (no API). */
export async function applyOfflinePwaBranding() {
  const stored = await getOfflineBranding();
  if (stored) {
    writeBrandingCache(stored);
    applyBrandingCssVars(stored);
    await applyPwaBranding(stored);
    await preloadThermalBranding(stored);
    return stored;
  }
  try {
    const cache = await caches.open(RUNTIME_CACHE);
    const metaRes = await cache.match(BRANDING_META_PATH);
    if (metaRes) {
      const meta = await metaRes.json();
      await applyPwaBranding({
        shortName: meta.shortName,
        displayName: meta.displayName,
        legalName: meta.legalName,
        faviconUrl: meta.faviconUrl,
        logoUrl: meta.faviconUrl,
      });
    }
  } catch {
    /* optional */
  }
  return null;
}
