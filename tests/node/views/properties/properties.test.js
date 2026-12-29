import assert from 'node:assert/strict';
import { i18n } from '../../../../src/api/index.js';
import { FakeButton, FakeElement } from '../../helpers/dom.js';
import { createEnvironment, viewUrl } from '../../helpers/environment.js';
import {
  deferred,
  importFresh,
  importSource,
  startedBefore,
  tagged,
  waitFor,
} from '../../helpers/support.js';

const test = tagged('properties');

const anchorTab = { id: 42, url: 'https://example.test/page' };

function createHarness(t, { highlight = false } = {}) {
  const state = { beforeResponse: undefined };
  const versionRadios = [
    new FakeElement('input', { value: '1', name: 'version' }),
    new FakeElement('input', { value: '0', name: 'version' }),
  ];
  const versionSelector = new FakeElement('fieldset');
  versionSelector.selectors['input[name="version"]'] = versionRadios;
  const env = createEnvironment(t, {
    url: viewUrl('views/properties/properties.html', {
      origin: 'https://example.test',
      node: '19.abc',
      version: 1,
      anchorTabId: 42,
    }),
    settings: { useSyntaxHighlighting: highlight },
    elements: { '#model-version-selector': versionSelector },
    respond: async ({ url }) => {
      await state.beforeResponse?.(url);
      return { path: url.pathname };
    },
  });
  // The view stays bound to its anchor tab even when another tab becomes active.
  env.hooks.beforeTabAccess = (tabId) => assert.equal(tabId, anchorTab.id);
  env.hooks.beforeExecute = ({ tabId }) => assert.equal(tabId, anchorTab.id);
  const { $ } = env;

  return {
    env,
    state,
    $,
    versionRadios,
    pre: $('.json-holder pre'),
    get paths() {
      return env.requests.map((request) => request.url.pathname);
    },
    get search() {
      return new URLSearchParams(env.window.location.search);
    },
    async init() {
      const { initPropertiesView } = await importSource(
        'views/properties/modules/initPropertiesView.js'
      );
      await i18n.initialize();
      await initPropertiesView();
    },
    showsPath: (path) => () => $('.json-holder pre').textContent.includes(path),
  };
}

test('properties modules can be imported without initializing the view', async () => {
  await importSource('views/properties/modules/initPropertiesView.js');
});

test('properties navigation retains its target and restores version and controls in history', async (t) => {
  const h = createHarness(t);
  const { $ } = h;
  await importFresh('views/properties/properties.js');
  await waitFor(h.showsPath('/1/1/19.abc/properties'), 'the online properties');
  const [onlineVersion, offlineVersion] = h.versionRadios;
  assert.equal(onlineVersion.checked, true);
  assert.equal(offlineVersion.checked, false);
  assert.equal(h.env.document.title, 'https://example.test/rest-api/1/1/19.abc/properties');
  assert.equal($('#request-url').href, h.env.document.title);

  h.env.setTab({ id: 43, url: 'https://other.test/page' });
  assert.equal($('#back').disabled, true);
  assert.equal($('#forward').disabled, true);
  offlineVersion.checked = true;
  await offlineVersion.emit('change');
  assert.equal(h.search.get('version'), '0');
  assert.match($('.json-holder pre').textContent, /\/1\/0\/19\.abc\/properties/);
  assert.equal(onlineVersion.checked, false);
  assert.equal(offlineVersion.checked, true);
  assert.equal($('#request-url').href, 'https://example.test/rest-api/1/0/19.abc/properties');
  assert.equal($('#back').disabled, false);

  void $('#back').emit('click');
  await waitFor(h.showsPath('/1/1/19.abc/properties'), 'the online properties after Back');
  assert.equal(h.search.get('version'), '1');
  assert.equal(onlineVersion.checked, true);
  assert.equal(offlineVersion.checked, false);
  assert.equal($('#forward').disabled, false);

  void $('#forward').emit('click');
  await waitFor(h.showsPath('/1/0/19.abc/properties'), 'the offline properties after Forward');
  assert.equal(h.search.get('version'), '0');
  assert.equal(onlineVersion.checked, false);
  assert.equal(offlineVersion.checked, true);
  assert.deepEqual(h.paths, [
    '/rest-api/1/1/19.abc/properties',
    '/rest-api/1/0/19.abc/properties',
    '/rest-api/1/1/19.abc/properties',
    '/rest-api/1/0/19.abc/properties',
  ]);
});

