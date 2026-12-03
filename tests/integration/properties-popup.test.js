import assert from 'node:assert/strict';
import test from 'node:test';
import { initProperties } from '../../src/views/popup/modules/properties.js';
import { preserveGlobals } from '../helpers/support.js';

async function createHarness(t, createWindow, node = '19.abc_sitePage') {
  preserveGlobals(t, ['browser', 'document']);
  const form = {
    addEventListener(type, handler) {
      this[type] = handler;
    },
  };
  const input = { value: node, focus() {} };
  const error = { textContent: '' };
  const elements = {
    '#properties-form': form,
    '#properties-id-input': input,
    '#current-page-id': {},
    '#current-user-id': {},
    '#properties-online-mode': {},
    '#properties-offline-mode': {},
    "button[type='submit'][value='getProperties']": {},
    'input[name="radio"]:checked': { value: '1' },
    '#error': error,
  };
  globalThis.document = { querySelector: (selector) => elements[selector] ?? null };
  globalThis.browser = {
    i18n: { getMessage: (key) => (key === 'common_errorPrefix' ? 'Error: $1' : key) },
    windows: { create: createWindow },
  };
  await initProperties({ id: 42, url: 'https://example.test/page' }, null);
  return {
    error,
    submit: () => form.submit({ preventDefault() {}, submitter: { value: 'getProperties' } }),
  };
}

test('properties popup opens the selected node and version for the target tab', async (t) => {
  let created;
  const { submit } = await createHarness(t, async (options) => {
    created = options;
  });
  await submit();
  const url = new URL(created.url, 'https://extension.test');

  assert.equal(url.pathname, '/views/properties/properties.html');
  assert.equal(url.searchParams.get('node'), '19.abc_sitePage');
  assert.equal(url.searchParams.get('version'), '1');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
});

test('properties popup preserves special characters in a node ID', async (t) => {
  let created;
  const node = '19.abc&version=0 +#';
  const { submit } = await createHarness(
    t,
    async (options) => {
      created = options;
    },
    node
  );

  await submit();
  const url = new URL(created.url, 'https://extension.test');
  assert.equal(url.searchParams.get('node'), node);
  assert.equal(url.searchParams.get('version'), '1');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
});

test('properties popup displays failures to open its window', async (t) => {
  const { submit, error } = await createHarness(t, async () => {
    throw new Error('window creation denied');
  });
  await submit();

  assert.match(error.textContent, /window creation denied/);
});
