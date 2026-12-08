import { DEFAULT_BRANDING } from '../config/branding';

/** Logo src for UI/print — prefers offline base64 from IndexedDB. */
export function resolveBrandingLogoSrc(branding) {
  const b = branding || DEFAULT_BRANDING;
  return b.logoDataUri || b.logoUrl || DEFAULT_BRANDING.logoUrl;
}

/** Apply theme CSS variables from branding profile. */
export function applyBrandingCssVars(branding) {
  if (typeof document === 'undefined') return;
  const b = branding || DEFAULT_BRANDING;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', b.primaryColor || DEFAULT_BRANDING.primaryColor);
  root.style.setProperty('--brand-accent', b.accentColor || DEFAULT_BRANDING.accentColor);
}
