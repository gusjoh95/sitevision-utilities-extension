import assert from 'node:assert/strict';
import { i18n } from '../../../src/api/index.js';
import { FakeElement, FakeFragment, FakeSelect } from '../../helpers/dom.js';
import { createEnvironment, fakeResponse, viewUrl } from '../../helpers/environment.js';
import { ANY, deferred, importFresh, importSource, tagged } from '../../helpers/support.js';

const test = tagged('search');

const origin = 'https://example.test';

function createSortRow() {
  const row = new FakeElement('li');
  const field = new FakeElement('input');
  const direction = new FakeElement('button', { attributes: { 'aria-pressed': 'false' } });
  const removeButton = new FakeElement('button');
  row.selectors = {
    li: row,
    input: field,
    '.search-sort-direction': direction,
    '.search-sort-remove': removeButton,
  };
  return Object.assign(row, { field, direction, removeButton });
}

async function createSearchHarness(t, { params = {} } = {}) {
  const state = {
    responseStatus: 200,
    searchResponse: [{ id: '12.abc', title: 'Result' }],
    indexResponse: [
      { id: '303.custom', name: 'Custom', type: 'sv:nodeIndex' },
      { id: '303.online-v1', name: 'Online', type: 'sv:nodeIndex' },
      { id: '301.user-v1', name: 'User', type: 'sv:applicationIndex' },
      { id: 'irrelevant', name: 'Other', type: 'sv:folder' },
    ],
  };
  const versions = [new FakeElement('input'), new FakeElement('input')];
  const sortTemplate = new FakeElement('template', { content: new FakeFragment() });
  const env = createEnvironment(t, {
    url: viewUrl('views/search/search.html', {
      origin,
      anchorTabId: 42,
      siteId: '2.abc',
      version: 1,
      ...params,
    }),
    pagehideOnCleanup: true,
    elements: {
      '#search-index': new FakeSelect(),
      '#search-query': { value: '*:*' },
      '#search-fields': { value: 'id, name, title, URI, svtype, lastModified' },
      '#search-limit': { value: '25' },
      '#search-sort-row': sortTemplate,
      '#open-search': { disabled: true },
      'input[name="version"][value="1"]': versions[0],
      'input[name="version"][value="0"]': versions[1],
    },
    elementLists: { 'input[name="version"]': versions },
    respond: ({ url }) =>
      fakeResponse(url.pathname.endsWith('/nodes') ? state.indexResponse : state.searchResponse, {
        status: state.responseStatus,
      }),
  });
  env.document.importNode = (template) => {
    assert.equal(template, sortTemplate.content);
    return createSortRow();
  };
  const { $ } = env;
  const form = $('#search-form');
  const shortcutSubmissions = t.mock.method(form, 'requestSubmit', () => {});
  await i18n.initialize();

  return {
    env,
    state,
    requests: env.requests,
    form,
    index: $('#search-index'),
    query: $('#search-query'),
    filter: $('#search-filter'),
    fields: $('#search-fields'),
    limit: $('#search-limit'),
    submitButton: $('#search-submit'),
    sortFieldset: $('#search-sort'),
    addSort: $('#search-add-sort'),
    error: $('#error'),
    status: $('#search-status'),
    results: $('#search-results'),
    openButton: $('#open-search'),
    shortcutSubmissions,
    get sortRows() {
      return $('#search-sort-rows').children;
    },
    async start() {
      const { initSearchView } = await importSource('views/search/modules/initSearchView.js');
      await initSearchView();
    },
    submit: () => form.emit('submit'),
    async changeVersion(version) {
      versions[0].checked = version === '1';
      versions[1].checked = version === '0';
      await versions[version === '1' ? 0 : 1].emit('change');
    },
    searchOptions: () => JSON.parse(env.requests.at(-1).url.searchParams.get('json')),
    errorMessage: (message) => env.message('common_errorPrefix', message),
  };
}

