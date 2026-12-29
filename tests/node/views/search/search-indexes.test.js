import assert from 'node:assert/strict';
import { createSearchHarness } from '../../helpers/search.js';
import { ANY, deferred, installFakeClock, tagged } from '../../helpers/support.js';

const test = tagged('search');

test('version controls unlock after the initial index load', async (t) => {
  const h = await createSearchHarness(t);
  const tabAccess = deferred();
  const accessStarted = deferred();
  h.env.hooks.beforeTabAccess = () => {
    accessStarted.resolve();
    return tabAccess.promise;
  };
  const initializing = h.start();

  await accessStarted.promise;
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, true);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, true);
  tabAccess.resolve();
  await initializing;
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, false);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, false);
});

test('index and search loading indicators are shown independently', async (t) => {
  const h = await createSearchHarness(t, { immediateTimers: false });
  installFakeClock(t);

  async function checkPending(start, activeSpinner, inactiveSpinner, status, messageKey) {
    const requestStarted = deferred();
    const releaseRequest = deferred();
    h.env.hooks.beforeExecute = () => {
      requestStarted.resolve();
      return releaseRequest.promise;
    };
    const pending = start();
    try {
      await requestStarted.promise;
      assert.equal(activeSpinner.classList.contains('hidden'), false);
      assert.equal(inactiveSpinner.classList.contains('hidden'), true);
      assert.equal(status.textContent, h.env.message(messageKey));
    } finally {
      releaseRequest.resolve();
      await pending;
    }
    assert.equal(activeSpinner.classList.contains('hidden'), true);
  }

  await checkPending(
    () => h.start(),
    h.indexSpinner,
    h.resultsSpinner,
    h.indexStatus,
    'search_loadingIndexes'
  );
  assert.equal(h.indexStatus.textContent, '');
  await checkPending(
    () => h.submit(),
    h.resultsSpinner,
    h.indexSpinner,
    h.badge,
    'search_badgeSearching'
  );
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 1, ANY));

  h.state.responseStatus = 503;
  await checkPending(
    () => h.changeVersion('0'),
    h.indexSpinner,
    h.resultsSpinner,
    h.indexStatus,
    'search_loadingIndexes'
  );
  assert.equal(h.indexStatus.textContent, '');
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));
});

test('version changes preserve available indexes and fall back to Online', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, false);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, false);
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(new URL(h.requestUrl.href).pathname, '/rest-api/1/1/303.custom/search');
  await h.changeVersion('0');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.index.value, '303.custom');
  assert.equal(new URL(h.requestUrl.href).pathname, '/rest-api/1/0/303.custom/search');
  assert.equal(h.submitButton.disabled, false);
  await h.submit();
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.custom/search');

  h.state.indexResponse = h.state.indexResponse.filter((node) => node.id !== '303.custom');
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.online-v1');
});

test('failed index reload blocks search until a successful reload', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  await h.index.emit('change');
  h.state.responseStatus = 503;
  await h.changeVersion('0');
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));
  assert.equal(h.requestUrl.hidden, true);
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, true);
  assert.equal(h.submitButton.disabled, true);
  const requestCount = h.requests.length;
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  await h.index.emit('change');
  assert.equal(h.submitButton.disabled, true);
  await h.submit();
  assert.equal(h.requests.length, requestCount);

  h.state.responseStatus = 200;
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, false);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  assert.equal(h.requestUrl.hidden, false);
  await h.submit();
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
});

test('invalid index responses preserve the previous selection and hide the request URL', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  await h.index.emit('change');
  const previousOptions = h.index.options.map((option) => option.value);

  for (const [response, version, message] of [
    [{ invalid: true }, '0', 'search_invalidIndexes'],
    [[], '1', 'search_noIndexes'],
  ]) {
    h.state.indexResponse = response;
    await h.changeVersion(version);
    assert.equal(h.error.textContent, h.errorMessage(h.env.message(message)));
    assert.deepEqual(
      h.index.options.map((option) => option.value),
      previousOptions
    );
    assert.equal(h.index.value, '303.custom');
    assert.equal(h.requestUrl.hidden, true);
    assert.equal(h.submitButton.disabled, true);
  }
});

test('failed index reload retains stale results and does not search the old index', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const previousStatus = h.status.textContent;
  const requestCount = h.requests.length;
  h.state.responseStatus = 503;
  await h.changeVersion('0');
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.status.textContent, previousStatus);
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));

  h.state.responseStatus = 200;
  await h.changeVersion('1');
  assert.equal(h.requests.length, requestCount + 2);
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
  assert.equal(h.status.textContent, previousStatus);
});
