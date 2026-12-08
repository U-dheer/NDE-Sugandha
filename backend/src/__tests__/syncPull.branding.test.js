const path = require('path');
require('dotenv').config({
  path: path.resolve(__dirname, '../../../', `.env.${process.env.NODE_ENV || 'development'}`),
});
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});


const { pullChanges } = require('../services/syncPull.service');

describe('syncPull branding delta', () => {
  it('includes branding when since is before profile update', async () => {
    const result = await pullChanges({
      since: '2000-01-01T00:00:00.000Z',
      user: { id: 1, role: 'sales_rep', salesperson_id: 1 },
    });
    expect(result.success).toBe(true);
    expect(result.branding).toBeTruthy();
    expect(result.branding.profile.displayName).toBeTruthy();
    expect(result.branding.updatedAt).toBeTruthy();
  });

  it('omits branding when since is after profile update', async () => {
    const result = await pullChanges({
      since: '2099-12-31T23:59:59.999Z',
      user: { id: 1, role: 'sales_rep', salesperson_id: 1 },
    });
    expect(result.success).toBe(true);
    expect(result.branding).toBeUndefined();
  });
});