test('search console loads searchable indexes and sends queries through the target tab', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.requests[0].url.pathname, '/rest-api/1/1/2.abc_indexRepository/nodes');
  assert.deepEqual(
    h.index.options.slice(1).map((option) => option.value),
    ['303.custom', '303.online-v1', '301.user-v1']
  );
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);

  h.query.value = '+name.analyzed:(test & more)';
  h.filter.value = '  +svtype:page  ';
  h.fields.value = ' id, title, URI, , svtype, ';
  await h.submit();
  const search = h.requests.at(-1);
  assert.equal(search.url.pathname, '/rest-api/1/1/303.online-v1/search');
  assert.equal(search.url.searchParams.get('format'), 'json');
  assert.deepEqual(h.searchOptions(), {
    query: h.query.value,
    filterQuery: '+svtype:page',
    fields: ['id', 'title', 'URI', 'svtype'],
    limit: 25,
  });

  assert.equal(search.headers['X-Requested-With'], 'Sitevision-Utilities-Extension');
  assert.deepEqual(JSON.parse(h.results.textContent), h.state.searchResponse);
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 1, ANY));
});

test('search view rejects an invalid target before making requests', async (t) => {
  const h = await createSearchHarness(t, { params: { anchorTabId: '1e2', version: undefined } });

  await h.start();

  assert.equal(h.error.textContent, h.errorMessage(h.env.message('common_invalidViewContext')));
  assert.equal(h.submitButton.disabled, true);
  assert.equal(h.env.sentMessages.length, 0);
  assert.equal(h.requests.length, 0);
});

test('sorting validates fields and preserves rule order, direction and removal', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.addSort.emit('click');
  await h.addSort.emit('click');
  const [first, second] = h.sortRows;
  first.field.value = ' lastModified.sortable ';
  await first.direction.emit('click');
  second.field.value = '   ';
  const requestCount = h.requests.length;
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(second.field.validityMessage, h.env.message('search_sortFieldRequired'));

  second.field.value = 'name.sortable';
  await second.field.emit('input');
  assert.equal(second.field.validityMessage, '');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: true },
    { name: 'name.sortable', desc: false },
  ]);
  await first.direction.emit('click');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: false },
    { name: 'name.sortable', desc: false },
  ]);
  await first.removeButton.emit('click');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [{ name: 'name.sortable', desc: false }]);
  await second.removeButton.emit('click');
  await h.submit();
  assert.equal(h.sortRows.length, 0);
  assert.equal('sortFields' in h.searchOptions(), false);
});

test('search omits empty optional fields and reports returned hits against the selected limit', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.filter.value = ' ';
  h.fields.value = ' , ';
  h.state.searchResponse = Array.from({ length: 25 }, (_, id) => ({ id: String(id) }));
  await h.submit();
  assert.deepEqual(h.searchOptions(), { query: '*:*', limit: 25 });
  assert.match(h.status.textContent, h.env.messagePattern('search_resultsAtLimit', 25, ANY));

  for (const limit of [100, 500]) {
    h.limit.value = String(limit);
    const requestCount = h.requests.length;
    await h.submit();
    assert.equal(h.requests.length, requestCount + 1);
    assert.equal(h.searchOptions().limit, limit);
    assert.match(h.status.textContent, h.env.messagePattern('search_results', 25, ANY));
  }
  h.state.searchResponse = [];
  await h.submit();
  assert.equal(h.results.textContent, '[]');
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 0, ANY));
});

test('search rejects invalid responses and clears previous results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  h.state.searchResponse = { unexpected: 'object' };
  await h.submit();
  assert.equal(h.error.textContent, h.errorMessage(h.env.message('search_invalidResults')));
  assert.equal(h.results.textContent, '');
  assert.equal(h.status.textContent, '');
});

test('search validates query and limit and supports keyboard submission', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.requests.length;
  h.query.value = ' ';
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.query.validityMessage, h.env.message('search_queryRequired'));
  h.query.value = '*:*';
  await h.query.emit('input');
  assert.equal(h.query.validityMessage, '');
  h.limit.value = '501';
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.limit.validityMessage, h.env.message('search_invalidLimit'));
  h.limit.value = '10';
  await h.limit.emit('change');
  assert.equal(h.limit.validityMessage, '');

  for (const modifier of ['ctrlKey', 'metaKey']) {
    const event = await h.query.emit('keydown', { key: 'Enter', [modifier]: true });
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(h.shortcutSubmissions.mock.callCount(), 2);
});

