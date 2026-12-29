import assert from 'node:assert/strict';
import { createEnvironment, fakeResponse } from '../helpers/environment.js';
import { getMessageText, importFresh, tagged } from '../helpers/support.js';

const test = tagged('popup');

const getProperties = "button[type='submit'][value='getProperties']";
const getCurrentPage = "button[type='submit'][value='getCurrentPage']";

function createHarness(
  t,
  {
    editorError = false,
    editorMissing = false,
    parameterError = false,
    cookieError = false,
    docsError = false,
    locale = 'en',
  } = {}
) {
  const context = { pageId: '19.abc', siteId: '2.abc', userIdentityId: '4.abc' };
  const inEditor = editorError || editorMissing;
  const env = createEnvironment(t, {
    locale,
    tab: {
      id: 42,
      url: inEditor ? 'https://example.test/edit/19.abc/file' : 'https://example.test/page',
    },
    window: inEditor ? {} : { sv: { PageContext: context } },
    elements: { '#content-frame': { contentWindow: { sv: { PageContext: context } } } },
    elementDefaults: { disabled: true },
    missingElements: docsError ? ['#open-docs'] : [],
  });
  if (cookieError) env.failWithRuntimeError('permissions', 'contains', 'Cookie access failed');
  env.hooks.beforeExecute = ({ world, args }) => {
    if (editorError && args.length > 0) throw new Error('Editor access failed');
    if (parameterError && world !== 'MAIN') throw new Error('Parameter access failed');
  };
  env.sectionError = (sectionKey, reason) =>
    env.message('popup_sectionInitializationFailed', env.message(sectionKey), reason);
  return env;
}

test('a failed popup section reports its error while other sections remain usable', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, cookieError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    [
      env.sectionError('common_sessionParameters', 'Parameter access failed'),
      env.sectionError('popup_consentCookie', 'Cookie access failed'),
    ].join(' ')
  );
  assert.equal(errors.mock.callCount(), 2);
  assert.ok(errors.mock.calls[0].arguments[0].includes(env.message('common_sessionParameters')));
  assert.ok(errors.mock.calls[1].arguments[0].includes(env.message('popup_consentCookie')));
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$('#open-search').disabled, false);
  assert.equal(env.$('#reindex-tree').disabled, false);
  assert.ok(env.$('#open-docs').hasListener('click'));
  assert.ok(env.$('#open-options').hasListener('click'));
});

test('an editor access failure leaves unrelated popup features usable without guessing the node', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { editorError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    env.sectionError('popup_currentNode', 'Editor access failed')
  );
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$(getCurrentPage).disabled, true);
  assert.equal(env.$('#reindex-tree').disabled, true);
  assert.equal(env.$('#open-search').disabled, false);
  assert.equal(env.$('#properties-offline-mode').checked, true);
});

test('an absent editor node is not reported as an access failure', async (t) => {
  const env = createHarness(t, { editorMissing: true });

  await importFresh('views/popup/popup.js');

  assert.equal(env.$('#error').textContent, '');
  assert.equal(env.$(getCurrentPage).disabled, true);
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$('#open-search').disabled, false);
});

test('a documentation initialization failure does not hide earlier errors or block options', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, docsError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    [
      env.sectionError('common_sessionParameters', 'Parameter access failed'),
      env.sectionError('popup_openUserGuide', 'Required element not found: #open-docs'),
    ].join(' ')
  );
  assert.equal(errors.mock.callCount(), 2);
  assert.ok(env.$('#open-options').hasListener('click'));
});

test('popup initialization errors follow the selected language', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, locale: 'sv' });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    env.sectionError('common_sessionParameters', 'Parameter access failed')
  );
  assert.notEqual(
    env.$('#error').textContent,
    getMessageText('en', 'popup_sectionInitializationFailed', [
      getMessageText('en', 'common_sessionParameters'),
      'Parameter access failed',
    ])
  );
});

for (const { name, tab, messageKey } of [
  { name: 'without a URL', tab: { id: 42 }, messageKey: 'popup_unableToAccessActiveTabUrl' },
  {
    name: 'without a tab ID',
    tab: { url: 'https://example.test/page' },
    messageKey: 'popup_missingTabId',
  },
  {
    name: 'on a non-HTTP page',
    tab: { id: 42, url: 'chrome://extensions/' },
    messageKey: 'popup_activeTabHttpRequired',
  },
]) {
  test(`the popup rejects an invocation tab ${name} but keeps docs and options usable`, async (t) => {
    const env = createEnvironment(t, { tab, elementDefaults: { disabled: true } });

    await importFresh('views/popup/popup.js');

    assert.equal(
      env.$('#error').textContent,
      env.message('common_errorPrefix', env.message(messageKey))
    );
    assert.equal(env.executions.length, 0);
    assert.equal(env.$(getProperties).disabled, true);
    assert.ok(env.$('#open-docs').hasListener('click'));
    assert.ok(env.$('#open-options').hasListener('click'));
  });
}

