import assert from 'node:assert/strict';
import { FakeElement } from '../../helpers/dom.js';
import { createEnvironment, fakeResponse, viewUrl } from '../../helpers/environment.js';
import { importFresh, tagged, waitFor } from '../../helpers/support.js';

const test = tagged('re-index');

const REINDEX_VIEW = 'views/re-index/re-index.js';

/**
 * Opens the reindex view for root 19.abc in tab 42. The page exposes a CSRF token unless
 * `csrfToken` is null.
 */
function createReindexView(t, { csrfToken = 'test-token', ...options } = {}) {
  return createEnvironment(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
      rootNodeId: '19.abc',
    }),
    elements: {
      '#low-delay-warning': new FakeElement('dialog', { lazy: true }),
      '#start-reindex-btn': new FakeElement('button', { disabled: true }),
      '#preview-reindex-btn': new FakeElement('button', { disabled: true }),
      '#include-unpublished': new FakeElement('input', { disabled: true }),
    },
    window: csrfToken ? { sv: { PageContext: { csrfToken } } } : {},
    ...options,
  });
}

test('an unpublished root selects offline discovery and changing the option clears preview', async (t) => {
  const env = createReindexView(t, {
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

  await importFresh(REINDEX_VIEW);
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
  const env = createReindexView(t, {
    respond(request) {
      if (request.url.pathname.endsWith('/properties')) {
        return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true };
      }
      return fakeResponse({}, { status: 500 });
    },
  });
  env.document.hidden = true;

  await importFresh(REINDEX_VIEW);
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
  const env = createReindexView(t, {
    respond(request) {
      if (request.url.pathname.endsWith('/properties')) {
        return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true };
      }
      return [];
    },
  });

  await importFresh(REINDEX_VIEW);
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
    const env = createReindexView(t, {
      respond(request) {
        if (request.url.pathname === '/rest-api/1/0/19.abc/properties') {
          return { 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published };
        }
        if (request.url.pathname === '/rest-api/1/0/19.abc/nodes') return [];
      },
    });

    await importFresh(REINDEX_VIEW);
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
  const env = createReindexView(t, {
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: 'false' }),
  });

  await importFresh(REINDEX_VIEW);
  assert.equal(env.$('#preview-reindex-btn').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('reindex_invalidPublishedStatus'))
  );
});

test('reindex keeps controls disabled if the CSRF token is unavailable', async (t) => {
  const env = createReindexView(t, {
    csrfToken: null,
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page' }),
  });

  await importFresh(REINDEX_VIEW);

  assert.equal(env.$('#current-node-id').textContent, '19.abc');
  assert.equal(env.$('#start-reindex-btn').disabled, true);
  assert.equal(env.$('#preview-reindex-btn').disabled, true);
  assert.equal(env.$('#include-unpublished').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('reindex_csrfTokenMissing'))
  );
});

test('reindex reports a missing root node ID before making requests', async (t) => {
  const env = createReindexView(t, {
    url: viewUrl('views/re-index/re-index.html', {
      origin: 'https://example.test',
      anchorTabId: '42',
    }),
  });

  await importFresh(REINDEX_VIEW);

  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('reindex_rootIdMissing'))
  );
  assert.equal(env.requests.length, 0);
});

test('reindex disables operations and cancels activity when target access is lost', async (t) => {
  const env = createReindexView(t, {
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true }),
  });
  await importFresh(REINDEX_VIEW);
  const requestCount = env.requests.length;

  await env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });

  assert.equal(env.$('#start-reindex-btn').disabled, true);
  assert.equal(env.$('#preview-reindex-btn').disabled, true);
  assert.equal(env.$('#include-unpublished').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_warningPrefix', env.message('common_targetClosed'))
  );
  await env.$('#start-reindex-btn').emit('click');
  await env.$('#preview-reindex-btn').emit('click');
  assert.equal(env.requests.length, requestCount);
});

test('reindex falls back to the edit-mode CSRF token', async (t) => {
  const env = createReindexView(t, {
    csrfToken: null,
    window: { bootstrapData: { csrfToken: 'edit-token' } },
    respond: () => ({ 'jcr:uuid': '19.abc', 'jcr:primaryType': 'sv:page', published: true }),
  });

  await importFresh(REINDEX_VIEW);

  assert.equal(env.$('#error').textContent, '');
  assert.equal(env.$('#start-reindex-btn').disabled, false);
  assert.equal(env.$('#preview-reindex-btn').disabled, false);
  assert.ok(env.executions.every((call) => call.tabId === 42));
});

test('reindex actions without root properties report them missing', async (t) => {
  const env = createReindexView(t, {
    respond: () => fakeResponse({}, { status: 500 }),
  });
  await importFresh(REINDEX_VIEW);
  assert.match(env.$('#error').textContent, /500/);
  const requestCount = env.requests.length;

  for (const button of ['#start-reindex-btn', '#preview-reindex-btn']) {
    env.$('#error').textContent = '';
    await env.$(button).emit('click');
    await waitFor(() => env.$('#error').textContent !== '', button);
    assert.equal(env.$('#error').textContent, env.message('reindex_missingRootProperties'));
  }
  assert.equal(env.requests.length, requestCount);
});
