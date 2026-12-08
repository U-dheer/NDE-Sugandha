const { chromium } = require('playwright');
(async () => {
  const logs = [];
  const browser = await chromium.launch();
  const context = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 6.9271, longitude: 79.8612 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  try {
    await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle' });
    await page.click('button.nde-tab:has-text("Password")');
    await page.fill('input[autocomplete="username"]', 'fieldrep');
    await page.fill('input[autocomplete="current-password"]', 'Rep@NDE2026!');
    await page.click('button[type="submit"]');
    await page.waitForSelector('a[href="/rep/visits"], text=My Visits', { timeout: 15000 }).catch(() => {});
    await page.goto('http://localhost:5173/rep/visits', { waitUntil: 'networkidle' });
    await page.waitForSelector('button:has-text("All")', { timeout: 15000 });
    await page.click('button:has-text("All")');
    await page.waitForTimeout(1200);
    const link = page.locator('.rep-visit-map-link').first();
    const cnt = await link.count();
    logs.push(`[diag] map links=${cnt}`);
    if (cnt > 0) {
      const svgBox = await link.locator('svg').first().boundingBox();
      const txtBox = await link.evaluate(el => { const t = el.lastChild; const r = t.getBoundingClientRect(); return { top: r.top, h: r.height }; });
      const linkBox = await link.boundingBox();
      const svgCenter = svgBox.y + svgBox.height / 2;
      const txtCenter = txtBox.top + txtBox.h / 2;
      logs.push(`[diag] text="${await link.innerText()}"`);
      logs.push(`[diag] svgCenter=${Math.round(svgCenter)}, textCenter=${Math.round(txtCenter)}, diff=${Math.round(Math.abs(svgCenter - txtCenter))}`);
      logs.push(`[diag] icon aligned with text: ${Math.abs(svgCenter - txtCenter) <= 2}`);
      logs.push(`[diag] link height=${Math.round(linkBox.height)} (single line expected <=28)`);
    }
  } catch (e) { logs.push(`[diag-error] ${e.message}`); }
  console.log(logs.join('\n'));
  await browser.close();
})();
