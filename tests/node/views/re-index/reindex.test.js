import assert from 'node:assert/strict';
import { i18n } from '../../../../src/api/index.js';
import { walkNodeTree } from '../../../../src/views/re-index/modules/treeWalker.js';
import { toRootNode } from '../../../../src/views/re-index/modules/rootNode.js';
import { REINDEX_DELAY_MESSAGE } from '../../../../src/background/messages.js';
import { registerReindexDelay } from '../../../../src/background/modules/reindexDelay.js';
import {
  cancelReindex,
  previewReindexQueue as executePreviewQueue,
  resetReindexCancellation,
  runReindexQueue as executeReindexQueue,
  updateCachedPreviewSummary,
} from '../../../../src/views/re-index/modules/reindexQueue.js';
import { createEnvironment, fakeResponse } from '../../helpers/environment.js';
import { createReindexHarness, origin, root } from '../../helpers/reindex.js';
import { installFakeClock, tagged } from '../../helpers/support.js';

const test = tagged('re-index');

function previewReindexQueue(params) {
  resetReindexCancellation();
  return executePreviewQueue(params);
}

function runReindexQueue(params) {
  resetReindexCancellation();
  return executeReindexQueue(params);
}

function params(h, overrides = {}) {
  return {
    tabId: 42,
    origin,
    rootNode: root,
    logger: h.logger,
    apiDelayMs: 0,
    reindexDelayMs: 0,
    csrfToken: 'test-token',
    ...overrides,
  };
}

const reindexPath = (id) => `/edit-api/1/${id}/${id}/reindexNode/${id}`;

test('root node strips the UUID suffix and defaults missing properties', () => {
  assert.deepEqual(
    toRootNode({ 'jcr:uuid': '4.abc_sitePage', 'jcr:primaryType': 'sv:sitePage', published: null }),
    {
      id: '4.abc',
      type: 'sv:sitePage',
      displayName: '',
      robotsIndex: true,
      published: undefined,
    }
  );
  assert.deepEqual(
    toRootNode({
      'jcr:uuid': '4.abc',
      'jcr:primaryType': 'sv:page',
      displayName: 'Page',
      robotsIndex: false,
      published: false,
    }),
    { id: '4.abc', type: 'sv:page', displayName: 'Page', robotsIndex: false, published: false }
  );
});

test('root node rejects a non-boolean published status', async (t) => {
  createEnvironment(t);
  await i18n.initialize();
  assert.throws(
    () => toRootNode({ 'jcr:uuid': '4.abc', 'jcr:primaryType': 'sv:page', published: 'yes' }),
    { message: i18n.getMessage('reindex_invalidPublishedStatus') }
  );
});

function installBackgroundDelay(h) {
  registerReindexDelay();
  const listener = [...h.env.runtimeListeners][0];
  h.env.hooks.onSendMessage = (message) => listener(message, {}, () => {});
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
  const h = await createReindexHarness(t);
  const { env } = h;
  const result = await previewReindexQueue(params(h));

  assert.equal(result.reason, 'completed');
  assert.deepEqual(
    result.nodes.map((node) => node.id),
    ['2.abc', '20.abc', '19.def', '22.abc']
  );
  assert.equal(h.puts.length, 0);

  const discoveryCount = env.requests.length;
  assert.deepEqual(h.status, h.previewStatus([4, 1, 1, 2], false));
  assert.equal(updateCachedPreviewSummary(true), true);
  assert.deepEqual(h.status, h.previewStatus([4, 2, 0, 2], true));
  assert.equal(updateCachedPreviewSummary(false), true);
  assert.deepEqual(h.status, h.previewStatus([4, 1, 1, 2], false));
  assert.equal(updateCachedPreviewSummary(true), true);
  await runReindexQueue(params(h, { includeRobotsIndexFalse: true }));
  assert.equal(h.gets.length, discoveryCount);
  assert.deepEqual(
    h.puts.map((request) => request.url.pathname),
    [reindexPath('19.def'), reindexPath('22.abc')]
  );
  assert.ok(env.requests.every((request) => request.tabId === 42));
  assert.ok(h.puts.every((request) => request.headers['x-csrf-token'] === 'test-token'));
  assert.ok(env.requests.every((request) => request.method === 'GET' || request.method === 'PUT'));
  assert.equal(h.children['20.abc'][0].properties.robotsIndex, false);
  assert.equal(h.badge.className, 'badge badge-success');
  assert.equal(h.summary.textContent, env.message('reindex_statusReindexCompleted'));
  assert.notEqual(h.status.details, '');
});

