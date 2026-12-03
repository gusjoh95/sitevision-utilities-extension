import assert from 'node:assert/strict';
import test from 'node:test';
import { targetTab } from '../../src/api/index.js';
import { initFindLogin } from '../../src/views/popup/modules/find-login.js';
import { initReindex } from '../../src/views/popup/modules/re-index.js';
import { englishMessages, preserveGlobals } from '../helpers/support.js';

test('reindex popup opens with the selected target and root node', async (t) => {
  preserveGlobals(t, ['browser', 'chrome', 'document']);
  delete globalThis.chrome;
  let created;
  const button = {
    addEventListener(type, handler) {
      this[type] = handler;
    },
  };
  const error = { textContent: '' };
  globalThis.document = {
    querySelector: (selector) => ({ '#reindex-tree': button, '#error': error })[selector] ?? null,
  };
  globalThis.browser = {
    i18n: { getMessage: (key) => key },
    windows: {
      async create(options) {
        created = options;
      },
    },
  };
  const rootNodeId = '19.abc&test=1 +#';
  await initReindex({ id: 42, url: 'https://example.test/edit' }, rootNodeId);
  assert.equal(button.disabled, false);
  await button.click();

  assert.ok(created, error.textContent);
  const url = new URL(created.url, 'https://extension.test');
  assert.equal(url.pathname, '/views/re-index/re-index.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('rootNodeId'), rootNodeId);
});

test('find login popup opens with the selected target', async (t) => {
  preserveGlobals(t, ['browser', 'document']);
  let created;
  const button = {
    addEventListener(type, handler) {
      this[type] = handler;
    },
  };
  const error = { textContent: '' };
  globalThis.document = {
    querySelector: (selector) => ({ '#find-login': button, '#error': error })[selector] ?? null,
  };
  globalThis.browser = {
    i18n: { getMessage: (key) => key },
    windows: {
      async create(options) {
        created = options;
      },
    },
  };

  await initFindLogin({ id: 42, url: 'https://example.test:8443/page' });
  await button.click();

  assert.ok(created, error.textContent);
  const url = new URL(created.url, 'https://extension.test');
  assert.equal(url.pathname, '/views/find-login/find-login.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test:8443');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
});

test('target context accepts HTTP origins and rejects malformed origins or tab IDs', () => {
  assert.equal(targetTab.isValidTargetContext('https://example.test:8443', '42'), true);
  assert.equal(targetTab.isValidTargetContext('http://localhost:3000', '1'), true);
  for (const [origin, tabId] of [
    ['', '42'],
    ['not a URL', '42'],
    ['file:///tmp', '42'],
    ['https://example.test/path', '42'],
    ['https://example.test', ''],
    ['https://example.test', '0'],
    ['https://example.test', '1e2'],
    ['https://example.test', '9007199254740992'],
  ]) {
    assert.equal(targetTab.isValidTargetContext(origin, tabId), false);
  }
});

for (const view of ['find-login', 're-index']) {
  test(`${view} view rejects an invalid target before registering or making requests`, async (t) => {
    preserveGlobals(t, ['window', 'document', 'browser', 'fetch']);
    const elements = new Map();
    let registrations = 0;
    let requests = 0;
    globalThis.window = {
      location: {
        search: '?origin=https%3A%2F%2Fexample.test&anchorTabId=1e2&rootNodeId=19.abc',
      },
    };
    globalThis.document = {
      documentElement: {},
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, { textContent: '' });
        return elements.get(selector);
      },
      querySelectorAll: () => [],
    };
    globalThis.browser = {
      storage: { sync: { get: async (defaults) => ({ ...defaults, locale: 'en' }) } },
      i18n: { getUILanguage: () => 'en', getMessage: () => '' },
      runtime: {
        getURL: (path) => path,
        sendMessage() {
          registrations++;
        },
      },
      scripting: {
        executeScript() {
          requests++;
          throw new Error('Unexpected request');
        },
      },
    };
    globalThis.fetch = async (input) => {
      assert.equal(input, '_locales/en/messages.json');
      return { ok: true, json: async () => englishMessages };
    };

    await import(`../../src/views/${view}/${view}.js?invalid-target`);

    assert.match(elements.get('#error').textContent, /site address or target tab.*invalid/i);
    assert.equal(registrations, 0);
    assert.equal(requests, 0);
  });
}
