import assert from 'node:assert/strict';
import { getResultBadge } from '../../../../src/views/search/modules/resultBadge.js';
import { createSearchHarness, origin } from '../../helpers/search.js';
import { deferred, importFresh, importSource, tagged } from '../../helpers/support.js';

const test = tagged('search');

test('result badge reflects whether the shown results match the form', () => {
  const idle = { targetLost: false, activeKey: '', lastResultKey: '', failedKey: '' };
  const cases = [
    [idle, 'a', null],
    [{ ...idle, activeKey: 'a' }, 'a', 'searching'],
    [{ ...idle, activeKey: 'a' }, 'b', 'unsent'],
    [{ ...idle, activeKey: 'a', targetLost: true }, 'a', null],
    [{ ...idle, lastResultKey: 'a' }, 'a', 'current'],
    [{ ...idle, lastResultKey: 'a' }, 'b', 'stale'],
    [{ ...idle, lastResultKey: 'a' }, undefined, 'stale'],
    [{ ...idle, lastResultKey: 'a', failedKey: 'a' }, 'a', 'stale'],
    [{ ...idle, lastResultKey: 'a', targetLost: true }, 'a', 'stale'],
    [{ ...idle, lastResultKey: 'a', activeKey: 'b' }, 'b', 'searching'],
    [{ ...idle, lastResultKey: 'a', activeKey: 'b' }, 'a', 'current'],
  ];
  for (const [state, currentKey, expected] of cases) {
    assert.equal(
      getResultBadge(state, currentKey),
      expected,
      JSON.stringify({ state, currentKey })
    );
  }
});

test('search view rejects an invalid target before making requests', async (t) => {
  const h = await createSearchHarness(t, { params: { anchorTabId: '1e2', version: undefined } });

  await h.start();

  assert.equal(h.error.textContent, h.errorMessage(h.env.message('common_invalidViewContext')));
  assert.equal(h.submitButton.disabled, true);
  assert.equal(h.env.sentMessages.length, 0);
  assert.equal(h.requests.length, 0);
});

test('target loss discards a pending refresh and keeps the previous results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const requestCount = h.requests.length;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = 'title:queued';
    await h.query.emit('input');
    await h.query.emit('change');
    await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(
    h.error.textContent,
    h.env.message('common_warningPrefix', h.env.message('common_targetClosed'))
  );
});

test('target loss hides the request address', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.requestUrl.hidden, false);
  await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  assert.equal(h.requestUrl.hidden, true);
  assert.equal(h.requestUrl.textContent, '');
});

test('target loss blocks further requests and pagehide removes the listener', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.requests.length;
  h.env.hooks.beforeTabAccess = () =>
    h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  for (const control of [h.submitButton, h.index, h.filter, h.fields, h.limit, h.sortFieldset]) {
    assert.equal(control.disabled, true);
  }
  const targetLostMessage = h.env.message(
    'common_warningPrefix',
    h.env.message('common_targetClosed')
  );
  assert.equal(h.error.textContent, targetLostMessage);
  await h.index.emit('change');
  await h.changeVersion('0');
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.error.textContent, targetLostMessage);

  assert.equal(h.env.runtimeListeners.size, 1);
  await h.env.window.emit('pagehide');
  assert.equal(h.env.runtimeListeners.size, 0);
});

test('popup opens the console with the originating tab and edit-mode context', async (t) => {
  const h = await createSearchHarness(t);
  const { initSearch } = await importSource('views/popup/modules/search.js');
  const tab = { id: 42, url: `${origin}/edit` };
  for (const siteId of ['', ' ', 'invalid', '4.abc', '2.abc_indexRepository', null, undefined]) {
    await initSearch(tab, siteId, true);
    assert.equal(h.openButton.disabled, true);
    assert.equal(h.openButton.hasListener('click'), false);
  }
  await initSearch(tab, '2.abc', true);
  assert.equal(h.openButton.disabled, false);
  await h.openButton.emit('click');
  const url = h.env.openedWindowUrl();
  assert.equal(url.pathname, '/views/search/search.html');
  assert.equal(url.searchParams.get('origin'), origin);
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('siteId'), '2.abc');
  assert.equal(url.searchParams.get('version'), '0');
});

test('search entrypoint initializes localization and the console', async (t) => {
  const h = await createSearchHarness(t);
  await importFresh('views/search/search.js');
  assert.equal(h.env.document.documentElement.lang, 'en');
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  assert.equal(h.requests.length, 1);
});

test('search entrypoint displays initialization failures', async (t) => {
  const h = await createSearchHarness(t);
  h.env.browser.storage.sync.get = async () => {
    throw new Error('Storage unavailable');
  };
  await importFresh('views/search/search.js');
  assert.equal(h.error.textContent, h.errorMessage('Storage unavailable'));
  assert.equal(h.requests.length, 0);
});
