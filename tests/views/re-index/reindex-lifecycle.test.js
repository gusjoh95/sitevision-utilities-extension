import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cancelReindex,
  previewReindex,
  runReindex,
} from '../../../src/views/re-index/modules/runReindex.js';
import { updateCachedPreviewSummary } from '../../../src/views/re-index/modules/reindexQueue.js';
import { englishMessages, preserveGlobals } from '../../helpers/support.js';

const root = { id: '2.abc', type: 'sv:site', displayName: 'Site', robotsIndex: true };
const options = { includeRobotsIndexFalse: false, apiDelayMs: 0, reindexDelayMs: 0 };

function createHarness(t, { install = true, status = 200, response = [] } = {}) {
  preserveGlobals(t, ['browser', 'document', 'window', 'fetch', 'getComputedStyle']);
  const listeners = new Map();
  const guardMessages = [];
  const requests = [];
  const summary = {};
  const badge = {};
  const container = {
    style: {},
    scrollHeight: 0,
    scrollTop: 0,
    clientHeight: 0,
    getBoundingClientRect: () => ({ top: 0 }),
    appendChild(entry) {
      this.lastElementChild = entry;
    },
  };
  globalThis.window = {
    innerHeight: 600,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
  };
  globalThis.document = {
    body: {},
    getElementById: (id) => (id === 'log-container' ? container : null),
    querySelector(selector) {
      if (selector === '#summary-text') return summary;
      if (selector === '#status-wrapper') return { querySelector: () => badge };
      return null;
    },
    createElement: () => ({ textContent: '' }),
  };
  globalThis.getComputedStyle = () => ({ paddingBottom: '0px' });
  globalThis.browser = {
    i18n: { getMessage: (key) => englishMessages[key]?.message ?? '' },
    runtime: {
      async sendMessage(message) {
        guardMessages.push(message);
        return message.action === 'install' ? { installed: install } : { removed: true };
      },
    },
    scripting: {
      async executeScript({ func, args }) {
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async (input) => {
    requests.push(input);
    return {
      ok: status === 200,
      status,
      statusText: '',
      url: input,
      headers: new Headers(),
      text: async () => JSON.stringify(response),
    };
  };
  return { listeners, guardMessages, requests, badge, container, summary };
}

test('a failed navigation guard prevents reindex requests', async (t) => {
  const { requests, guardMessages, badge } = createHarness(t, { install: false });

  await runReindex(42, 'https://example.test', root, 'token', options);

  assert.equal(guardMessages.length, 1);
  assert.equal(guardMessages[0].type, 'BEFORE_UNLOAD_GUARD');
  assert.equal(guardMessages[0].tabId, 42);
  assert.equal(requests.length, 0);
  assert.equal(badge.className, 'badge badge-error');
});

test('navigation guard is removed after a request fails', async (t) => {
  const { guardMessages, requests, badge, listeners } = createHarness(t, { status: 403 });

  await runReindex(42, 'https://example.test', root, 'token', options);

  assert.equal(requests.length, 1);
  assert.deepEqual(
    guardMessages.map((message) => message.action),
    ['install', 'remove']
  );
  assert.equal(guardMessages[0].guardId, guardMessages[1].guardId);
  assert.equal(badge.className, 'badge badge-error');
  assert.equal(listeners.get('pagehide').size, 0);
});

test('invalid child data is reported as an error in preview and reindex', async (t) => {
  const { guardMessages, badge, summary } = createHarness(t, {
    response: { unexpected: 'response' },
  });

  await previewReindex(42, 'https://example.test', root, options);
  assert.equal(badge.className, 'badge badge-error');
  assert.match(summary.textContent, /Invalid child node response/);

  await runReindex(42, 'https://example.test', root, 'token', options);
  assert.equal(badge.className, 'badge badge-error');
  assert.match(summary.textContent, /Invalid child node response/);
  assert.deepEqual(
    guardMessages.map((message) => message.action),
    ['install', 'remove', 'install', 'remove']
  );
});

test('closing the view requests guard removal while a request is in flight', async (t) => {
  const { listeners, guardMessages } = createHarness(t);
  const fetchResponse = globalThis.fetch;
  let releaseRequest;
  let notifyStarted;
  const started = new Promise((resolve) => {
    notifyStarted = resolve;
  });
  const released = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  globalThis.fetch = async (...args) => {
    notifyStarted();
    await released;
    return fetchResponse(...args);
  };

  const operation = previewReindex(42, 'https://example.test', root, options);
  await Promise.race([
    started,
    operation.then(() => {
      throw new Error('Preview completed without starting the expected request');
    }),
  ]);
  try {
    assert.ok(listeners.get('pagehide'));
    for (const handler of listeners.get('pagehide')) handler();
  } finally {
    releaseRequest();
    await operation;
  }

  assert.deepEqual(
    guardMessages.map((message) => message.action),
    ['install', 'remove']
  );
  assert.equal(guardMessages[0].guardId, guardMessages[1].guardId);
});

for (const { kind, id, cached } of [
  { kind: 'preview', id: '19.abc', cached: false },
  { kind: 'reindex', id: '19.def', cached: false },
  { kind: 'reindex with a cached preview', id: '19.ghi', cached: true },
]) {
  test(`cancellation during guard installation stops ${kind} and permits a later run`, async (t) => {
    const { listeners, guardMessages, requests, badge } = createHarness(t);
    const page = { id, type: 'sv:page', displayName: 'Page', robotsIndex: true };
    if (cached) {
      await previewReindex(42, 'https://example.test', page, options);
      assert.equal(badge.className, 'badge badge-idle');
      requests.length = 0;
      guardMessages.length = 0;
    }

    const sendMessage = browser.runtime.sendMessage;
    let releaseInstall;
    const installationPending = new Promise((resolve) => {
      releaseInstall = resolve;
    });
    browser.runtime.sendMessage = async (message) => {
      if (message.action === 'install') await installationPending;
      return sendMessage(message);
    };
    const run = () =>
      kind === 'preview'
        ? previewReindex(42, 'https://example.test', page, options)
        : runReindex(42, 'https://example.test', page, 'token', options);

    const operation = run();
    cancelReindex();
    releaseInstall();
    await operation;

    assert.equal(requests.length, 0);
    assert.equal(badge.className, 'badge badge-warn');
    assert.deepEqual(
      guardMessages.map((message) => message.action),
      ['install', 'remove']
    );
    assert.equal(guardMessages[0].guardId, guardMessages[1].guardId);
    assert.equal(listeners.get('pagehide').size, 0);

    await run();
    assert.ok(requests.length > 0);
    assert.equal(badge.className, kind === 'preview' ? 'badge badge-idle' : 'badge badge-success');
    assert.deepEqual(
      guardMessages.map((message) => message.action),
      ['install', 'remove', 'install', 'remove']
    );
    assert.equal(guardMessages[2].guardId, guardMessages[3].guardId);
  });
}

test('previews and reindex replace the logger resize listener', async (t) => {
  const { listeners, container, badge } = createHarness(t);

  await previewReindex(42, 'https://example.test', root, options);
  await previewReindex(42, 'https://example.test', root, options);
  await runReindex(42, 'https://example.test', root, 'token', options);

  assert.equal(badge.className, 'badge badge-success');
  assert.equal(listeners.get('resize')?.size, 1);
  window.innerHeight = 800;
  for (const handler of listeners.get('resize') ?? []) handler();
  assert.equal(container.style.maxHeight, '776px');
});

test('cached preview can update its log after a later guard installation fails', async (t) => {
  const { listeners, container, summary } = createHarness(t);
  const hiddenPage = { id: '19.abc', type: 'sv:page', displayName: 'Hidden', robotsIndex: false };

  await previewReindex(42, 'https://example.test', hiddenPage, options);
  browser.runtime.sendMessage = async () => ({ installed: false });
  await runReindex(42, 'https://example.test', hiddenPage, 'token', options);

  assert.equal(updateCachedPreviewSummary(true), true);
  assert.match(summary.textContent, /1 discovered; 1 to reindex; 0 to skip due to robotsIndex=false/);
  assert.match(container.lastElementChild.textContent, /1 discovered; 1 to reindex/);
  assert.equal(listeners.get('resize')?.size, 1);
  window.innerHeight = 800;
  for (const handler of listeners.get('resize') ?? []) handler();
  assert.equal(container.style.maxHeight, '776px');
});
