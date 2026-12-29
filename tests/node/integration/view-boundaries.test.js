import assert from 'node:assert/strict';
import { targetTab } from '../../../src/api/index.js';
import { initFindLogin } from '../../../src/views/popup/modules/find-login.js';
import { initReindex } from '../../../src/views/popup/modules/re-index.js';
import { createEnvironment, fakeResponse, viewUrl } from '../helpers/environment.js';
import { FakeElement } from '../helpers/dom.js';
import { importFresh, tagged, waitFor } from '../helpers/support.js';

const test = tagged('target');

function reindexElements() {
  return {
    '#low-delay-warning': new FakeElement('dialog', { lazy: true }),
    '#start-reindex-btn': new FakeElement('button', { disabled: true }),
    '#preview-reindex-btn': new FakeElement('button', { disabled: true }),
    '#include-unpublished': new FakeElement('input', { disabled: true }),
  };
}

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

test('an unpublished root selects offline discovery and changing the option clears preview', async (t) => {
  const env = createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: reindexElements(),
    window: { sv: { PageContext: { csrfToken: 'test-token' } } },
    respond(request) {
      if (request.url.pathname === '/rest-api/1/0/19.abc/properties') {
        return {
          'jcr:uuid': '19.abc',
          'jcr:primaryType': 'sv:page',
          displayName: 'Unpublished',
          published: false,
        };
      }
      if (request.url.pathname === '/rest-api/1/0/19.abc/nodes') return [];
      if (request.url.pathname === '/rest-api/1/1/19.abc/nodes') {
        return fakeResponse({}, { status: 404 });
      }
    },
  });

  await importFresh('views/re-index/re-index.js');
  const toggle = env.$('#include-unpublished');
  assert.equal(toggle.checked, true);
  assert.equal(toggle.disabled, false);
  assert.equal(env.$('#preview-reindex-btn').disabled, false);
  assert.equal(env.$('#error').textContent, '');
  assert.equal(env.$('#current-node-id').textContent, '19.abc');

  await env.$('#preview-reindex-btn').emit('click');
  await waitFor(
    () =>
      env.$('#summary-text').textContent === env.message('reindex_statusPreviewReady') &&
      !toggle.disabled,
    'offline preview'
  );
  assert.ok(env.requests.some((request) => request.url.pathname === '/rest-api/1/0/19.abc/nodes'));
  assert.notEqual(env.$('#log-container').textContent, '');
  assert.notEqual(env.$('#summary-details').textContent, '');

  toggle.checked = false;
  await toggle.emit('change');
  assert.equal(env.$('#summary-text').textContent, env.message('reindex_previewModelChanged'));
  assert.equal(env.$('#summary-details').textContent, '');
  assert.equal(env.$('#log-container').textContent, '');
  assert.equal(env.$('#preview-reindex-btn').disabled, false);
  await env.$('#preview-reindex-btn').emit('click');
  await waitFor(
    () =>
      env.$('#summary-text').textContent === env.message('reindex_statusPreviewReady') &&
      !toggle.disabled,
    'online preview'
  );
  assert.ok(!env.requests.some((request) => request.url.pathname === '/rest-api/1/1/19.abc/nodes'));
  assert.ok(
    env.$('#log-container').textContent.includes(env.message('reindex_unpublishedRootSkipped'))
  );
  assert.ok(env.$('#summary-details').textContent.startsWith('0 '));
  toggle.checked = true;
  await toggle.emit('change');
  assert.equal(env.$('#log-container').textContent, '');
  assert.equal(env.$('#summary-details').textContent, '');

  toggle.checked = false;
  await toggle.emit('change');
  await env.$('#preview-reindex-btn').emit('click');
  await waitFor(
    () =>
      env.$('#summary-text').textContent === env.message('reindex_statusPreviewReady') &&
      !toggle.disabled,
    'empty preview'
  );
  await env.$('#start-reindex-btn').emit('click');
  await waitFor(
    () =>
      env.$('#summary-text').textContent === env.message('reindex_statusReindexCompleted') &&
      !toggle.disabled,
    'empty reindex'
  );
  assert.ok(!env.requests.some((request) => request.method === 'PUT'));
  assert.ok(
    env.$('#log-container').textContent.includes(env.message('reindex_unpublishedRootSkipped'))
  );
  assert.equal(
    env.$('#summary-details').textContent,
    env.message('reindex_processedIndexedCounts', '0', '0')
  );
  assert.deepEqual(
    env.requests
      .filter((request) => request.url.pathname.endsWith('/properties'))
      .map((request) => request.url.pathname),
    ['/rest-api/1/0/19.abc/properties']
  );
});

