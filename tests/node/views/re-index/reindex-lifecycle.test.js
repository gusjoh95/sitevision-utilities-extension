import assert from 'node:assert/strict';
import { BEFORE_UNLOAD_GUARD_MESSAGE } from '../../../../src/background/messages.js';
import {
  cancelReindex,
  previewReindex,
  runReindex,
} from '../../../../src/views/re-index/modules/runReindex.js';
import { updateCachedPreviewSummary } from '../../../../src/views/re-index/modules/reindexQueue.js';
import { logger } from '../../../../src/api/index.js';
import { fakeResponse } from '../../helpers/environment.js';
import { createReindexHarness, origin, root } from '../../helpers/reindex.js';
import { deferred, startedBefore, tagged } from '../../helpers/support.js';

const test = tagged('re-index');

const options = { includeRobotsIndexFalse: false, apiDelayMs: 0, reindexDelayMs: 0 };

const leafTree = () =>
  Object.fromEntries(['2.abc', '19.abc', '19.def', '19.ghi'].map((id) => [id, []]));

const createHarness = (t, harnessOptions) =>
  createReindexHarness(t, { children: leafTree(), ...harnessOptions });

const guardActions = (h) => h.env.sentMessages.map((message) => message.action);

test('hidden logs buffer without DOM writes and flush in order when visible', async (t) => {
  const h = await createHarness(t);
  const { document } = h.env;
  const output = h.container;
  const log = logger.create(output);
  log.log('info', 'First');
  document.hidden = true;
  const append = t.mock.method(output, 'appendChild');
  const create = t.mock.method(document, 'createElement');
  log.append('continued');
  log.log('warn', 'Second');
  log.append('finished');
  assert.equal(append.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(output.children.length, 1);
  assert.match(output.children[0].textContent, /First$/);

  document.hidden = false;
  await document.emit('visibilitychange');
  assert.equal(append.mock.callCount(), 1);
  assert.equal(output.children.length, 2);
  assert.match(output.children[0].textContent, /First continued$/);
  assert.match(output.children[1].textContent, /Second finished$/);
  assert.equal(output.children[1].className, 'log-entry log-warn');
  log.destroy();
});

test('hidden log clearing and cached preview updates survive logger replacement', async (t) => {
  const h = await createHarness(t);
  const { document } = h.env;
  const output = h.container;
  const oldLog = logger.create(output);
  oldLog.log('info', 'Old');
  document.hidden = true;
  oldLog.log('info', 'Discarded');
  oldLog.destroy();
  const currentLog = logger.create(output);
  currentLog.clear();
  currentLog.log('success', 'New');
  oldLog.log('info', 'Cached preview');
  assert.match(output.textContent, /Old/);
  document.hidden = false;
  await document.emit('visibilitychange');
  assert.equal(output.children.length, 2);
  assert.match(output.children[0].textContent, /New$/);
  assert.match(output.children[1].textContent, /Cached preview$/);
  currentLog.destroy();
});

test('hidden logs retain every entry and flush them in one batch', async (t) => {
  const h = await createHarness(t);
  const { document } = h.env;
  document.hidden = true;
  const log = logger.create(h.container);
  const append = t.mock.method(h.container, 'appendChild');
  for (let index = 0; index < 1500; index++) log.log('info', `Node ${index}`);
  assert.equal(append.mock.callCount(), 0);
  document.hidden = false;
  await document.emit('visibilitychange');
  assert.equal(append.mock.callCount(), 1);
  assert.equal(h.container.children.length, 1500);
  assert.match(h.container.children[0].textContent, /Node 0$/);
  assert.match(h.container.children[1499].textContent, /Node 1499$/);
  log.destroy();
});

test('a failed navigation guard prevents reindex requests', async (t) => {
  const h = await createHarness(t);
  h.env.hooks.onSendMessage = () => ({ installed: false });

  await runReindex(42, origin, root, 'token', options);

  const { sentMessages } = h.env;
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].type, BEFORE_UNLOAD_GUARD_MESSAGE);
  assert.equal(sentMessages[0].tabId, 42);
  assert.equal(h.env.requests.length, 0);
  assert.equal(h.badge.className, 'badge badge-error');
  assert.equal(
    h.summary.textContent,
    h.env.message('reindex_reindexFailed', h.env.message('reindex_navigationGuardInstallFailed'))
  );
});

test('unfocused preview and reindex report completion, cancellation and errors', async (t) => {
  const h = await createHarness(t, { localSettings: { notifyOnCompletion: true } });
  h.env.document.hasFocus = () => false;
  h.env.permissions.notificationGranted = true;

  await previewReindex(42, origin, root, options);
  await runReindex(42, origin, root, 'token', options);
  h.env.hooks.onSendMessage = (message) => {
    if (message.action === 'install') cancelReindex();
    return { installed: true, removed: true };
  };
  await previewReindex(42, origin, root, options);
  h.env.hooks.onSendMessage = () => ({ installed: false });
  await runReindex(42, origin, root, 'token', options);

  assert.deepEqual(
    h.env.createdNotifications.map(({ message }) => message),
    [
      h.env.message('reindex_statusPreviewReady'),
      h.env.message('reindex_statusReindexCompleted'),
      h.env.message('reindex_statusPreviewCancelled'),
      h.env.message('notification_reindexError'),
    ]
  );
});

test('an unfocused reindex with failed nodes reports completion with failures', async (t) => {
  const h = await createReindexHarness(t, {
    localSettings: { notifyOnCompletion: true },
    respond: (request, respond) =>
      request.method === 'PUT' && request.url.pathname.includes('/19.def/')
        ? fakeResponse([], { status: 500 })
        : respond(request),
  });
  h.env.document.hasFocus = () => false;
  h.env.permissions.notificationGranted = true;

  await runReindex(42, origin, root, 'token', { ...options, includeRobotsIndexFalse: true });

  assert.deepEqual(
    h.env.createdNotifications.map(({ message }) => message),
    [h.env.message('reindex_statusReindexCompletedWithFailures')]
  );
});