test('reindex skips robotsIndex=false by default while traversing its descendants', async (t) => {
  const h = await createReindexHarness(t);
  h.children['19.def'] = [
    { id: '22.def', type: 'sv:file', properties: { displayName: 'Child file' } },
  ];
  await runReindexQueue(params(h));

  assert.deepEqual(
    h.puts.map((request) => request.url.pathname),
    [reindexPath('22.def'), reindexPath('22.abc')]
  );
  assert.ok(h.gets.some((request) => request.url.pathname.includes('/19.def/nodes')));
});

test('cached previews are not reused for a different tab, origin, or root', async (t) => {
  const h = await createReindexHarness(t);
  const alternatives = [
    { tabId: 43 },
    { origin: 'https://other.test' },
    { rootNode: { ...root, id: '2.def' } },
  ];

  for (const alternative of alternatives) {
    await previewReindexQueue(params(h));
    const before = h.gets.length;
    await runReindexQueue(params(h, alternative));
    assert.ok(h.gets.length > before);
  }
});

test('model selection controls discovery and cached preview reuse', async (t) => {
  const unpublished = {
    id: '22.unpublished',
    type: 'sv:file',
    properties: { displayName: 'Unpublished' },
  };
  const h = await createReindexHarness(t, {
    respond(request, respond) {
      const result = respond(request);
      if (request.method === 'GET' && request.url.pathname === '/rest-api/1/0/2.abc/nodes') {
        return [...result, unpublished];
      }
      return result;
    },
  });

  const online = await previewReindexQueue(params(h));
  assert.ok(!online.nodes.some((node) => node.id === unpublished.id));
  assert.ok(h.gets.every((request) => request.url.pathname.startsWith('/rest-api/1/1/')));

  const offline = await previewReindexQueue(params(h, { includeUnpublished: true }));
  assert.ok(offline.nodes.some((node) => node.id === unpublished.id));
  const beforeReplay = h.gets.length;
  await runReindexQueue(params(h, { includeUnpublished: true }));
  assert.equal(h.gets.length, beforeReplay);
  assert.ok(h.puts.some((request) => request.url.pathname === reindexPath(unpublished.id)));

  for (const includeUnpublished of [false, true]) {
    await previewReindexQueue(params(h, { includeUnpublished }));
    const before = h.gets.length;
    await runReindexQueue(params(h, { includeUnpublished: !includeUnpublished }));
    const newGets = h.gets.slice(before);
    assert.ok(newGets.length > 0);
    assert.ok(
      newGets.every((request) =>
        request.url.pathname.startsWith(`/rest-api/1/${includeUnpublished ? '1' : '0'}/`)
      )
    );
  }
});

