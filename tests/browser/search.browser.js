import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright';
import { ANY, getMessageText, messagePattern, tagged } from '../helpers/support.js';
import { createExtensionFixture } from './extensionFixture.js';

const test = tagged('browser');
const origin = 'https://sitevision.example.test';
const siteId = '2.abc';
const sourceRoot = fileURLToPath(new URL('../../src', import.meta.url));
const mimeTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

for (const [name, engine] of [
  ['Chromium', chromium],
  ['Firefox', firefox],
]) {
  test(`${name} validates and searches the real view`, async (t) => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const context = await browser.newContext();
    await context.addInitScript((targetOrigin) => {
      const event = { addListener() {}, removeListener() {} };
      window.browser = {
        i18n: { getUILanguage: () => 'en', getMessage: () => '' },
        storage: { sync: { get: async (defaults) => defaults } },
        runtime: {
          getURL: (value) => new URL(value.replace(/^\//, ''), 'https://extension.test/').href,
          sendMessage: async () => ({}),
          onMessage: event,
        },
        tabs: { get: async () => ({ id: 42, url: `${targetOrigin}/page` }) },
        scripting: {
          executeScript: async ({ func, args }) => [{ result: await func(...args) }],
        },
      };
    }, origin);
    const errors = [];
    /** @type {URL[]} */
    const searchRequests = [];
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      try {
        if (url.origin === 'https://extension.test' && request.method() === 'GET') {
          const relativePath = `.${decodeURIComponent(url.pathname).replaceAll('/', path.sep)}`;
          const filename = path.resolve(sourceRoot, relativePath);
          if (!filename.startsWith(`${sourceRoot}${path.sep}`)) throw new Error('Invalid path');
          await route.fulfill({
            status: 200,
            contentType: mimeTypes[path.extname(filename)] ?? 'application/octet-stream',
            body: await readFile(filename),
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
        } else if (
          url.origin === origin &&
          url.pathname.includes('/1/0/') &&
          url.pathname.endsWith('/nodes')
        ) {
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: '{}',
          });
        } else if (url.origin === origin && request.method() === 'GET') {
          let data;
          if (url.pathname.endsWith('_indexRepository/nodes')) {
            data = [{ id: '303.online', name: 'Online', type: 'sv:nodeIndex' }];
          } else if (url.pathname.endsWith('/303.online/search')) {
            searchRequests.push(url);
            data = [{ id: '19.abc' }, { id: '19.def' }];
          } else {
            throw new Error(`Unexpected Sitevision request: ${url.href}`);
          }

          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(data),
            headers: { 'access-control-allow-origin': '*' },
          });
        } else {
          throw new Error(`Unexpected request: ${request.method()} ${url.href}`);
        }
      } catch (error) {
        errors.push(error.message);
        await route.abort();
      }
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const params = new URLSearchParams({ origin, anchorTabId: '42', siteId, version: '1' });
    await page.goto(`https://extension.test/views/search/search.html?${params}`);
    await page.locator('#search-submit:enabled').waitFor();

    await page.locator('#search-query').fill('');
    await page.locator('#search-submit').click();
    assert.equal(
      await page.locator('#search-query').evaluate((element) => element.validationMessage),
      getMessageText('en', 'search_queryRequired')
    );

    await page.locator('#search-query').fill('*:*');
    await page.locator('#search-add-sort').click();
    await page.locator('#search-submit').click();
    const sortField = page.locator('#search-sort-rows input');
    assert.equal(
      await sortField.evaluate((element) => element.validationMessage),
      getMessageText('en', 'search_sortFieldRequired')
    );
    await sortField.fill('name.sortable');
    await page.locator('#search-submit').click();
    await page
      .locator('#search-result-badge')
      .filter({ hasText: getMessageText('en', 'search_badgeCurrent') })
      .waitFor();
    const status = await page.locator('#search-status').textContent();
    assert.match(status, messagePattern('en', 'search_results', ['2', ANY]));
    assert.equal(JSON.parse(await page.locator('#search-results').textContent()).length, 2);
    assert.equal(searchRequests.length, 1);
    assert.equal(searchRequests[0].pathname, '/rest-api/1/1/303.online/search');
    assert.equal(searchRequests[0].searchParams.get('format'), 'json');
    const searchOptions = JSON.parse(searchRequests[0].searchParams.get('json'));
    assert.equal(searchOptions.query, '*:*');
    assert.deepEqual(searchOptions.sortFields, [{ name: 'name.sortable', desc: false }]);
    assert.equal(
      await page.locator('#search-request-url').getAttribute('href'),
      searchRequests[0].href
    );

    await page.locator('input[name="version"][value="0"]').check();
    await page.locator('#error:not(:empty)').waitFor();
    assert.equal(await page.locator('#search-status').textContent(), status);
    assert.equal(
      await page.locator('#search-result-badge').textContent(),
      getMessageText('en', 'search_badgeStale')
    );
    await page.locator('input[name="version"][value="1"]').check();
    await page
      .locator('#search-result-badge')
      .filter({ hasText: getMessageText('en', 'search_badgeCurrent') })
      .waitFor();
    assert.equal(await page.locator('#search-status').textContent(), status);
    assert.equal(searchRequests.length, 1);
    assert.deepEqual(errors, []);
  });
}

test('Chromium runs the installed extension with active-tab access', async (t) => {
  const fixture = await createExtensionFixture(t);
  const view = await fixture.openView('search', { siteId, version: '1' });
  await view.locator('#search-submit:enabled').waitFor();
  await view.locator('#search-submit').click();
  await view.locator('#search-results:not(:empty)').waitFor();
  assert.deepEqual(JSON.parse(await view.locator('#search-results').textContent()), [
    { id: '19.abc' },
  ]);
  assert.equal(await view.locator('#error').textContent(), '');
});
