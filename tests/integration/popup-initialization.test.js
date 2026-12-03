import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { englishMessages, preserveGlobals } from '../helpers/support.js';

function createHarness(
  t,
  {
    editorError = false,
    editorMissing = false,
    parameterError = false,
    cookieError = false,
    docsError = false,
    locale = 'en',
    messages = englishMessages,
  } = {}
) {
  preserveGlobals(t, ['browser', 'document', 'window', 'fetch']);
  const selectors = [
    '#app',
    '#error',
    '#spinner',
    '#find-login',
    '#reindex-tree',
    '#open-search',
    '#open-docs',
    '#open-options',
    '#properties-form',
    '#properties-id-input',
    '#current-page-id',
    '#current-user-id',
    '#properties-online-mode',
    '#properties-offline-mode',
    "button[type='submit'][value='getProperties']",
    "button[type='submit'][value='getCurrentPage']",
    "button[type='submit'][value='getCurrentUser']",
    '#toggle-profiling',
    '#toggle-jsdebug',
    '#toggle-slimrender',
    '#cookie-consent-prompt',
    '#cookie-consent-prompt-button',
    '#cookie-consent-prompt-help',
  ];
  const elements = Object.fromEntries(
    selectors.map((selector) => [
      selector,
      {
        disabled: true,
        textContent: '',
        innerHTML: '',
        handlers: {},
        classList: { add() {}, remove() {} },
        addEventListener(type, handler) {
          this.handlers[type] = handler;
        },
        focus() {},
      },
    ])
  );
  const context = { pageId: '19.abc', siteId: '2.abc', userIdentityId: '4.abc' };
  if (docsError) delete elements['#open-docs'];
  const tab = {
    id: 42,
    url:
      editorError || editorMissing
        ? 'https://example.test/edit/19.abc/file'
        : 'https://example.test/page',
  };
  globalThis.window = editorError || editorMissing ? {} : { sv: { PageContext: context } };
  globalThis.document = {
    documentElement: {},
    querySelector: (selector) =>
      selector === '#content-frame'
        ? { contentWindow: { sv: { PageContext: context } } }
        : (elements[selector] ?? null),
    querySelectorAll: () => [],
  };
  globalThis.browser = {
    i18n: { getUILanguage: () => 'en', getMessage: (key) => messages[key]?.message ?? '' },
    storage: {
      sync: { get: async () => ({ locale }) },
      session: { set: async () => {} },
    },
    runtime: { getURL: (path) => path },
    tabs: {
      query: async () => [tab],
      get: async () => tab,
      onUpdated: { addListener() {} },
    },
    permissions: {
      contains(_options, callback) {
        if (cookieError) browser.runtime.lastError = { message: 'Cookie access failed' };
        callback(false);
        delete browser.runtime.lastError;
      },
    },
    scripting: {
      async executeScript({ world, func, args }) {
        if (editorError && args.length > 0) throw new Error('Editor access failed');
        if (parameterError && world !== 'MAIN') throw new Error('Parameter access failed');
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async () => ({ ok: true, json: async () => messages });
  return elements;
}

test('a failed popup section reports its error while other sections remain usable', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const elements = createHarness(t, { parameterError: true, cookieError: true });

  await import('../../src/views/popup/popup.js?parameter-failure');

  assert.match(elements['#error'].textContent, /Session parameters.*Parameter access failed/);
  assert.match(elements['#error'].textContent, /Consent cookie.*Cookie access failed/);
  assert.equal(errors.mock.callCount(), 2);
  assert.match(errors.mock.calls[0].arguments[0], /Session parameters/);
  assert.match(errors.mock.calls[1].arguments[0], /Consent cookie/);
  assert.equal(elements["button[type='submit'][value='getProperties']"].disabled, false);
  assert.equal(elements['#open-search'].disabled, false);
  assert.equal(elements['#reindex-tree'].disabled, false);
  assert.ok(elements['#open-docs'].handlers.click);
  assert.ok(elements['#open-options'].handlers.click);
});

test('an editor access failure leaves unrelated popup features usable without guessing the node', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const elements = createHarness(t, { editorError: true });

  await import('../../src/views/popup/popup.js?editor-failure');

  assert.match(elements['#error'].textContent, /Current node.*Editor access failed/);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(elements["button[type='submit'][value='getProperties']"].disabled, false);
  assert.equal(elements["button[type='submit'][value='getCurrentPage']"].disabled, true);
  assert.equal(elements['#reindex-tree'].disabled, true);
  assert.equal(elements['#open-search'].disabled, false);
  assert.equal(elements['#properties-offline-mode'].checked, true);
});

test('an absent editor node is not reported as an access failure', async (t) => {
  const elements = createHarness(t, { editorMissing: true });

  await import('../../src/views/popup/popup.js?editor-node-missing');

  assert.equal(elements['#error'].textContent, '');
  assert.equal(elements["button[type='submit'][value='getCurrentPage']"].disabled, true);
  assert.equal(elements["button[type='submit'][value='getProperties']"].disabled, false);
  assert.equal(elements['#open-search'].disabled, false);
});

test('a documentation initialization failure does not hide earlier errors or block options', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const elements = createHarness(t, { parameterError: true, docsError: true });

  await import('../../src/views/popup/popup.js?docs-failure');

  assert.match(elements['#error'].textContent, /Session parameters.*Parameter access failed/);
  assert.match(elements['#error'].textContent, /Open user guide.*#open-docs/);
  assert.equal(errors.mock.callCount(), 2);
  assert.ok(elements['#open-options'].handlers.click);
});

test('popup initialization errors follow the selected language', async (t) => {
  t.mock.method(console, 'error', () => {});
  const messages = JSON.parse(
    await readFile(new URL('../../src/_locales/sv/messages.json', import.meta.url))
  );
  const elements = createHarness(t, { parameterError: true, locale: 'sv', messages });

  await import('../../src/views/popup/popup.js?swedish-failure');

  assert.match(elements['#error'].textContent, /Sessionsparametrar kunde inte initieras/);
  assert.match(elements['#error'].textContent, /Parameter access failed/);
});
