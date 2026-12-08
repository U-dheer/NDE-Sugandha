const DEFAULT_ROW = {
  id: 1,
  legal_name: 'Niolla Distributed Engine (NDE)',
  display_name: 'NDE',
  short_name: 'NDE',
  tagline: 'Niolla Distributed Engine',
  logo_path: null,
  favicon_path: null,
  primary_color: '#1e4d8c',
  accent_color: '#f59e0b',
  address_line1: 'Sri Lanka',
  address_line2: null,
  city: 'Colombo',
  province: null,
  postal_code: null,
  country: 'Sri Lanka',
  phone_primary: '+94',
  phone_secondary: null,
  email: 'info@niolla.com',
  website: null,
  tax_id: null,
  business_registration: null,
  invoice_footer_text: null,
  bank_details: [],
  updated_at: new Date('2026-06-16T12:00:00.000Z'),
  updated_by: null,
};

const pool = require('./testMocks/db');
const fs = require('fs');
const path = require('path');

describe('branding.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    pool.resetQueryHandler();
    pool.setQueryHandler(async (sql) => {
      if (sql.includes('company_profile')) {
        return { rows: [DEFAULT_ROW] };
      }
      return { rows: [] };
    });
  });

  describe('formatAddress', () => {
    it('joins structured address fields', async () => {
      const { formatAddress } = require('../services/branding.service');
      const formatted = formatAddress({
        address_line1: '123 Main Street',
        address_line2: 'Industrial Zone',
        city: 'Colombo',
        postal_code: '01000',
        province: 'Western',
        country: 'Sri Lanka',
      });
      expect(formatted).toContain('123 Main Street');
      expect(formatted).toContain('Colombo');
      expect(formatted).toContain('Sri Lanka');
    });
  });

  describe('getBranding', () => {
    it('returns default NDE profile from company_profile row', async () => {
      const { getBranding } = require('../services/branding.service');
      const profile = await getBranding();
      expect(profile).toMatchObject({
        legalName: 'Niolla Distributed Engine (NDE)',
        displayName: 'NDE',
        shortName: 'NDE',
        primaryColor: '#1e4d8c',
      });
      expect(profile.logoUrl).toBe('/nde.png');
    });
  });

  describe('branding validation', () => {
    it('rejects invalid shortName pattern', async () => {
      const { updateBranding, invalidateBrandingCache } = require('../services/branding.service');
      invalidateBrandingCache();
      await expect(updateBranding({ shortName: '!!' }, 1)).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('saveLogo', () => {
    it('stores file and updates logo_path', async () => {
      const profileRow = { ...DEFAULT_ROW };
      pool.setQueryHandler(async (sql, params) => {
        if (sql.includes('company_profile')) {
          if (sql.trimStart().startsWith('UPDATE')) {
            profileRow.logo_path = params[0];
            profileRow.updated_at = new Date('2026-06-17T12:00:00.000Z');
            return { rows: [], rowCount: 1 };
          }
          return { rows: [profileRow] };
        }
        return { rows: [] };
      });

      const { saveLogo, invalidateBrandingCache } = require('../services/branding.service');
      invalidateBrandingCache();
      const file = { buffer: Buffer.from('png'), mimetype: 'image/png' };
      const profile = await saveLogo(file, 42);
      expect(profile.logoUrl).toContain('/api/branding/logo?v=');
      const brandingDir = path.join(
        require('../services/chequeImageStorage.service').UPLOAD_ROOT,
        'branding'
      );
      expect(fs.existsSync(path.join(brandingDir, 'logo.png'))).toBe(true);
    });
  });

  describe('getBrandingDelta', () => {
    it('returns profile when since is before updated_at', async () => {
      const { getBrandingDelta } = require('../services/branding.service');
      const delta = await getBrandingDelta(new Date('2000-01-01'));
      expect(delta).toBeTruthy();
      expect(delta.profile.displayName).toBe('NDE');
      expect(delta.updatedAt).toBeTruthy();
    });

    it('returns null when since is after profile update', async () => {
      const { getBrandingDelta } = require('../services/branding.service');
      const delta = await getBrandingDelta(new Date('2099-12-31'));
      expect(delta).toBeNull();
    });
  });
});
