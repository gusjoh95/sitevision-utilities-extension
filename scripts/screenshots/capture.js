import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installBrowserMock } from './browser-mock.js';
import { nodeId, origin, pageContext, siteId, siteResponse } from './fixtures.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sourceRoot = path.join(root, 'src');
const manifest = JSON.parse(await readFile(path.join(sourceRoot, 'manifest.chrome.json'), 'utf8'));
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const match = arg.match(/^--(locale|theme|size|view)=(.+)$/);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    return [match[1], match[2]];
  })
);
const locale = args.locale ?? 'en';
const theme = args.theme ?? 'light';
const size = args.size ?? '640x400';
if (!['en', 'sv'].includes(locale)) throw new Error('Locale must be en or sv.');
if (!['light', 'dark'].includes(theme)) throw new Error('Theme must be light or dark.');
if (!['640x400', '1280x800'].includes(size)) throw new Error('Unsupported screenshot size.');
const [width, height] = size.split('x').map(Number);
const output = path.join(root, 'assets', 'store', 'generated', size, locale, theme);
const common = { origin, anchorTabId: '42' };
const scenarios = [
  { name: 'popup', view: 'popup', ready: '#toggle-profiling:enabled' },
  {
    name: 'popup-cookies',
    view: 'popup',
    ready: '#cookie-consent-info:not([hidden])',
    action: 'cookies',
  },
  {
    name: 'properties',
    view: 'properties',
    params: { ...common, node: nodeId },
    ready: '.json-id',
  },
  { name: 'options', view: 'options', ready: '#save:enabled' },
  { name: 'find-login', view: 'find-login', params: common, ready: '.badge-success' },
  {
    name: 're-index',
    view: 're-index',
    params: { ...common, rootNodeId: nodeId },
    ready: '#preview-reindex-btn:enabled',
  },
  {
    name: 're-index-preview',
    view: 're-index',
    params: { ...common, rootNodeId: nodeId },
    ready: '#preview-reindex-btn:enabled',
    action: 'preview',
  },
  {
    name: 'search',
    view: 'search',
    params: { ...common, siteId },
    ready: '#search-submit:enabled',
    action: 'search',
  },
  { name: 'docs', view: 'docs', ready: '#content-wrapper h1, #content-wrapper h2' },
  { name: 'changelog', view: 'changelog', ready: '#content-wrapper h2' },
];
if (args.view && !scenarios.some(({ name }) => name === args.view)) {
  throw new Error(
    `Unknown view: ${args.view}. Available: ${scenarios.map(({ name }) => name).join(', ')}`
  );
}

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const failures = [];
const browser = await chromium.launch();
try {
  await mkdir(output, { recursive: true });
  for (const scenario of scenarios.filter(({ name }) => !args.view || name === args.view)) {
    const viewWidth = scenario.view === 'popup' ? 320 : scenario.view === 'properties' ? 1000 : 800;
    const context = await browser.newContext({
      viewport: { width: viewWidth, height: 600 },
      deviceScaleFactor: width / 640,
      locale: locale === 'sv' ? 'sv-SE' : 'en-US',
      timezoneId: 'Europe/Stockholm',
      colorScheme: theme,
      serviceWorkers: 'block',
    });
    const errors = [];
    try {
      await context.addInitScript(installBrowserMock, {
        locale,
        theme,
        origin,
        pageContext,
        version: manifest.version,
        cookiePermission: scenario.name === 'popup-cookies',
      });
      await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        try {
          if (url.origin === 'https://extension.test' && request.method() === 'GET') {
            const filename = path.resolve(sourceRoot, `.${decodeURIComponent(url.pathname)}`);
            if (!filename.startsWith(`${sourceRoot}${path.sep}`))
              throw new Error('Invalid resource path');
            const body = await readFile(filename);
            await route.fulfill({
              status: 200,
              contentType: mimeTypes[path.extname(filename)] ?? 'application/octet-stream',
              body,
            });
          } else if (url.origin === origin && request.method() === 'OPTIONS') {
            await route.fulfill({
              status: 204,
              headers: {
                'access-control-allow-origin': '*',
                'access-control-allow-methods': 'GET, OPTIONS',
                'access-control-allow-headers': '*',
              },
            });
          } else if (url.origin === origin) {
            const response = siteResponse(url.href, request.method());
            await route.fulfill({
              status: 200,
              ...response,
              headers: { 'access-control-allow-origin': '*' },
            });
          } else {
            throw new Error(`Blocked unexpected request: ${request.method()} ${url.href}`);
          }
        } catch (error) {
          errors.push(error.message);
          await route.abort();
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      const query = new URLSearchParams(scenario.params);
      await page.goto(
        `https://extension.test/views/${scenario.view}/${scenario.view}.html?${query}`
      );
      await page.locator(scenario.ready).first().waitFor({ state: 'visible' });
      if (scenario.view === 'popup') {
        const contentHeight = await page.evaluate(() =>
          Math.ceil(document.body.getBoundingClientRect().height)
        );
        await page.setViewportSize({
          width: viewWidth,
          height: Math.min(600, Math.max(25, contentHeight)),
        });
      }
      if (scenario.action === 'cookies') {
        await page.locator('#cookie-consent-wrapper').scrollIntoViewIfNeeded();
      }
      if (scenario.action === 'preview') {
        await page.locator('#preview-reindex-btn').click();
        await page.locator('#log-container .log-success').waitFor();
        await page.locator('#preview-reindex-btn:enabled').waitFor();
      }
      if (scenario.action === 'search') {
        await page.locator('#search-submit').click();
        await page
          .locator('#search-results')
          .getByText('Welcome to Example', { exact: false })
          .waitFor();
        await page.locator('#search-results').scrollIntoViewIfNeeded();
      }
      if (
        scenario.view === 'docs' &&
        (await page.locator('#content-wrapper').getByText('User guide unavailable').count())
      ) {
        throw new Error('The user guide could not be loaded.');
      }
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement?.blur());
      await page.evaluate(() => document.fonts.ready);
      const visibleError = await page.locator('#error').allTextContents();
      if (visibleError.some((text) => text.trim()))
        errors.push(`View error: ${visibleError.join(' ')}`);
      if (errors.length) throw new Error(errors.join('\n'));
      const filename = path.join(output, `${scenario.name}.png`);
      const viewImage = await page.screenshot({ animations: 'disabled' });
      const viewHeight = page.viewportSize().height;
      const scale = Math.min(1, 608 / viewWidth, 368 / viewHeight);
      const stage = await context.newPage();
      await stage.setViewportSize({ width: 640, height: 400 });
      const background = theme === 'light' ? '#333333' : '#e6e6e6';
      await stage.setContent(`
        <style>
          html, body { margin: 0; width: 100%; height: 100%; }
          body { display: grid; place-items: center; background: ${background}; }
          img { width: ${viewWidth * scale}px; height: ${viewHeight * scale}px;
                box-shadow: 0 2px 12px #0005; }
        </style>
        <img alt="" src="data:image/png;base64,${viewImage.toString('base64')}">
      `);
      await stage.locator('img').evaluate((image) => image.decode());
      await stage.screenshot({ path: filename, animations: 'disabled' });
      const image = await readFile(filename);
      if (image.readUInt32BE(16) !== width || image.readUInt32BE(20) !== height) {
        throw new Error(`Unexpected screenshot dimensions: ${filename}`);
      }
      console.log(path.relative(root, filename));
    } catch (error) {
      failures.push(
        `${scenario.name}: ${error.message}${errors.length ? `\n${errors.join('\n')}` : ''}`
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
if (failures.length) throw new Error(`Screenshot capture failed:\n${failures.join('\n')}`);
