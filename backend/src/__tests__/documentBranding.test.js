const pool = require('./testMocks/db');

const DEFAULT_ROW = {
  id: 1,
  legal_name: 'ABC Distributors (Pvt) Ltd',
  display_name: 'ABC Distributors',
  short_name: 'ABC',
  tagline: 'Quality products',
  logo_path: null,
  favicon_path: null,
  primary_color: '#1a3a6b',
  accent_color: '#e8a020',
  address_line1: '123 Main Street',
  address_line2: null,
  city: 'Colombo',
  province: null,
  postal_code: null,
  country: 'Sri Lanka',
  phone_primary: '+94 11 234 5678',
  phone_secondary: null,
  email: 'sales@abc.lk',
  website: null,
  tax_id: 'VAT-123',
  business_registration: null,
  invoice_footer_text: 'Thank you',
  bank_details: [],
  updated_at: new Date('2026-06-16T12:00:00.000Z'),
  updated_by: null,
};

describe('document branding outputs', () => {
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

  describe('getBrandingForDocuments', () => {
    it('maps legal name and logo for PDF templates', async () => {
      const { getBrandingForDocuments } = require('../services/branding.service');
      const branding = await getBrandingForDocuments();
      expect(branding.companyName).toBe('ABC Distributors (Pvt) Ltd');
      expect(branding.displayName).toBe('ABC Distributors');
      expect(branding.logoSrc).toMatch(/^data:image\//);
    });
  });

  describe('invoice email subject', () => {
    it('uses company display name from branding profile', async () => {
      const { getBranding } = require('../services/branding.service');
      const branding = await getBranding();
      const subject = `Invoice INV-001 — ${branding.displayName}`;
      expect(subject).toBe('Invoice INV-001 — ABC Distributors');
    });
  });

  describe('buildExcel', () => {
    it('builds a workbook buffer with branded header', async () => {
      const { buildExcel } = require('../utils/excelBuilder');
      const buf = await buildExcel({
        reportTitle: 'Stock Balance Report',
        sheetName: 'Balance',
        columns: ['SKU', 'Qty'],
        keys: ['sku', 'qty'],
        rows: [{ sku: 'A-1', qty: 10 }],
      });
      expect(Buffer.isBuffer(buf)).toBe(true);
      expect(buf.length).toBeGreaterThan(1000);
    });
  });
});
