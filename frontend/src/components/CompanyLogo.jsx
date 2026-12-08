import { useBranding } from '../context/BrandingContext';
import { DEFAULT_BRANDING } from '../config/branding';
import { resolveBrandingLogoSrc } from '../utils/brandingAssets';

export function companyLogoPrintHtml(height = 40, branding = null) {
  const b = branding || DEFAULT_BRANDING;
  const src = resolveBrandingLogoSrc(b);
  const alt = b.displayName || DEFAULT_BRANDING.displayName;
  return `<img src="${src}" alt="${alt}" style="height:${height}px;width:auto;object-fit:contain;display:block" />`;
}

export default function CompanyLogo({
  size = 38,
  className = '',
  style = {},
  alt,
  variant = 'sidebar',
  branding: brandingOverride,
}) {
  const { branding: contextBranding } = useBranding();
  const branding = brandingOverride || contextBranding;
  const src = resolveBrandingLogoSrc(branding);
  const label = alt ?? branding.displayName ?? DEFAULT_BRANDING.displayName;

  const variantStyle = variant === 'login'
    ? { width: 'auto', maxWidth: size * 2.5, height: size }
    : { width: size, height: size };

  return (
    <img
      src={src}
      alt={label}
      className={className}
      style={{
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
        ...variantStyle,
        ...style,
      }}
    />
  );
}