test('properties heading follows the selected endpoint and browser history', async (t) => {
  const h = createHarness(t);
  const { env, $ } = h;
  await h.init();
  const title = () => $('#properties-title').textContent;

  assert.equal(title(), env.message('properties_properties'));

  const endpointRadios = $('#endpoint-selector').children.map((label) => label.children[0]);
  const nodesRadio = endpointRadios.find((radio) => radio.value === 'nodes');
  assert.ok(nodesRadio);
  nodesRadio.checked = true;
  await nodesRadio.emit('change');
  await waitFor(() => h.paths.includes('/rest-api/1/1/19.abc/nodes'), 'the nodes request');
  assert.equal(title(), env.message('properties_endpointNodes'));

  const contentNodesRadio = endpointRadios.find((radio) => radio.value === 'contentnodes');
  assert.ok(contentNodesRadio);
  contentNodesRadio.checked = true;
  await contentNodesRadio.emit('change');
  await waitFor(
    () => h.paths.includes('/rest-api/1/1/19.abc/contentnodes'),
    'the content nodes request'
  );
  assert.equal(title(), env.message('properties_endpointContentNodes'));

  void $('#back').emit('click');
  await waitFor(() => title() === env.message('properties_endpointNodes'), 'the nodes heading');
  await waitFor(h.showsPath('/1/1/19.abc/nodes'), 'the nodes response');
  assert.equal(nodesRadio.checked, true);

  void $('#back').emit('click');
  await waitFor(() => title() === env.message('properties_properties'), 'the properties heading');
  await waitFor(h.showsPath('/1/1/19.abc/properties'), 'the properties response');
  assert.equal($('#endpoint-selector').children[0].children[0].checked, true);
});

test('highlighted node IDs still navigate after renderer initialization', async (t) => {
  const h = createHarness(t, { highlight: true });
  await h.init();

  const node = new FakeElement('span', { textContent: '"19.def"' });
  node.closestTargets = { '.json-id': node };
  await h.pre.emit('click', { target: node });
  await waitFor(
    () => h.env.document.title === 'https://example.test/rest-api/1/1/19.def/properties',
    'the navigated node'
  );

  assert.ok(h.paths.includes('/rest-api/1/1/19.def/properties'));
  assert.equal(h.search.get('node'), '19.def');
});

test('a date copy button copies the formatted date without navigating', async (t) => {
  const h = createHarness(t, { highlight: true });
  await h.init();

  const button = new FakeButton();
  button.dataset = { copyDate: '2023-11-14T22:13:20.000Z' };
  button.closestTargets = { '.json-id-copy[data-copy-date]': button };
  const requestCount = h.paths.length;
  await h.pre.emit('click', { target: button });

  assert.deepEqual(h.env.clipboard.writes, [button.dataset.copyDate]);
  assert.equal(h.paths.length, requestCount);
});

test('properties action failures are shown in the view and preserve or restore UI state', async (t) => {
  const h = createHarness(t);
  await h.init();
  t.mock.method(console, 'error', () => {});

  t.mock.method(navigator.clipboard, 'writeText', async () => {
    throw new Error('Clipboard unavailable');
  });
  await h.$('#copy').emit('click');
  assert.equal(
    h.$('#properties-action-error').textContent,
    h.env.message('common_errorPrefix', 'Clipboard unavailable')
  );

  h.env.browser.storage.local.set = async () => {
    throw new Error('Preference unavailable');
  };
  await h.$('#wrap').emit('click');
  assert.equal(h.$('#wrap').getAttribute('aria-pressed'), 'false');
  assert.equal(h.pre.classList.contains('wrap'), false);
  assert.equal(
    h.$('#properties-action-error').textContent,
    h.env.message('common_errorPrefix', 'Preference unavailable')
  );
});

