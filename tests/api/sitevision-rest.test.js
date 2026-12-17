import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sitevisionRest } from '../../src/api/index.js';
import { englishMessages, preserveGlobals } from '../helpers/support.js';

function createHarness(t) {
  preserveGlobals(t, ['browser', 'fetch']);
  let response;
  globalThis.browser = {
    i18n: { getMessage: (key) => englishMessages[key]?.message ?? '' },
    scripting: {
      async executeScript({ target, func, args }) {
        assert.equal(target.tabId, 42);
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async (url) => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    url,
    headers: new Headers(),
    text: async () => JSON.stringify(response),
  });
  return {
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
  const { fetchChildren } = createHarness(t);
  for (const data of [null, {}, 'invalid']) {
    await assert.rejects(fetchChildren(data), /Invalid child node response.*19\.abc/);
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
    await assert.rejects(
      fetchChildren([{ id: '19.abc', type: 'sv:page' }, node]),
      /Invalid child node at index 1.*19\.abc/
    );
  }
});

test('invalid child response errors are available in Swedish', async (t) => {
  const { fetchChildren } = createHarness(t);
  const messages = JSON.parse(
    await readFile(new URL('../../src/_locales/sv/messages.json', import.meta.url))
  );
  browser.i18n.getMessage = (key) => messages[key]?.message ?? '';

  await assert.rejects(fetchChildren({}), /Ogiltigt svar för undernoder till 19\.abc/);
  await assert.rejects(fetchChildren([{}]), /Ogiltig undernod på plats 0.*19\.abc/);
});

test('REST HTTP errors follow the selected language', async (t) => {
  createHarness(t);
  assert.equal(new sitevisionRest.RestApiError(403).message, 'Access denied (HTTP 403).');
  assert.equal(new sitevisionRest.RestApiError(503).message, 'REST API error (HTTP 503).');

  const messages = JSON.parse(
    await readFile(new URL('../../src/_locales/sv/messages.json', import.meta.url))
  );
  browser.i18n.getMessage = (key) => messages[key]?.message ?? '';

  assert.equal(new sitevisionRest.RestApiError(403).message, 'Åtkomst nekad (HTTP 403).');
  assert.equal(new sitevisionRest.RestApiError(503).message, 'REST API-fel (HTTP 503).');
});