test('search displays HTTP failures and clears errors when changing index', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  for (const [status, messageKey] of [
    [400, 'search_badRequest'],
    [403, 'search_accessDenied'],
    [404, 'search_notFound'],
  ]) {
    h.state.responseStatus = status;
    await h.submit();
    assert.equal(
      h.error.textContent,
      h.errorMessage(`${h.env.message(messageKey)} (HTTP ${status})`)
    );
    assert.equal(h.results.textContent, '');
    assert.equal(h.submitButton.disabled, false);
  }
  await h.index.emit('change');
  assert.equal(h.error.textContent, '');
});

test('version changes preserve available indexes and fall back to Online', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  await h.index.emit('change');
  await h.changeVersion('0');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.submitButton.disabled, false);
  await h.submit();
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.custom/search');

  h.state.indexResponse = h.state.indexResponse.filter((node) => node.id !== '303.custom');
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.online-v1');
});

test('failed index reload blocks search until a successful reload', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  await h.index.emit('change');
  h.state.responseStatus = 503;
  await h.changeVersion('0');
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, true);
  assert.equal(h.submitButton.disabled, true);
  const requestCount = h.requests.length;
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  await h.index.emit('change');
  assert.equal(h.submitButton.disabled, true);
  await h.submit();
  assert.equal(h.requests.length, requestCount);

  h.state.responseStatus = 200;
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, false);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  await h.submit();
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
});

test('busy search blocks duplicate submissions and index reloads', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const tabAccess = deferred();
  h.env.hooks.beforeTabAccess = () => tabAccess.promise;
  const pendingSearch = h.submit();
  try {
    const requestCount = h.requests.length;
    assert.equal(h.submitButton.disabled, true);
    assert.equal(h.sortFieldset.disabled, true);
    await h.submit();
    await h.changeVersion('0');
    assert.equal(h.requests.length, requestCount);
  } finally {
    tabAccess.resolve();
    await pendingSearch;
  }
  assert.equal(h.requests.length, 2);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.sortFieldset.disabled, false);
});

test('target loss blocks further requests and pagehide removes the listener', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.requests.length;
  h.env.hooks.beforeTabAccess = () =>
    h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  for (const control of [h.submitButton, h.index, h.filter, h.fields, h.limit, h.sortFieldset]) {
    assert.equal(control.disabled, true);
  }
  const targetLostMessage = h.env.message(
    'common_warningPrefix',
    h.env.message('common_targetClosed')
  );
  assert.equal(h.error.textContent, targetLostMessage);
  await h.index.emit('change');
  await h.changeVersion('0');
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.error.textContent, targetLostMessage);

  assert.equal(h.env.runtimeListeners.size, 1);
  await h.env.window.emit('pagehide');
  assert.equal(h.env.runtimeListeners.size, 0);
});

test('popup opens the console with the originating tab and edit-mode context', async (t) => {
  const h = await createSearchHarness(t);
  const { initSearch } = await importSource('views/popup/modules/search.js');
  const tab = { id: 42, url: `${origin}/edit` };
  for (const siteId of ['', ' ', 'invalid', '4.abc', '2.abc_indexRepository', null, undefined]) {
    await initSearch(tab, siteId, true);
    assert.equal(h.openButton.disabled, true);
    assert.equal(h.openButton.hasListener('click'), false);
  }
  await initSearch(tab, '2.abc', true);
  assert.equal(h.openButton.disabled, false);
  await h.openButton.emit('click');
  const url = h.env.openedWindowUrl();
  assert.equal(url.pathname, '/views/search/search.html');
  assert.equal(url.searchParams.get('origin'), origin);
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('siteId'), '2.abc');
  assert.equal(url.searchParams.get('version'), '0');
});

test('search entrypoint initializes localization and the console', async (t) => {
  const h = await createSearchHarness(t);
  await importFresh('views/search/search.js');
  assert.equal(h.env.document.documentElement.lang, 'en');
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  assert.equal(h.requests.length, 1);
});

test('search entrypoint displays initialization failures', async (t) => {
  const h = await createSearchHarness(t);
  h.env.browser.storage.sync.get = async () => {
    throw new Error('Storage unavailable');
  };
  await importFresh('views/search/search.js');
  assert.equal(h.error.textContent, h.errorMessage('Storage unavailable'));
  assert.equal(h.requests.length, 0);
});
