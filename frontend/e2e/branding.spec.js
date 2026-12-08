import { test, expect } from '@playwright/test';

test.describe('White-label branding', () => {
  test('login page loads company branding from public API', async ({ page }) => {
    const brandingRes = await page.request.get('/api/branding');
    expect(brandingRes.ok()).toBeTruthy();
    const json = await brandingRes.json();
    expect(json.success).toBe(true);
    expect(json.data.displayName).toBeTruthy();

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: json.data.displayName })).toBeVisible();
  });

  test('branding API is reachable without authentication', async ({ request }) => {
    const res = await request.get('/api/branding');
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.data).toMatchObject({
      displayName: expect.any(String),
      shortName: expect.any(String),
      legalName: expect.any(String),
      primaryColor: expect.stringMatching(/^#[0-9A-Fa-f]{6}$/),
    });
  test('PWA manifest uses company logo icon endpoints', async ({ request }) => {
    const res = await request.get('/api/branding/manifest');
    expect(res.ok()).toBe(true);
    const manifest = await res.json();
    expect(manifest.icons?.length).toBeGreaterThanOrEqual(2);
    expect(manifest.icons[0].src).toMatch(/\/api\/branding\/pwa-icon\/192/);
    expect(manifest.icons[1].src).toMatch(/\/api\/branding\/pwa-icon\/512/);
  });
});
