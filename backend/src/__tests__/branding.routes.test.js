const path = require('path');
require('dotenv').config({
  path: path.resolve(__dirname, '../../../', `.env.${process.env.NODE_ENV || 'development'}`),
});
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-jwt-refresh-secret';

const request = require('supertest');
const { signAccessToken } = require('../utils/jwt');
const pool = require('./testMocks/db');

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

const app = require('../app');

function authHeader(role) {
  const token = signAccessToken({ id: 1, username: 'testuser', role });
  return `Bearer ${token}`;
}

function setupDbHandlers(overrides = {}) {
  const profileRow = { ...DEFAULT_ROW, ...overrides };
  pool.setQueryHandler(async (sql, params) => {
    if (sql.includes('FROM users u')) {
      return { rows: [{ is_locked: false, is_active: true, role: params ? 'super_admin' : 'super_admin' }] };
    }
    if (sql.includes('FROM system_settings')) {
      return { rows: [] };
    }
    if (sql.includes('company_profile')) {
      if (sql.trimStart().startsWith('UPDATE')) {
        if (params?.[0] && String(params[0]).startsWith('branding/')) {
          profileRow.logo_path = params[0];
        }
        if (params?.[0] === 'Test Corp' || (params && params.includes('Test Corp'))) {
          profileRow.display_name = 'Test Corp';
        }
        profileRow.updated_at = new Date('2026-06-17T12:00:00.000Z');
        return { rows: [], rowCount: 1 };
      }
      return { rows: [profileRow] };
    }
    return { rows: [] };
  });
}

describe('branding routes', () => {
  beforeEach(() => {
    vi.resetModules();
    pool.resetQueryHandler();
    setupDbHandlers();
    const { invalidateBrandingCache } = require('../services/branding.service');
    invalidateBrandingCache();
  });

  it('GET /api/branding returns default profile without auth', async () => {
    const res = await request(app).get('/api/branding');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      displayName: 'NDE',
      shortName: 'NDE',
      legalName: 'Niolla Distributed Engine (NDE)',
    });
    expect(res.body.data.primaryColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('PATCH /api/branding without auth returns 401', async () => {
    const res = await request(app)
      .patch('/api/branding')
      .send({ displayName: 'Test Corp' });
    expect(res.status).toBe(401);
  });

  it('PATCH /api/branding rejects non-super_admin roles', async () => {
    const res = await request(app)
      .patch('/api/branding')
      .set('Authorization', authHeader('admin'))
      .send({ displayName: 'Test Corp' });
    expect(res.status).toBe(403);
  });

    it('PATCH /api/branding updates profile for super_admin', async () => {
    const profileRow = { ...DEFAULT_ROW };
    pool.setQueryHandler(async (sql, params) => {
      if (sql.includes('FROM users u')) {
        return { rows: [{ is_locked: false, is_active: true, role: 'super_admin' }] };
      }
      if (sql.includes('FROM system_settings')) {
        return { rows: [] };
      }
      if (sql.includes('company_profile')) {
        if (sql.trimStart().startsWith('UPDATE')) {
          if (params?.includes('Test Corp')) {
            profileRow.display_name = 'Test Corp';
          }
          profileRow.updated_at = new Date('2026-06-17T12:00:00.000Z');
          return { rows: [], rowCount: 1 };
        }
        return { rows: [profileRow] };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .patch('/api/branding')
      .set('Authorization', authHeader('super_admin'))
      .send({ displayName: 'Test Corp' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.displayName).toBe('Test Corp');
  });

  it('POST /api/branding/logo stores logo for super_admin', async () => {
    pool.setQueryHandler(async (sql) => {
      if (sql.includes('FROM users u')) {
        return { rows: [{ is_locked: false, is_active: true, role: 'super_admin' }] };
      }
      if (sql.includes('FROM system_settings')) {
        return { rows: [] };
      }
      if (sql.includes('company_profile')) {
        if (sql.trimStart().startsWith('UPDATE')) {
          return { rows: [], rowCount: 1 };
        }
        return {
          rows: [{
            ...DEFAULT_ROW,
            logo_path: 'branding/logo.png',
            updated_at: new Date('2026-06-17T12:00:00.000Z'),
          }],
        };
      }
      return { rows: [] };
    });

    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const res = await request(app)
      .post('/api/branding/logo')
      .set('Authorization', authHeader('super_admin'))
      .attach('logo', png, 'test-logo.png');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.logoUrl).toContain('/api/branding/logo');
  });
});