test('navigation guard is removed after a request fails', async (t) => {
  const h = await createHarness(t, { respond: () => fakeResponse([], { status: 403 }) });

  await runReindex(42, origin, root, 'token', options);

  const { sentMessages } = h.env;
  assert.equal(h.env.requests.length, 1);
  assert.deepEqual(guardActions(h), ['install', 'remove']);
  assert.equal(sentMessages[0].guardId, sentMessages[1].guardId);
  assert.equal(h.badge.className, 'badge badge-error');
  assert.equal(h.env.window.listenerCount('pagehide'), 0);
  assert.equal(
    h.summary.textContent,
    h.env.message('reindex_reindexFailed', h.env.message('rest_accessDenied', 403))
  );
});

test('invalid child data is reported as an error in preview and reindex', async (t) => {
  const h = await createHarness(t, { children: { '2.abc': { unexpected: 'response' } } });
  const invalidResponse = h.env.message('rest_invalidChildResponse', '2.abc');

  await previewReindex(42, origin, root, options);
  assert.equal(h.badge.className, 'badge badge-error');
  assert.equal(h.summary.textContent, h.env.message('reindex_previewFailed', invalidResponse));

  await runReindex(42, origin, root, 'token', options);
  assert.equal(h.badge.className, 'badge badge-error');
  assert.equal(h.summary.textContent, h.env.message('reindex_reindexFailed', invalidResponse));
  assert.deepEqual(guardActions(h), ['install', 'remove', 'install', 'remove']);
});

test('closing the view requests guard removal while a request is in flight', async (t) => {
  const started = deferred();
  const released = deferred();
  const h = await createHarness(t, {
    async respond(request, respond) {
      started.resolve();
      await released.promise;
      return respond(request);
    },
  });

  const operation = previewReindex(42, origin, root, options);
  await startedBefore(started.promise, operation);
  try {
    assert.ok(h.env.window.listenerCount('pagehide') > 0);
    await h.env.window.emit('pagehide');
  } finally {
    released.resolve();
    await operation;
  }

  const { sentMessages } = h.env;
  assert.deepEqual(guardActions(h), ['install', 'remove']);
  assert.equal(sentMessages[0].guardId, sentMessages[1].guardId);
});

for (const { kind, id, cached } of [
  { kind: 'preview', id: '19.abc', cached: false },
  { kind: 'reindex', id: '19.def', cached: false },
  { kind: 'reindex with a cached preview', id: '19.ghi', cached: true },
]) {
  test(`cancellation during guard installation stops ${kind} and permits a later run`, async (t) => {
    const h = await createHarness(t);
    const { env } = h;
    const page = { id, type: 'sv:page', displayName: 'Page', robotsIndex: true };
    if (cached) {
      await previewReindex(42, origin, page, options);
      assert.equal(h.badge.className, 'badge badge-idle');
      env.requests.length = 0;
      env.sentMessages.length = 0;
    }

    const installation = deferred();
    env.hooks.onSendMessage = async (message) => {
      if (message.action === 'install') await installation.promise;
      return { installed: true, removed: true };
    };
    const run = () =>
      kind === 'preview'
        ? previewReindex(42, origin, page, options)
        : runReindex(42, origin, page, 'token', options);

    const operation = run();
    cancelReindex();
    installation.resolve();
    await operation;

    assert.equal(env.requests.length, 0);
    assert.equal(h.badge.className, 'badge badge-warn');
    assert.deepEqual(guardActions(h), ['install', 'remove']);
    assert.equal(env.sentMessages[0].guardId, env.sentMessages[1].guardId);
    assert.equal(env.window.listenerCount('pagehide'), 0);

    await run();
    assert.ok(env.requests.length > 0);
    assert.equal(
      h.badge.className,
      kind === 'preview' ? 'badge badge-idle' : 'badge badge-success'
    );
    assert.deepEqual(guardActions(h), ['install', 'remove', 'install', 'remove']);
    assert.equal(env.sentMessages[2].guardId, env.sentMessages[3].guardId);
  });
}

test('previews and reindex replace the logger resize listener', async (t) => {
  const h = await createHarness(t);
  const { window } = h.env;

  await previewReindex(42, origin, root, options);
  await previewReindex(42, origin, root, options);
  await runReindex(42, origin, root, 'token', options);

  assert.equal(h.badge.className, 'badge badge-success');
  assert.equal(window.listenerCount('resize'), 1);
  window.innerHeight = 800;
  await window.emit('resize');
  assert.equal(h.container.style.maxHeight, '776px');
});

test('cached preview can update its log after a later guard installation fails', async (t) => {
  const h = await createHarness(t);
  const { window } = h.env;
  const hiddenPage = { id: '19.abc', type: 'sv:page', displayName: 'Hidden', robotsIndex: false };

  await previewReindex(42, origin, hiddenPage, options);
  h.env.hooks.onSendMessage = () => ({ installed: false });
  await runReindex(42, origin, hiddenPage, 'token', options);

  assert.equal(updateCachedPreviewSummary(true), true);
  assert.deepEqual(h.status, h.previewStatus([1, 1, 0, 0], true));
  assert.ok(
    h.container.lastElementChild.textContent.includes(
      h.env.message('reindex_previewUpdatedFromCache', h.previewSummary([1, 1, 0, 0], true))
    )
  );
  assert.equal(window.listenerCount('resize'), 1);
  window.innerHeight = 800;
  await window.emit('resize');
  assert.equal(h.container.style.maxHeight, '776px');
});
