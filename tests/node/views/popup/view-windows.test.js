import assert from 'node:assert/strict';
import { initFindLogin } from '../../../../src/views/popup/modules/find-login.js';
import { initOpenDocs } from '../../../../src/views/popup/modules/open-docs.js';
import { initOpenOptions } from '../../../../src/views/popup/modules/open-options.js';
import { initProperties } from '../../../../src/views/popup/modules/properties.js';
import { initReindex } from '../../../../src/views/popup/modules/re-index.js';
import { initSearch } from '../../../../src/views/popup/modules/search.js';
import { FakeElement } from '../../helpers/dom.js';
import { createEnvironment } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('popup');

const tab = { id: 42, url: 'https://example.test/page' };

const openers = [
  {
    name: 'find login',
    path: '/views/find-login/find-login.html',
    size: { width: 800, height: 600 },
    params: { origin: 'https://example.test', anchorTabId: '42' },
    failureKey: 'common_errorOpeningWindow',
    async open(env) {
      await initFindLogin(tab);
      await env.$('#find-login').emit('click');
    },
  },
  {
    name: 'reindex',
    path: '/views/re-index/re-index.html',
    size: { width: 800, height: 600 },
    params: { origin: 'https://example.test', anchorTabId: '42', rootNodeId: '19.abc' },
    failureKey: 'common_errorOpeningWindow',
    async open(env) {
      await initReindex(tab, '19.abc');
      await env.$('#reindex-tree').emit('click');
    },
  },
  {
    name: 'search',
    path: '/views/search/search.html',
    size: { width: 800, height: 600 },
    params: { origin: 'https://example.test', anchorTabId: '42', siteId: '2.abc', version: '0' },
    failureKey: 'common_errorOpeningWindow',
    async open(env) {
      await initSearch(tab, '2.abc', true);
      await env.$('#open-search').emit('click');
    },
  },
  {
    name: 'properties',
    path: '/views/properties/properties.html',
    size: { width: 1000, height: 600 },
    params: { origin: 'https://example.test', version: '1', node: '4.abc', anchorTabId: '42' },
    failureKey: 'common_errorPrefix',
    async open(env) {
      env.$('input[name="version"]:checked').value = '1';
      await initProperties(tab, { pageId: '4.abc' });
      await env.$('#properties-form').emit('submit', {
        submitter: new FakeElement('button', { value: 'getCurrentPage' }),
      });
    },
  },
];

for (const { name, path, size, params, failureKey, open } of openers) {
  test(`${name} opens its view in a popup window bound to the tab`, async (t) => {
    const env = createEnvironment(t, { tab });

    await open(env);

    assert.equal(env.createdWindows.length, 1, env.$('#error').textContent);
    const { type, width, height } = env.createdWindows[0];
    assert.deepEqual({ type, width, height }, { type: 'popup', ...size });
    const opened = env.openedWindowUrl();
    assert.equal(opened.pathname, path);
    assert.deepEqual(Object.fromEntries(opened.searchParams), params);
  });

  test(`${name} reports a window that cannot be opened`, async (t) => {
    const env = createEnvironment(t, {
      tab,
      browser: {
        windows: {
          async create() {
            throw new Error('blocked');
          },
        },
      },
    });

    await open(env);

    assert.equal(env.$('#error').textContent, env.message(failureKey, 'blocked'));
  });
}

test('popup windows use the browser namespace and preserve special characters in node IDs', async (t) => {
  const env = createEnvironment(t, {
    tab,
    globals: { chrome: undefined },
    elements: { '#properties-id-input': { value: '19.abc&version=0 +#' } },
  });
  env.$('input[name="version"]:checked').value = '1';

  await initReindex(tab, '19.abc&test=1 +#');
  await env.$('#reindex-tree').emit('click');
  await initProperties(tab, null);
  await env.$('#properties-form').emit('submit', { submitter: { value: 'getProperties' } });

  assert.equal(env.createdWindows.length, 2, env.$('#error').textContent);
  assert.equal(env.openedWindowUrl(0).searchParams.get('rootNodeId'), '19.abc&test=1 +#');
  const properties = env.openedWindowUrl(1).searchParams;
  assert.equal(properties.get('node'), '19.abc&version=0 +#');
  assert.equal(properties.get('version'), '1');
});

test('popup buttons are enabled once the target page URL is known', async (t) => {
  const env = createEnvironment(t, {
    tab,
    elements: { '#find-login': { disabled: true }, '#reindex-tree': { disabled: true } },
  });

  await initFindLogin({ id: 42 });
  await initReindex({ id: 42 }, '19.abc');
  assert.equal(env.$('#find-login').disabled, true);
  assert.equal(env.$('#reindex-tree').disabled, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('common_errorPrefix', env.message('popup_noActiveTabUrlFound'))
  );

  await initFindLogin(tab);
  await initReindex(tab, '19.abc');
  assert.equal(env.$('#find-login').disabled, false);
  assert.equal(env.$('#reindex-tree').disabled, false);
});

test('popup reports failures opening the user guide', async (t) => {
  const env = createEnvironment(t, {
    tab,
    browser: {
      tabs: {
        async create() {
          throw new Error('tabs blocked');
        },
      },
    },
  });
  await initOpenDocs();

  await env.$('#open-docs').emit('click');

  assert.equal(env.$('#error').textContent, env.message('common_errorPrefix', 'tabs blocked'));
});

test('popup reports failures opening extension options', async (t) => {
  const env = createEnvironment(t, {
    tab,
    browser: {
      runtime: {
        async openOptionsPage() {
          throw new Error('options blocked');
        },
      },
    },
  });
  await initOpenOptions();

  await env.$('#open-options').emit('click');

  assert.equal(env.$('#error').textContent, env.message('common_errorPrefix', 'options blocked'));
});