test('an unpublished root in online mode produces an empty preview and reindex', async (t) => {
  const h = await createReindexHarness(t);
  const messages = [];
  h.logger.log = (level, message) => messages.push({ level, message });
  const rootNode = { ...root, type: 'sv:page', published: false };
  const options = params(h, { rootNode });

  const preview = await previewReindexQueue(options);
  assert.equal(preview.reason, 'completed');
  assert.deepEqual(preview.nodes, []);
  assert.equal(h.gets.length, 0);
  assert.deepEqual(h.status, h.previewStatus([0, 0, 0, 0], false));
  assert.ok(
    messages.some(
      ({ level, message }) =>
        level === 'warn' && message === h.env.message('reindex_unpublishedRootSkipped')
    )
  );

  messages.length = 0;
  assert.equal(await runReindexQueue(options), 'completed');
  assert.equal(h.gets.length, 0);
  assert.equal(h.puts.length, 0);
  assert.equal(h.summary.textContent, h.env.message('reindex_statusReindexCompleted'));
  assert.equal(h.status.details, h.env.message('reindex_processedIndexedCounts', '0', '0'));
  assert.ok(
    messages.some(({ message }) => message === h.env.message('reindex_unpublishedRootSkipped'))
  );

  assert.equal(
    await runReindexQueue(params(h, { rootNode, includeRobotsIndexFalse: true })),
    'completed'
  );
  assert.equal(h.gets.length, 0);
  assert.equal(h.puts.length, 0);

  const offlineOptions = params(h, { rootNode, includeUnpublished: true });
  const offlinePreview = await previewReindexQueue(offlineOptions);
  assert.ok(offlinePreview.nodes.some((node) => node.id === rootNode.id));
  assert.ok(h.gets.some((request) => request.url.pathname.startsWith('/rest-api/1/0/')));
  await runReindexQueue(offlineOptions);
  assert.ok(h.puts.some((request) => request.url.pathname === reindexPath(rootNode.id)));
});

test('cancellation is respected before processing an unpublished root in online mode', async (t) => {
  const h = await createReindexHarness(t);
  const options = params(h, { rootNode: { ...root, published: false } });

  cancelReindex();
  const preview = await executePreviewQueue(options);
  assert.equal(preview.reason, 'cancelled');
  assert.deepEqual(preview.nodes, []);
  cancelReindex();
  assert.equal(await executeReindexQueue(options), 'cancelled');
  assert.equal(h.env.requests.length, 0);
});

test('cancellation during preview stops traversal and prevents reuse of an incomplete preview', async (t) => {
  let cancelOnResponse = true;
  const h = await createReindexHarness(t, {
    respond(request, respond) {
      const result = respond(request);
      if (cancelOnResponse) cancelReindex();
      return result;
    },
  });

  const result = await previewReindexQueue(params(h));
  assert.equal(result.reason, 'cancelled');
  assert.equal(h.env.requests.length, 1);
  assert.equal(updateCachedPreviewSummary(false), false);

  cancelOnResponse = false;
  await runReindexQueue(params(h));
  assert.ok(h.gets.length > 1);
});

test('a completed preview is consumed by the first reindex run', async (t) => {
  const h = await createReindexHarness(t);
  await previewReindexQueue(params(h));
  await runReindexQueue(params(h));
  const before = h.gets.length;

  await runReindexQueue(params(h));

  assert.ok(h.gets.length > before);
});

for (const usePreview of [false, true]) {
  const source = usePreview ? 'cached preview' : 'live traversal';
  test(`cancellation during a reindex request stops ${source} without counting that node`, async (t) => {
    const h = await createReindexHarness(t, {
      respond(request, respond) {
        const result = respond(request);
        if (request.method === 'PUT') cancelReindex();
        return result;
      },
    });
    const options = params(h, { includeRobotsIndexFalse: true });
    if (usePreview) await previewReindexQueue(options);
    const before = h.env.requests.length;

    assert.equal(await runReindexQueue(options), 'cancelled');

    const discoveryRequests = usePreview
      ? []
      : ['GET /rest-api/1/1/2.abc/nodes', 'GET /rest-api/1/1/20.abc/nodes'];
    assert.deepEqual(
      h.env.requests.slice(before).map(({ method, url }) => `${method} ${url.pathname}`),
      [...discoveryRequests, `PUT ${reindexPath('19.def')}`]
    );
    assert.deepEqual(h.status, {
      summary: h.env.message('reindex_statusReindexCancelled'),
      details: h.env.message('reindex_processedIndexedCounts', '2', '0'),
    });
    assert.equal(h.badge.className, 'badge badge-warn');
  });
}

