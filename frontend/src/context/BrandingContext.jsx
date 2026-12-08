import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_BRANDING } from '../config/branding';
import {
  fetchBranding,
  readBrandingCache,
  writeBrandingCache,
  hydrateBrandingFromIndexedDB,
} from '../services/brandingApi';
import { applyPwaBranding } from '../utils/pwaManifest';
import { applyBrandingCssVars } from '../utils/brandingAssets';
import { getIsOnline } from '../offline/connectivity';

const BrandingContext = createContext(null);

function applyBrandingToDocument(branding) {
  applyBrandingCssVars(branding);
  applyPwaBranding(branding);
}

export function BrandingProvider({ children }) {
  const [branding, setBranding] = useState(() => readBrandingCache() || DEFAULT_BRANDING);
  const [isLoaded, setIsLoaded] = useState(false);

  const loadBranding = useCallback(async () => {
    // IndexedDB first — reps need branding offline without waiting for API
    const offline = await hydrateBrandingFromIndexedDB();
    if (offline) {
      setBranding(offline);
      await applyBrandingToDocument(offline);
    }

    const online = getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
    if (online) {
      try {
        const data = await fetchBranding();
        setBranding(data);
        await applyBrandingToDocument(data);
      } catch {
        const cached = readBrandingCache() || offline || DEFAULT_BRANDING;
        setBranding(cached);
        await applyBrandingToDocument(cached);
      }
    } else if (!offline) {
      const cached = readBrandingCache() || DEFAULT_BRANDING;
      setBranding(cached);
      await applyBrandingToDocument(cached);
    }

    setIsLoaded(true);
  }, []);

  useEffect(() => {
    const cached = readBrandingCache();
    if (cached) {
      setBranding(cached);
      applyBrandingToDocument(cached);
    }
    loadBranding();

    function onBrandingUpdated(e) {
      if (e.detail) {
        setBranding(e.detail);
        applyBrandingToDocument(e.detail);
      }
    }
    window.addEventListener('nde:brandingUpdated', onBrandingUpdated);
    return () => window.removeEventListener('nde:brandingUpdated', onBrandingUpdated);
  }, [loadBranding]);

  const refreshBranding = useCallback(async () => {
    const data = await fetchBranding();
    setBranding(data);
    await applyBrandingToDocument(data);
    return data;
  }, []);

  const updateBrandingLocal = useCallback((patch) => {
    setBranding((prev) => {
      const next = { ...prev, ...patch };
      writeBrandingCache(next);
      applyBrandingToDocument(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({
    branding,
    isLoaded,
    refreshBranding,
    updateBrandingLocal,
  }), [branding, isLoaded, refreshBranding, updateBrandingLocal]);

  return (
    <BrandingContext.Provider value={value}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  const ctx = useContext(BrandingContext);
  if (!ctx) {
    throw new Error('useBranding must be used within BrandingProvider');
  }
  return ctx;
}

export default BrandingContext;