test('a later navigation remains visible when an earlier request finishes last', async (t) => {
  const h = createHarness(t);
  const { $ } = h;
  await h.init();

  const started = deferred();
  const released = deferred();
  h.state.beforeResponse = async (url) => {
    if (url.pathname === '/rest-api/1/0/19.abc/properties') {
      started.resolve();
      await released.promise;
    }
  };

  const [onlineVersion, offlineVersion] = h.versionRadios;
  offlineVersion.checked = true;
  const first = offlineVersion.emit('change');
  try {
    await startedBefore(started.promise, first);
    onlineVersion.checked = true;
    await onlineVersion.emit('change');
  } finally {
    released.resolve();
    await first;
  }

  assert.equal(h.search.get('version'), '1');
  assert.match($('.json-holder pre').textContent, /\/1\/1\/19\.abc\/properties/);
  assert.equal(h.env.document.title, 'https://example.test/rest-api/1/1/19.abc/properties');
});

test('renderer initialization errors are displayed in the properties view', async (t) => {
  const h = createHarness(t);
  const getOptions = h.env.browser.storage.sync.get;
  h.env.browser.storage.sync.get = async (defaults) => {
    if ('useSyntaxHighlighting' in defaults) throw new Error('Settings unavailable');
    return getOptions(defaults);
  };

  await importFresh('views/properties/properties.js');
  await waitFor(() => h.pre.textContent.includes('Settings unavailable'), 'the settings error');

  assert.equal(h.pre.textContent, h.env.message('common_errorPrefix', 'Settings unavailable'));
  assert.equal(h.paths.length, 0);
});

test('request failures show API payloads as formatted JSON and other errors as fetch failures', async (t) => {
  const h = createHarness(t);
  await h.init();

  h.state.beforeResponse = () => {
    throw new Error('{"status":403,"message":"Denied"}');
  };
  const [onlineVersion, offlineVersion] = h.versionRadios;
  offlineVersion.checked = true;
  await offlineVersion.emit('change');
  assert.equal(
    h.pre.textContent,
    `${h.env.message('properties_apiError')}: ${JSON.stringify({ status: 403, message: 'Denied' }, null, 2)}`
  );

  h.state.beforeResponse = () => {
    throw new Error('Network unavailable');
  };
  onlineVersion.checked = true;
  await onlineVersion.emit('change');
  assert.equal(
    h.pre.textContent,
    `${h.env.message('properties_fetchFailed')}: Network unavailable`
  );
  assert.equal(h.env.$('#error').textContent, '');
});

test('properties view rejects an invalid target before making requests', async (t) => {
  const h = createHarness(t);
  h.env.window.history.replaceState(
    null,
    '',
    '?origin=https%3A%2F%2Fexample.test&node=19.abc&anchorTabId=1e2'
  );
  await h.init();

  assert.equal(
    h.pre.textContent,
    h.env.message('common_errorPrefix', h.env.message('common_invalidViewContext'))
  );
  assert.equal(h.env.sentMessages.length, 0);
  assert.equal(h.paths.length, 0);
});

test('popstate falls back to the URL for missing or malformed history fields', async (t) => {
  const h = createHarness(t);
  await h.init();
  await waitFor(h.showsPath('/1/1/19.abc/properties'), 'the initial properties');

  h.env.window.history.replaceState(
    null,
    '',
    '?origin=https%3A%2F%2Fexample.test&node=7.def&version=0&anchorTabId=42&endpoint=nodes'
  );
  await h.env.window.emit('popstate', { state: { node: 5, version: '2', endpoint: 'unknown' } });
  await waitFor(h.showsPath('/1/0/7.def/nodes'), 'the URL-derived target');

  await h.env.window.emit('popstate', {
    state: { node: '8.ghi', version: '1', endpoint: 'contentnodes' },
  });
  await waitFor(h.showsPath('/1/1/8.ghi/contentnodes'), 'the history target');
  assert.equal(h.env.$('#error').textContent, '');
});

test('popstate request failures are shown in the response area', async (t) => {
  const h = createHarness(t);
  await h.init();
  await waitFor(h.showsPath('/1/1/19.abc/properties'), 'the initial properties');
  h.state.beforeResponse = () => {
    throw new Error('offline');
  };

  await h.env.window.emit('popstate', { state: { node: '8.ghi', version: '1' } });

  await waitFor(() => h.pre.textContent.includes('offline'), 'the failure');
  assert.equal(h.pre.textContent, `${h.env.message('properties_fetchFailed')}: offline`);
});
