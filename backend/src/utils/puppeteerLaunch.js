/**
 * Resolve a Chromium/Chrome executable for Puppeteer PDF generation.
 * Docker/Linux: set PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
 * Windows dev: falls back to installed Chrome or Edge when bundled browser is missing.
 */

const fs = require('fs');
const path = require('path');

function firstExisting(paths) {
  for (const p of paths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

function windowsBrowserCandidates() {
  const localAppData = process.env.LOCALAPPDATA;
  return [
    localAppData && path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
}

function linuxBrowserCandidates() {
  return [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ];
}

function macBrowserCandidates() {
  return [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
}

function resolvePuppeteerExecutable() {
  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath) {
    if (!fs.existsSync(envPath)) {
      throw Object.assign(
        new Error(`PUPPETEER_EXECUTABLE_PATH does not exist: ${envPath}`),
        { statusCode: 503 }
      );
    }
    return envPath;
  }

  try {
    const puppeteer = require('puppeteer');
    const bundled = puppeteer.executablePath?.();
    if (bundled && fs.existsSync(bundled)) return bundled;
  } catch {
    // puppeteer may not expose a bundled browser yet
  }

  const platformCandidates = process.platform === 'win32'
    ? windowsBrowserCandidates()
    : process.platform === 'darwin'
      ? macBrowserCandidates()
      : linuxBrowserCandidates();

  const system = firstExisting(platformCandidates);
  if (system) return system;

  throw Object.assign(
    new Error(
      'PDF engine unavailable: no Chromium/Chrome found. '
      + 'Install Chrome or run `npx puppeteer browsers install chrome` in the backend folder, '
      + 'or set PUPPETEER_EXECUTABLE_PATH.'
    ),
    { statusCode: 503 }
  );
}

function buildPuppeteerLaunchOptions() {
  return {
    headless: true,
    executablePath: resolvePuppeteerExecutable(),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  };
}

module.exports = {
  resolvePuppeteerExecutable,
  buildPuppeteerLaunchOptions,
};