test('changing the model clears a failed preview buffered while hidden', async (t) => {
  const env = createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: reindexElements(),
    window: { sv: { PageContext: { csrfToken: 'test-token' } } },
    respond(request) {
      if (request.url.pathname.endsWith('/properties')) {
        return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true };
      }
      return fakeResponse({}, { status: 500 });
    },
  });
  env.document.hidden = true;

  await importFresh('views/re-index/re-index.js');
  await env.$('#preview-reindex-btn').emit('click');
  const toggle = env.$('#include-unpublished');
  await waitFor(
    () => env.$('#status-wrapper .badge').className === 'badge badge-error' && !toggle.disabled,
    'failed preview'
  );
  toggle.checked = true;
  await toggle.emit('change');
  env.document.hidden = false;
  await env.document.emit('visibilitychange');
  assert.equal(env.$('#log-container').textContent, '');
  assert.equal(env.$('#summary-text').textContent, env.message('reindex_previewModelChanged'));
  assert.equal(env.$('#summary-details').textContent, '');
});

test('changing the model retains the log from a completed reindex', async (t) => {
  const env = createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: reindexElements(),
    window: { sv: { PageContext: { csrfToken: 'test-token' } } },
    respond(request) {
      if (request.url.pathname.endsWith('/properties')) {
        return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true };
      }
      return [];
    },
  });

  await importFresh('views/re-index/re-index.js');
  await env.$('#start-reindex-btn').emit('click');
  const toggle = env.$('#include-unpublished');
  await waitFor(
    () =>
      env.$('#summary-text').textContent === env.message('reindex_statusReindexCompleted') &&
      !toggle.disabled,
    'completed reindex'
  );
  const log = env.$('#log-container').textContent;
  assert.notEqual(log, '');
  toggle.checked = true;
  await toggle.emit('change');
  assert.equal(env.$('#log-container').textContent, log);
  assert.equal(env.$('#summary-text').textContent, env.message('reindex_statusReindexCompleted'));
});

for (const [description, published] of [
  ['published', true],
  ['missing publication status', undefined],
]) {
  test(`${description} root defaults to online discovery but allows opting in`, async (t) => {
    const env = createEnvironment(t, {
      url: viewUrl('views/re-index/re-index.html', {
        origin: 'https://example.test',
        anchorTabId: '42',
        rootNodeId: '19.abc',
      }),
      elements: reindexElements(),
      window: { sv: { PageContext: { csrfToken: 'test-token' } } },
      respond(request) {
        if (request.url.pathname === '/rest-api/1/0/19.abc/properties') {
          return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published };
        }
        if (request.url.pathname === '/rest-api/1/0/19.abc/nodes') return [];
      },
    });

    await importFresh('views/re-index/re-index.js');
    const toggle = env.$('#include-unpublished');
    assert.equal(toggle.checked, false);
    toggle.checked = true;
    await toggle.emit('change');
    await env.$('#preview-reindex-btn').emit('click');
    await waitFor(
      () => env.requests.some((request) => request.url.pathname === '/rest-api/1/0/19.abc/nodes'),
      'offline preview'
    );
    await waitFor(() => !toggle.disabled, 'offline preview completion');
  });
}

test('reindex reports an invalid root publication status', async (t) => {
  const env = createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: reindexElements(),
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: 'false' }),
  });

  await importFresh('views/re-index/re-index.js');
  assert.equal(env.$('#preview-reindex-btn').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('reindex_invalidPublishedStatus'))
  );
});

test('reindex keeps controls disabled if the CSRF token is unavailable', async (t) => {
  const env = createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: reindexElements(),
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page' }),
  });

  await importFresh('views/re-index/re-index.js');

  assert.equal(env.$('#current-node-id').textContent, '19.abc');
  assert.equal(env.$('#start-reindex-btn').disabled, true);
  assert.equal(env.$('#preview-reindex-btn').disabled, true);
  assert.equal(env.$('#include-unpublished').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('reindex_csrfTokenMissing'))
  );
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