test('REST and reindex delays are independent and honor updated settings', async (t) => {
  const clock = installFakeClock(t);
  let reindexDelay = 100;
  const calls = [];
  const h = await createReindexHarness(t, {
    respond(request, respond) {
      calls.push({ method: request.method, at: clock.now });
      if (request.method === 'PUT') reindexDelay = 300;
      return respond(request);
    },
  });
  installBackgroundDelay(h);

  await runReindexQueue(
    params(h, {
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
  installFakeClock(t, { beforeTimeout: cancelReindex });
  const h = await createReindexHarness(t);
  installBackgroundDelay(h);

  await runReindexQueue(params(h, { apiDelayMs: 125 }));

  assert.equal(h.gets.length, 1);
  assert.equal(h.puts.length, 0);
  assert.equal(h.badge.className, 'badge badge-warn');
});

test('a reduced delay takes effect while waiting for the next request', async (t) => {
  let delay = 125;
  const clock = installFakeClock(t, { beforeTimeout: () => (delay = 0) });
  const h = await createReindexHarness(t);
  installBackgroundDelay(h);

  await previewReindexQueue(params(h, { apiDelayMs: () => delay }));

  assert.equal(h.gets.length, 3);
  assert.deepEqual(clock.delays, [50]);
});

test('background delay validates requests and reports a missing response', async (t) => {
  const clock = installFakeClock(t);
  const h = await createReindexHarness(t);
  installBackgroundDelay(h);
  const listener = [...h.env.runtimeListeners][0];
  assert.equal(listener({ type: 'OTHER' }), undefined);
  assert.deepEqual(await listener({ type: REINDEX_DELAY_MESSAGE, delayMs: 51 }), { waited: false });
  assert.deepEqual(await listener({ type: REINDEX_DELAY_MESSAGE, delayMs: 25 }), { waited: true });
  assert.deepEqual(clock.delays, [25]);

  h.env.hooks.onSendMessage = () => undefined;
  await assert.rejects(previewReindexQueue(params(h, { apiDelayMs: 125 })), {
    message: 'Background reindex delay failed.',
  });
  assert.equal(h.gets.length, 1);
});

test('a failed reindex request stops the queue before later nodes', async (t) => {
  const h = await createReindexHarness(t, {
    respond: (request, respond) =>
      request.method === 'PUT' ? fakeResponse([], { status: 403 }) : respond(request),
  });

  await assert.rejects(runReindexQueue(params(h, { includeRobotsIndexFalse: true })), {
    message: h.env.message('reindex_reindexHttpFailure', 403),
  });
  assert.equal(h.puts.length, 1);
  assert.notEqual(h.badge.className, 'badge badge-success');
});

test('a 500 reindex failure continues and warns after the run', async (t) => {
  const h = await createReindexHarness(t, {
    respond: (request, respond) =>
      request.method === 'PUT' && request.url.pathname === reindexPath('19.def')
        ? fakeResponse([], { status: 500 })
        : respond(request),
  });
  const logs = [];
  const logger = {
    log(level, message) {
      logs.push({ level, message });
    },
    append() {},
  };

  const result = await runReindexQueue(params(h, { includeRobotsIndexFalse: true, logger }));

  assert.equal(result, 'completed-with-failures');
  assert.deepEqual(
    h.puts.map((request) => request.url.pathname),
    [reindexPath('19.def'), reindexPath('22.abc')]
  );
  assert.ok(
    logs.some(
      ({ level, message }) =>
        level === 'error' &&
        message ===
          h.env.message(
            'reindex_nodeFailed',
            'Hidden',
            '19.def',
            h.env.message('reindex_reindexHttpFailure', 500)
          )
    )
  );
  assert.ok(
    logs.some(
      ({ level, message }) =>
        level === 'warn' && message === h.env.message('reindex_failedNodes', '19.def')
    )
  );
  assert.ok(!logs.some(({ level }) => level === 'success'));
  assert.equal(logs.at(-1).message, h.env.message('reindex_reindexFinishedWithFailures', 4, 1, 1));
  assert.equal(h.summary.textContent, h.env.message('reindex_statusReindexCompletedWithFailures'));
  assert.equal(h.badge.className, 'badge badge-warn');
});

for (const usePreview of [false, true]) {
  const source = usePreview ? 'cached preview' : 'live traversal';
  test(`a 403 during ${source} still reports the earlier 500 failure`, async (t) => {
    const h = await createReindexHarness(t, {
      respond: (request, respond) =>
        request.method === 'PUT'
          ? fakeResponse([], {
              status: request.url.pathname === reindexPath('19.def') ? 500 : 403,
            })
          : respond(request),
    });
    const options = params(h, { includeRobotsIndexFalse: true });
    if (usePreview) await previewReindexQueue(options);
    t.mock.method(h.logger, 'log');

    await assert.rejects(runReindexQueue(options), {
      message: h.env.message('reindex_reindexHttpFailure', 403),
      status: 403,
    });
    assert.deepEqual(
      h.puts.map((request) => request.url.pathname),
      [reindexPath('19.def'), reindexPath('22.abc')]
    );
    assert.deepEqual(
      h.logger.log.mock.calls
        .map(({ arguments: args }) => args)
        .filter(([level]) => level === 'warn'),
      [['warn', h.env.message('reindex_failedNodes', '19.def')]]
    );
  });
}

test('five consecutive reindex failures stop the queue', async (t) => {
  const h = await createReindexHarness(t, {
    respond: (request, respond) =>
      request.method === 'PUT' ? fakeResponse([], { status: 500 }) : respond(request),
  });
  h.children['2.abc'] = Array.from({ length: 5 }, (_, index) => ({
    id: `50.def${index}`,
    type: 'sv:file',
    properties: { displayName: `File ${index}` },
  }));

  const result = await runReindexQueue(params(h, { includeRobotsIndexFalse: true }));

  assert.equal(result, 'stopped');
  assert.equal(h.puts.length, 5);
  assert.equal(h.badge.className, 'badge badge-error');
});

test('invalid child response fails preview instead of reporting an incomplete success', async (t) => {
  const h = await createReindexHarness(t);
  h.children['20.abc'] = { unexpected: 'response' };

  await assert.rejects(previewReindexQueue(params(h)), {
    message: h.env.message('rest_invalidChildResponse', '20.abc'),
  });
  assert.equal(h.env.requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.notEqual(h.badge.className, 'badge badge-success');
  assert.equal(updateCachedPreviewSummary(false), false);
  assert.equal(h.puts.length, 0);
});

test('invalid child response stops a partially completed reindex', async (t) => {
  const h = await createReindexHarness(t);
  h.children['20.abc'] = { unexpected: 'response' };
  h.children['19.abc'] = h.children['2.abc'];
  const indexableRoot = { ...root, id: '19.abc', type: 'sv:page' };

  await assert.rejects(runReindexQueue(params(h, { rootNode: indexableRoot })), {
    message: h.env.message('rest_invalidChildResponse', '20.abc'),
  });
  assert.equal(h.env.requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.notEqual(h.badge.className, 'badge badge-success');
  assert.deepEqual(
    h.puts.map((request) => request.url.pathname),
    [reindexPath('19.abc')]
  );
});

test('invalid child node fields fail preview rather than silently skipping nodes', async (t) => {
  const h = await createReindexHarness(t);
  h.children['20.abc'] = [{ id: '19.def', properties: {} }];

  await assert.rejects(previewReindexQueue(params(h)), {
    message: h.env.message('rest_invalidChildNode', 0, '20.abc'),
  });
  assert.equal(h.env.requests.at(-1).url.pathname, '/rest-api/1/1/20.abc/nodes');
  assert.equal(updateCachedPreviewSummary(false), false);
});
