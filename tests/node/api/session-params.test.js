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

for (const status of [200, 404]) {
  test(`session parameters are requested in the target tab and accept HTTP ${status}`, async (t) => {
    const h = createHarness(t, { respond: () => fakeResponse('', { status }) });

    assert.equal(await sessionParams.updateSessionWithParam('jsdebug', false), true);

    const [request] = h.env.requests;
    assert.equal(request.url.href, 'https://example.test/page?a=1&jsdebug=false#top');
    assert.equal(request.method, 'GET');
    assert.deepEqual(request.headers, { Accept: 'text/plain' });
    assert.equal(request.tabId, 42);
    assert.deepEqual(h.errorLogs(), []);
  });
}

const logPrefix = 'Error updating session with param "profiling" in tab 42: ';

for (const { name, respond, beforeExecute, logged } of [
  {
    name: 'an HTTP error with its status text',
    respond: () => fakeResponse('', { status: 500, statusText: 'Server Error' }),
    logged: `${logPrefix}HTTP 500 Server Error`,
  },
  {
    name: 'an HTTP error without status text',
    respond: () => fakeResponse('', { status: 503 }),
    logged: `${logPrefix}HTTP 503`,
  },
  {
    name: 'a failed request',
    respond: () => {
      throw new Error('Network unavailable');
    },
    logged: `${logPrefix}Network unavailable`,
  },
  {
    name: 'an inaccessible tab',
    beforeExecute: () => {
      throw new Error('Cannot access contents of the page');
    },
    logged:
      /^Error updating session with param "profiling" in tab 42: .*Cannot access contents of the page$/,
  },
]) {
  test(`session parameters log ${name} and report false`, async (t) => {
    const h = createHarness(t, { respond });
    if (beforeExecute) h.env.hooks.beforeExecute = beforeExecute;

    assert.equal(await sessionParams.updateSessionWithParam('profiling', true), false);

    const logs = h.errorLogs();
    assert.equal(logs.length, 1);
    if (logged instanceof RegExp) assert.match(logs[0], logged);
    else assert.equal(logs[0], logged);
  });
}
