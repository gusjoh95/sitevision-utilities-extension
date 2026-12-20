import assert from 'node:assert/strict';
import test from 'node:test';
import { walkNodeTree } from '../../../src/views/re-index/modules/treeWalker.js';
import {
  cancelReindex,
  previewReindexQueue as executePreviewQueue,
  resetReindexCancellation,
  runReindexQueue as executeReindexQueue,
  updateCachedPreviewSummary,
} from '../../../src/views/re-index/modules/reindexQueue.js';
import { englishMessages, preserveGlobals } from '../../helpers/support.js';

const root = { id: '2.abc', type: 'sv:site', displayName: 'Site', robotsIndex: true };

function previewReindexQueue(params) {
  resetReindexCancellation();
  return executePreviewQueue(params);
}

function runReindexQueue(params) {
  resetReindexCancellation();
  return executeReindexQueue(params);
}

function createHarness(t) {
  preserveGlobals(t, ['browser', 'document', 'fetch']);

  const requests = [];
  let executingTabId;
  const badge = {};
  const summary = {};
  const logger = {
    log() {},
    append() {},
  };
  const children = {
    '2.abc': [
      { id: '20.abc', type: 'sv:folder', properties: { displayName: 'Folder' } },
      { id: '22.abc', type: 'sv:file', properties: { displayName: 'File' } },
    ],
    '20.abc': [
      {
        id: '19.def',
        type: 'sv:page',
        properties: { displayName: 'Hidden', robotsIndex: false },
      },
    ],
    '19.def': [],
    '2.def': [],
  };
  globalThis.browser = {
    i18n: { getMessage: (key) => englishMessages[key]?.message ?? '' },
    scripting: {
      async executeScript({ target, func, args }) {
        executingTabId = target.tabId;
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.document = {
    querySelector(selector) {
      if (selector === '#summary-text') return summary;
      if (selector === '#status-wrapper') return { querySelector: () => badge };
      return null;
    },
  };
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    requests.push({
      url,
      method: options.method ?? 'GET',
      headers: options.headers,
      tabId: executingTabId,
    });
    const id = url.pathname.split('/')[4];
    if (options.method !== 'PUT' && !(id in children)) {
      throw new Error(`Unexpected child request: ${id}`);
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      url: url.href,
      headers: new Headers(),
      async text() {
        return JSON.stringify(children[id] ?? []);
      },
    };
  };
  return { requests, logger, badge, summary, children };
}

function params(logger, overrides = {}) {
  return {
    tabId: 42,
    origin: 'https://example.test',
    rootNode: root,
    logger,
    apiDelayMs: 0,
    reindexDelayMs: 0,
    csrfToken: 'test-token',
    ...overrides,
  };
}

test('tree walker visits depth first and skips duplicate IDs and cycles', async () => {
  const visited = [];
  const first = { id: '19.abc', type: 'sv:page', displayName: 'First', robotsIndex: true };
  const second = { id: '19.def', type: 'sv:page', displayName: 'Second', robotsIndex: true };
  const nodes = {
    '2.abc': [first, second],
    '19.abc': [second, root],
    '19.def': [],
  };
  const result = await walkNodeTree({
    rootNode: root,
    getChildren: async (id) => nodes[id],
    isCancelled: () => false,
    onNode(node) {
      assert.ok(!visited.includes(node.id), `Visited ${node.id} more than once`);
      visited.push(node.id);
    },
  });

  assert.deepEqual(visited, ['2.abc', '19.abc', '19.def']);
  assert.equal(result.reason, 'completed');
});

test('preview traverses containers and replay honors the current robotsIndex option', async (t) => {
  const { requests, logger, badge, summary, children } = createHarness(t);
  const result = await previewReindexQueue(params(logger));

  assert.equal(result.reason, 'completed');
  assert.deepEqual(
    result.nodes.map((node) => node.id),
    ['2.abc', '20.abc', '19.def', '22.abc']
  );
  assert.equal(requests.filter((request) => request.method === 'PUT').length, 0);

  const discoveryCount = requests.length;
  assert.match(summary.textContent, /4 discovered; 1 to reindex; 1 to skip due to robotsIndex=false/);
  assert.equal(updateCachedPreviewSummary(true), true);
  assert.match(summary.textContent, /4 discovered; 2 to reindex; 0 to skip due to robotsIndex=false/);
  assert.equal(updateCachedPreviewSummary(false), true);
  assert.match(summary.textContent, /4 discovered; 1 to reindex; 1 to skip due to robotsIndex=false/);
  assert.equal(updateCachedPreviewSummary(true), true);
  await runReindexQueue(params(logger, { includeRobotsIndexFalse: true }));
  assert.equal(requests.filter((request) => request.method === 'GET').length, discoveryCount);
  assert.deepEqual(
    requests.filter((request) => request.method === 'PUT').map((request) => request.url.pathname),
    ['/edit-api/1/19.def/19.def/reindexNode/19.def', '/edit-api/1/22.abc/22.abc/reindexNode/22.abc']
  );
  assert.ok(requests.every((request) => request.tabId === 42));
  assert.ok(
    requests
      .filter((request) => request.method === 'PUT')
      .every((request) => request.headers['x-csrf-token'] === 'test-token')
  );
  assert.ok(requests.every((request) => request.method === 'GET' || request.method === 'PUT'));
  assert.equal(children['20.abc'][0].properties.robotsIndex, false);
  assert.equal(badge.className, 'badge badge-success');
});

test('reindex skips robotsIndex=false by default while traversing its descendants', async (t) => {
  const { requests, logger, children } = createHarness(t);
  children['19.def'] = [
    { id: '22.def', type: 'sv:file', properties: { displayName: 'Child file' } },
  ];
  await runReindexQueue(params(logger));

  assert.deepEqual(
    requests.filter((request) => request.method === 'PUT').map((request) => request.url.pathname),
    ['/edit-api/1/22.def/22.def/reindexNode/22.def', '/edit-api/1/22.abc/22.abc/reindexNode/22.abc']
  );
  assert.ok(requests.some((request) => request.url.pathname.includes('/19.def/nodes')));
});

test('cached previews are not reused for a different tab, origin, or root', async (t) => {
  const { requests, logger } = createHarness(t);
  const alternatives = [
    { tabId: 43 },
    { origin: 'https://other.test' },
    { rootNode: { ...root, id: '2.def' } },
  ];

  for (const alternative of alternatives) {
    await previewReindexQueue(params(logger));
    const before = requests.length;
    await runReindexQueue(params(logger, alternative));
    assert.ok(requests.slice(before).some((request) => request.method === 'GET'));
  }
});

test('cancellation during preview stops traversal and prevents reuse of an incomplete preview', async (t) => {
  const { requests, logger } = createHarness(t);
  const fetchResponse = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const result = await fetchResponse(...args);
    cancelReindex();
    return result;
  };

  const result = await previewReindexQueue(params(logger));
  assert.equal(result.reason, 'cancelled');
  assert.equal(requests.length, 1);
  assert.equal(updateCachedPreviewSummary(false), false);

  globalThis.fetch = fetchResponse;
  await runReindexQueue(params(logger));
  assert.ok(requests.slice(1).some((request) => request.method === 'GET'));
});

test('a completed preview is consumed by the first reindex run', async (t) => {
  const { requests, logger } = createHarness(t);
  await previewReindexQueue(params(logger));
  await runReindexQueue(params(logger));
  const before = requests.length;

  await runReindexQueue(params(logger));

  assert.ok(requests.slice(before).some((request) => request.method === 'GET'));
});

test('cancellation during a reindex request prevents further requests', async (t) => {
  const { requests, logger, badge } = createHarness(t);
  const fetchResponse = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const response = await fetchResponse(...args);
    if (args[1].method === 'PUT') cancelReindex();
    return response;
  };

  await runReindexQueue(params(logger, { includeRobotsIndexFalse: true }));

  assert.equal(requests.filter((request) => request.method === 'PUT').length, 1);
  assert.equal(badge.className, 'badge badge-warn');
});

