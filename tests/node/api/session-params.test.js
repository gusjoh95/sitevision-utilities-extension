import assert from 'node:assert/strict';
import { sessionParams } from '../../../src/api/index.js';
import { createEnvironment, fakeResponse } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

function createHarness(
  t,
  { tab = { id: 42, url: 'https://example.test/page?a=1#top' }, respond } = {}
) {
  const env = createEnvironment(t, { tab, respond });
  const errorLog = t.mock.method(console, 'error', () => {});
  return { env, errorLogs: () => errorLog.mock.calls.map((call) => call.arguments[0]) };
}

test('session parameters reject a missing name or non-boolean value', async (t) => {
  const h = createHarness(t);
  for (const [param, value] of [
    ['', true],
    ['jsdebug', 'true'],
    ['jsdebug', undefined],
  ]) {
    await assert.rejects(sessionParams.updateSessionWithParam(param, value), {
      message: 'Missing param or value when trying to update session',
    });
  }
  assert.equal(h.env.executions.length, 0);
});

test('session parameters are not set without an invocation tab URL', async (t) => {
  const h = createHarness(t, { tab: { id: 42 } });
  assert.equal(await sessionParams.updateSessionWithParam('jsdebug', true), false);
  assert.equal(h.env.executions.length, 0);
});

test('session parameters are requested in the target tab and accept found or missing pages', async (t) => {
  for (const status of [200, 404]) {
    const h = createHarness(t, { respond: () => fakeResponse('', { status }) });

    assert.equal(await sessionParams.updateSessionWithParam('jsdebug', false), true);

    const [request] = h.env.requests;
    assert.equal(request.url.href, 'https://example.test/page?a=1&jsdebug=false#top');
    assert.equal(request.method, 'GET');
    assert.deepEqual(request.headers, { Accept: 'text/plain' });
    assert.equal(request.tabId, 42);
    assert.deepEqual(h.errorLogs(), []);
  }
});

test('session parameter failures are logged and reported as false', async (t) => {
  const failed = createHarness(t, {
    respond: () => fakeResponse('', { status: 500, statusText: 'Server Error' }),
  });
  assert.equal(await sessionParams.updateSessionWithParam('profiling', true), false);
  assert.deepEqual(failed.errorLogs(), [
    'Error updating session with param "profiling" in tab 42: HTTP 500 Server Error',
  ]);

  const unnamed = createHarness(t, { respond: () => fakeResponse('', { status: 503 }) });
  assert.equal(await sessionParams.updateSessionWithParam('profiling', true), false);
  assert.match(unnamed.errorLogs().at(-1), /: HTTP 503$/);

  const offline = createHarness(t);
  assert.equal(await sessionParams.updateSessionWithParam('profiling', true), false);
  assert.match(offline.errorLogs().at(-1), /: Unexpected fetch request: GET https:\/\/example/);

  const blocked = createHarness(t);
  blocked.env.hooks.beforeExecute = () => {
    throw new Error('Cannot access contents of the page');
  };
  assert.equal(await sessionParams.updateSessionWithParam('profiling', true), false);
  assert.match(blocked.errorLogs().at(-1), /in tab 42: .*Cannot access contents of the page/);
});
