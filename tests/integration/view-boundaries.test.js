import assert from 'node:assert/strict';
import test from 'node:test';
import { initReindex } from '../../src/views/popup/modules/re-index.js';
import { preserveGlobals } from '../helpers/support.js';

test('reindex popup opens with the selected target and root node', async (t) => {
  preserveGlobals(t, ['browser', 'chrome', 'document']);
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
  globalThis.chrome = globalThis.browser;

  await initReindex({ id: 42, url: 'https://example.test/edit' }, '19.abc');
  assert.equal(button.disabled, false);
  await button.click();

  assert.ok(created, error.textContent);
  const url = new URL(created.url, 'https://extension.test');
  assert.equal(url.pathname, '/views/re-index/re-index.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('rootNodeId'), '19.abc');
});