test('REST and reindex delays are independent and honor updated settings', async (t) => {
  const { logger } = createHarness(t);
  preserveGlobals(t, ['performance', 'setTimeout']);
  let now = 0;
  let reindexDelay = 100;
  const calls = [];
  globalThis.performance = { now: () => now };
  globalThis.setTimeout = (callback, delay) => {
    now += delay;
    queueMicrotask(callback);
    return 0;
  };
  const fetchResponse = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const method = args[1].method ?? 'GET';
    calls.push({ method, at: now });
    const response = await fetchResponse(...args);
    if (method === 'PUT') reindexDelay = 300;
    return response;
  };

  await runReindexQueue(
    params(logger, {
      includeRobotsIndexFalse: true,
      apiDelayMs: 125,
      reindexDelayMs: () => reindexDelay,
    })
  );

  const restCalls = calls.filter((call) => call.method === 'GET');
  const reindexCalls = calls.filter((call) => call.method === 'PUT');
  assert.equal(restCalls.length, 3);
  assert.equal(reindexCalls.length, 2);
  assert.ok(
    restCalls.every((call, index) => index === 0 || call.at - restCalls[index - 1].at >= 125)
  );
  assert.ok(reindexCalls[1].at - reindexCalls[0].at >= 300);
});

test('cancellation while waiting prevents the next request', async (t) => {
  const { logger, requests, badge } = createHarness(t);
  preserveGlobals(t, ['performance', 'setTimeout']);
  let now = 0;
  globalThis.performance = { now: () => now };
  globalThis.setTimeout = (callback, delay) => {
    queueMicrotask(() => {
      now += delay;
      cancelReindex();
      callback();
    });
    return 0;
  };

  await runReindexQueue(params(logger, { apiDelayMs: 125 }));

  assert.equal(requests.filter((request) => request.method === 'GET').length, 1);
  assert.equal(requests.filter((request) => request.method === 'PUT').length, 0);
  assert.equal(badge.className, 'badge badge-warn');
});