class ScriptDOMParser {
  parseFromString(html) {
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    return {
      querySelectorAll: (selector) =>
        selector === 'script'
          ? scripts.map(([, textContent]) => ({ textContent, getAttribute: () => null }))
          : [],
    };
  }
}

function createNonSitevisionHarness(t) {
  return createEnvironment(t, {
    tab: { id: 42, url: 'https://example.test/page' },
    elementDefaults: { disabled: true },
    globals: { DOMParser: ScriptDOMParser },
    respond: ({ url }) =>
      url.href === 'https://example.test/'
        ? fakeResponse('<html><script>var sv = {};</script></html>')
        : undefined,
  });
}

test('the popup checks the start page once and caches a rejected site', async (t) => {
  const env = createNonSitevisionHarness(t);

  await importFresh('views/popup/popup.js');

  const expected = env.message('common_errorPrefix', env.message('popup_activeTabNotSitevision'));
  assert.equal(env.$('#error').textContent, expected);
  assert.deepEqual(
    env.requests.map((request) => request.url.href),
    ['https://example.test/']
  );
  assert.deepEqual(await browser.storage.session.get(null), { 'https://example.test': false });

  env.$('#error').textContent = '';
  await importFresh('views/popup/popup.js');

  assert.equal(env.$('#error').textContent, expected);
  assert.equal(env.requests.length, 1);
});

test('the popup does not cache a failed Sitevision verification request', async (t) => {
  const env = createEnvironment(t, {
    tab: { id: 42, url: 'https://example.test/page' },
    elementDefaults: { disabled: true },
    globals: { DOMParser: ScriptDOMParser },
    respond: ({ url }) =>
      url.href === 'https://example.test/'
        ? fakeResponse('', { status: 503, statusText: 'Service Unavailable' })
        : undefined,
  });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    env.message(
      'common_errorPrefix',
      'Failed to verify Sitevision site (HTTP 503 Service Unavailable).'
    )
  );
  assert.deepEqual(await browser.storage.session.get(null), {});
  assert.equal(env.requests.length, 1);
});

test('the popup records a site with a page context as Sitevision without fetching', async (t) => {
  const env = createHarness(t);

  await importFresh('views/popup/popup.js');

  assert.equal(env.$('#error').textContent, '');
  assert.deepEqual(env.requests, []);
  assert.deepEqual(await browser.storage.session.get(null), { 'https://example.test': true });
});

function createReloadHarness(t, browserName) {
  const tabListeners = [];
  const env = createEnvironment(t, {
    tab: { id: 42, url: 'https://example.test/page' },
    window: { sv: { PageContext: { pageId: '19.abc', siteId: '2.abc' } } },
    browser: {
      runtime: { getBrowserInfo: async () => ({ name: browserName }) },
      tabs: { onUpdated: { addListener: (listener) => tabListeners.push(listener) } },
    },
  });
  let closed = false;
  env.window.close = () => {
    closed = true;
  };
  return {
    env,
    tabListeners,
    isClosed: () => closed,
    reload: (tabId = 42, status = 'complete') =>
      Promise.all(tabListeners.map((listener) => listener(tabId, { status }))),
  };
}

test('reloading the invocation tab rebuilds the popup in Chromium', async (t) => {
  const h = createReloadHarness(t, 'Chrome');
  await importFresh('views/popup/popup.js');
  const executionsAfterInit = h.env.executions.length;

  await h.reload(7);
  await h.reload(42, 'loading');
  assert.equal(h.env.executions.length, executionsAfterInit);

  await h.reload();

  assert.equal(h.isClosed(), false);
  assert.ok(h.env.executions.length > executionsAfterInit);
  assert.equal(h.tabListeners.length, 1);
});

test('reloading the invocation tab closes the popup in Firefox', async (t) => {
  const h = createReloadHarness(t, 'Firefox');
  await importFresh('views/popup/popup.js');
  const executionsAfterInit = h.env.executions.length;

  await h.reload();

  assert.equal(h.isClosed(), true);
  assert.equal(h.env.executions.length, executionsAfterInit);
});
