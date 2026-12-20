import assert from 'node:assert/strict';
import { targetTab } from '../../src/api/index.js';
import { initFindLogin } from '../../src/views/popup/modules/find-login.js';
import { initReindex } from '../../src/views/popup/modules/re-index.js';
import { createEnvironment, viewUrl } from '../helpers/environment.js';
import { importFresh, tagged } from '../helpers/support.js';

const test = tagged('target');

test('reindex popup opens with the selected target and root node', async (t) => {
  const env = createEnvironment(t, {
    elements: { '#reindex-tree': { disabled: true } },
    globals: { chrome: undefined },
  });
  const button = env.$('#reindex-tree');
  const rootNodeId = '19.abc&test=1 +#';
  await initReindex({ id: 42, url: 'https://example.test/edit' }, rootNodeId);
  assert.equal(button.disabled, false);
  await button.emit('click');

  assert.equal(env.createdWindows.length, 1, env.$('#error').textContent);
  const url = env.openedWindowUrl();
  assert.equal(url.pathname, '/views/re-index/re-index.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('rootNodeId'), rootNodeId);
});

test('find login popup opens with the selected target', async (t) => {
  const env = createEnvironment(t);

  await initFindLogin({ id: 42, url: 'https://example.test:8443/page' });
  await env.$('#find-login').emit('click');

  assert.equal(env.createdWindows.length, 1, env.$('#error').textContent);
  const url = env.openedWindowUrl();
  assert.equal(url.pathname, '/views/find-login/find-login.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test:8443');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
});

test('target context accepts HTTP origins and rejects malformed origins or tab IDs', () => {
  assert.equal(targetTab.isValidTargetContext('https://example.test:8443', '42'), true);
  assert.equal(targetTab.isValidTargetContext('http://localhost:3000', '1'), true);
  for (const [origin, tabId] of [
    ['', '42'],
    ['not a URL', '42'],
    ['file:///tmp', '42'],
    ['ftp://example.test', '42'],
    ['https://example.test/path', '42'],
    ['https://example.test', ''],
    ['https://example.test', '0'],
    ['https://example.test', '1e2'],
    ['https://example.test', '9007199254740992'],
  ]) {
    assert.equal(targetTab.isValidTargetContext(origin, tabId), false);
  }
});

for (const view of ['find-login', 're-index']) {
  test(`${view} view rejects an invalid target before registering or making requests`, async (t) => {
    const env = createEnvironment(t, {
      url: viewUrl(`views/${view}/${view}.html`, {
        origin: 'https://example.test',
        anchorTabId: '1e2',
        rootNodeId: '19.abc',
      }),
    });

    await importFresh(`views/${view}/${view}.js`);

    assert.equal(
      env.$('#error').textContent,
      env.message('common_errorPrefix', env.message('common_invalidViewContext'))
    );
    assert.equal(env.sentMessages.length, 0);
    assert.equal(env.executions.length, 0);
    assert.equal(env.requests.length, 0);
  });
}
