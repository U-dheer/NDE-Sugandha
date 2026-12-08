const { chromium } = require('playwright');
(async () => {
  const logs = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 6.9271, longitude: 79.8612 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const api = (method, path) => page.evaluate(async ({ method, path }) => {
    const t = sessionStorage.getItem('token') || '';
    const res = await fetch(`/api${path}`, { method, headers: { Authorization: `Bearer ${t}` } });
    return { status: res.status, body: await res.text() };
  }, { method, path });
  const out = (s) => logs.push(`[diag] ${s}`);

  // Rep must be blocked from admin endpoint
  await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle' });
  await page.click('button.nde-tab:has-text("Password")');
  await page.fill('input[autocomplete="username"]', 'fieldrep');
  await page.fill('input[autocomplete="current-password"]', 'Rep@NDE2026!');
  await page.click('button[type="submit"]');
  await page.waitForTimeout(2000);
  const repBlocked = await api('GET', '/admin/visits');
  out(`rep -> /admin/visits: HTTP ${repBlocked.status} (expect 403)`);

  // Admin flow
  await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle' });
  await page.click('button.nde-tab:has-text("Password")');
  await page.fill('input[autocomplete="username"]', 'admin');
  await page.fill('input[autocomplete="current-password"]', 'Admin@NDE2026!');
  await page.click('button[type="submit"]');
  await page.waitForTimeout(2000);
  await page.goto('http://localhost:5173/admin/rep-visits', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  out(`rep selector present: ${await page.locator('select.form-input').count() > 0}`);
  out(`track map container: ${await page.locator('.leaflet-container').count() > 0}`);
  out(`visit list items: ${await page.locator('.rep-visit-item').count()}`);
  out(`geofence badges: ${await page.locator('.badge').count()}`);

  console.log(logs.join('\n'));
  await browser.close();
})();