test('a failed reindex request stops the queue before later nodes', async (t) => {
  const { requests, logger, badge } = createHarness(t);
  const fetchResponse = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const response = await fetchResponse(...args);
    if (args[1].method === 'PUT') return { ...response, ok: false, status: 403 };
    return response;
  };

  await assert.rejects(
    runReindexQueue(params(logger, { includeRobotsIndexFalse: true })),
    /HTTP 403/
  );
  assert.equal(requests.filter((request) => request.method === 'PUT').length, 1);
  assert.notEqual(badge.className, 'badge badge-success');
});

test('invalid child response fails preview instead of reporting an incomplete success', async (t) => {
  const { requests, logger, badge, children } = createHarness(t);
  children['20.abc'] = { unexpected: 'response' };

  await assert.rejects(
    previewReindexQueue(params(logger)),
    /node|child|response|invalid|data|array/i
  );
  assert.equal(requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.notEqual(badge.className, 'badge badge-success');
  assert.equal(updateCachedPreviewSummary(false), false);
  assert.equal(requests.filter((request) => request.method === 'PUT').length, 0);
});

test('invalid child response stops a partially completed reindex', async (t) => {
  const { requests, logger, badge, children } = createHarness(t);
  children['20.abc'] = { unexpected: 'response' };
  children['19.abc'] = children['2.abc'];
  const indexableRoot = { ...root, id: '19.abc', type: 'sv:page' };

  await assert.rejects(
    runReindexQueue(params(logger, { rootNode: indexableRoot })),
    /node|child|response|invalid|data|array/i
  );
  assert.equal(requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.notEqual(badge.className, 'badge badge-success');
  assert.deepEqual(
    requests.filter((request) => request.method === 'PUT').map((request) => request.url.pathname),
    ['/edit-api/1/19.abc/19.abc/reindexNode/19.abc']
  );
});

test('invalid child node fields fail preview rather than silently skipping nodes', async (t) => {
  const { requests, logger, children } = createHarness(t);
  children['20.abc'] = [{ id: '19.def', properties: {} }];

  await assert.rejects(
    previewReindexQueue(params(logger)),
    /node|child|response|invalid|data|type/i
  );
  assert.equal(requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.equal(updateCachedPreviewSummary(false), false);
});
