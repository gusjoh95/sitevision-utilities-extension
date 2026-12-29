import assert from 'node:assert/strict';
import { sitevisionRest } from '../../../src/api/index.js';
import { createEnvironment, fakeResponse } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

function createHarness(t) {
  let response;
  const env = createEnvironment(t, {
    respond(request) {
      assert.equal(request.tabId, 42);
      return fakeResponse(JSON.stringify(response));
    },
  });
  return {
    env,
    async fetchChildren(data) {
      response = data;
      return sitevisionRest.fetchNodeNodes(42, 'https://example.test', '19.abc', {
        modelVersion: '1',
        includes: ['sv:page'],
        properties: ['robotsIndex', 'displayName'],
      });
    },
  };
}

test('child lists accept empty results and nodes with optional and extra fields', async (t) => {
  const { fetchChildren } = createHarness(t);
  assert.deepEqual(await fetchChildren([]), []);
  const nodes = [
    { id: '19.def', type: 'sv:page', properties: { robotsIndex: false, displayName: 'Page' } },
    { id: '19.abc', type: 'sv:page', properties: null, extra: 'accepted' },
    { id: '19.bcd', type: 'sv:page', properties: { robotsIndex: null, displayName: null } },
    { id: '19.cde', type: 'sv:page' },
  ];
  assert.deepEqual(await fetchChildren(nodes), nodes);
});

test('child lists reject malformed responses and fields needed for traversal', async (t) => {
  const { env, fetchChildren } = createHarness(t);
  for (const data of [null, {}, 'invalid']) {
    await assert.rejects(fetchChildren(data), {
      message: env.message('rest_invalidChildResponse', '19.abc'),
    });
  }
  for (const node of [
    null,
    [],
    { type: 'sv:page' },
    { id: '', type: 'sv:page' },
    { id: '19.def' },
    { id: '19.def', type: ' ' },
    { id: '19.def', type: 'sv:page', properties: [] },
    { id: '19.def', type: 'sv:page', properties: { robotsIndex: 'false' } },
    { id: '19.def', type: 'sv:page', properties: { displayName: 123 } },
  ]) {
    await assert.rejects(fetchChildren([{ id: '19.abc', type: 'sv:page' }, node]), {
      message: env.message('rest_invalidChildNode', 1, '19.abc'),
    });
  }
});

test('invalid child response errors are available in Swedish', async (t) => {
  const { env, fetchChildren } = createHarness(t);
  const english = env.message('rest_invalidChildResponse', '19.abc');
  env.setLocale('sv');

  assert.notEqual(env.message('rest_invalidChildResponse', '19.abc'), english);
  await assert.rejects(fetchChildren({}), {
    message: env.message('rest_invalidChildResponse', '19.abc'),
  });
  await assert.rejects(fetchChildren([{}]), {
    message: env.message('rest_invalidChildNode', 0, '19.abc'),
  });
});

test('REST HTTP errors follow the selected language', (t) => {
  const env = createEnvironment(t);
  const messageFor = (status) => new sitevisionRest.RestApiError(status).message;

  assert.equal(messageFor(403), env.message('rest_accessDenied', 403));
  assert.equal(messageFor(503), env.message('rest_apiError', 503));
  const english = [messageFor(403), messageFor(503)];

  env.setLocale('sv');

  assert.equal(messageFor(403), env.message('rest_accessDenied', 403));
  assert.equal(messageFor(503), env.message('rest_apiError', 503));
  assert.notEqual(messageFor(403), english[0]);
  assert.notEqual(messageFor(503), english[1]);
});
