import { DEFAULT_BRANDING } from '../config/branding';

export const PWA_MANIFEST_PATH = '/api/branding/manifest';
export const PWA_ICON_PATH = '/nde-pwa-icon.png';
export const RUNTIME_CACHE = 'nde-runtime-v2';
export const BRANDING_META_PATH = '/nde-branding-meta.json';

/** Company logo URL for PWA manifest icons (proper 192/512 PNG squares). */
export function brandingPwaIconUrl(branding, size) {
  const b = branding || DEFAULT_BRANDING;
  const v = b.updatedAt ? String(b.updatedAt).replace(/[-:TZ.]/g, '').slice(0, 14) : '';
  return `/api/branding/pwa-icon/${size}${v ? `?v=${v}` : ''}`;
}

/** Company logo URL for display — always logo, never favicon. */
export function brandingLogoUrl(branding) {
  const b = branding || DEFAULT_BRANDING;
  if (b.logoDataUri) return b.logoDataUri;
  if (b.logoUrl) return b.logoUrl;
  return DEFAULT_BRANDING.logoUrl;
}

/** Build web app manifest JSON from company branding profile. */
export function buildPwaManifest(branding, { offline = false } = {}) {
  const b = branding || DEFAULT_BRANDING;
  const name = b.legalName || b.displayName || DEFAULT_BRANDING.legalName;
  const shortName = b.shortName || b.displayName || DEFAULT_BRANDING.shortName;
  const icon192 = offline ? PWA_ICON_PATH : brandingPwaIconUrl(b, 192);
  const icon512 = offline ? PWA_ICON_PATH : brandingPwaIconUrl(b, 512);
  return {
    name,
    short_name: shortName,
    description: b.tagline || `${shortName} — Field Sales`,
    theme_color: b.primaryColor || DEFAULT_BRANDING.primaryColor,
    background_color: '#0f172a',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    icons: [
      { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

/** Cache manifest, company logo icon, and SW meta in the runtime cache for offline PWA. */
export async function cacheBrandingAssets(branding) {
  if (typeof caches === 'undefined') return;
  const b = branding || DEFAULT_BRANDING;
  try {
    const cache = await caches.open(RUNTIME_CACHE);
    const version = b.updatedAt || String(Date.now());

    // Cache square PWA icons (192 + 512) generated server-side from company logo
    for (const size of [192, 512]) {
      try {
        const iconRes = await fetch(brandingPwaIconUrl(b, size), {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (iconRes.ok) {
          if (size === 512) await cache.put(PWA_ICON_PATH, iconRes.clone());
          await cache.put(`/api/branding/pwa-icon/${size}`, iconRes.clone());
        }
      } catch {
        /* optional */
      }
    }

    // Prefer live API manifest (has correct pwa-icon URLs)
    let manifestResponse = null;
    try {
      const apiManifestRes = await fetch(
        `${PWA_MANIFEST_PATH}?v=${encodeURIComponent(version)}`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      if (apiManifestRes.ok) manifestResponse = apiManifestRes.clone();
    } catch {
      /* offline */
    }

    if (!manifestResponse) {
      manifestResponse = new Response(JSON.stringify(buildPwaManifest(b, { offline: true })), {
        headers: { 'Content-Type': 'application/manifest+json' },
      });
    }
    await cache.put(PWA_MANIFEST_PATH, manifestResponse);

    await cache.put(
      BRANDING_META_PATH,
      new Response(JSON.stringify({
        shortName: b.shortName,
        displayName: b.displayName,
        legalName: b.legalName,
        faviconUrl: b.logoUrl || b.faviconUrl,
        iconPath: PWA_ICON_PATH,
      }), { headers: { 'Content-Type': 'application/json' } }),
    );
  } catch {
    /* runtime cache optional */
  }
}

/** Update document head: favicon, theme-color, apple-touch-icon, manifest link. */
export function applyPwaManifestToDocument(branding) {
  if (typeof document === 'undefined') return;
  const b = branding || DEFAULT_BRANDING;

  document.title = b.displayName || DEFAULT_BRANDING.displayName;

  const root = document.documentElement;
  root.style.setProperty('--brand-primary', b.primaryColor || DEFAULT_BRANDING.primaryColor);
  root.style.setProperty('--brand-accent', b.accentColor || DEFAULT_BRANDING.accentColor);

  const themeColor = b.primaryColor || DEFAULT_BRANDING.primaryColor;
  let themeMeta = document.querySelector("meta[name='theme-color']");
  if (!themeMeta) {
    themeMeta = document.createElement('meta');
    themeMeta.name = 'theme-color';
    document.head.appendChild(themeMeta);
  }
  themeMeta.content = themeColor;

  const logoHref = brandingLogoUrl(b);
  let favicon = document.querySelector("link[rel='icon']");
  if (!favicon) {
    favicon = document.createElement('link');
    favicon.rel = 'icon';
    document.head.appendChild(favicon);
  }
  favicon.href = b.faviconUrl || logoHref;

  let appleIcon = document.querySelector("link[rel='apple-touch-icon']");
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    document.head.appendChild(appleIcon);
  }
  appleIcon.href = logoHref;

  const version = b.updatedAt || String(Date.now());
  let manifestLink = document.querySelector("link[rel='manifest']");
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    document.head.appendChild(manifestLink);
  }
  manifestLink.href = `${PWA_MANIFEST_PATH}?v=${encodeURIComponent(version)}`;

  // Remove stale vite-generated manifest link if present
  document.querySelectorAll("link[rel='manifest']").forEach((link) => {
    if (link !== manifestLink && link.href.includes('manifest.webmanifest')) {
      link.remove();
    }
  });
}

/** Cache assets for offline + update document head for install prompt / home screen. */
export async function applyPwaBranding(branding) {
  applyPwaManifestToDocument(branding);
  await cacheBrandingAssets(branding);
}
