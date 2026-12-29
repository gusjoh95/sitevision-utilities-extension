import assert from 'node:assert/strict';
import { i18n } from '../../../../src/api/index.js';
import { FakeElement, FakeFragment, FakeSelect } from '../../helpers/dom.js';
import { createEnvironment, fakeResponse, viewUrl } from '../../helpers/environment.js';
import {
  ANY,
  deferred,
  importFresh,
  importSource,
  installFakeClock,
  tagged,
} from '../../helpers/support.js';

const test = tagged('search');

const origin = 'https://example.test';

function createSortRow() {
  const row = new FakeElement('li');
  const field = new FakeElement('input');
  const fieldLabel = new FakeElement('span', { attributes: { 'data-i18n': 'search_sortField' } });
  const direction = new FakeElement('button', {
    attributes: { 'aria-pressed': 'false', 'data-i18n-aria-label': 'search_sortDescending' },
  });
  const removeButton = new FakeElement('button', {
    attributes: { 'data-i18n-aria-label': 'search_removeSort' },
  });
  row.selectors = {
    li: row,
    input: field,
    '.search-sort-direction': direction,
    '.search-sort-remove': removeButton,
    '[data-i18n]': [fieldLabel],
    '[data-i18n-aria-label]': [direction, removeButton],
  };
  return Object.assign(row, { field, fieldLabel, direction, removeButton });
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
  versions[0].value = '1';
  versions[1].value = '0';
  versions[0].name = 'version';
  versions[1].name = 'version';
  const versionSelector = new FakeElement('fieldset');
  versionSelector.selectors['input[name="version"]'] = versions;
  const limitSelect = new FakeSelect();
  for (const value of ['10', '25', '50', '100', '500']) {
    limitSelect.append(new FakeElement('option', { value }));
  }
  limitSelect.value = '25';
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
      '#model-version-selector': versionSelector,
      '#search-index': new FakeSelect(),
      '#search-query': new FakeElement('textarea'),
      '#search-filter': new FakeElement('textarea'),
      '#search-fields': new FakeElement('textarea'),
      '#search-index-spinner': new FakeElement('div', { className: 'spinner bar hidden' }),
      '#spinner': new FakeElement('div', { className: 'bar hidden' }),
      '#search-result-status': { hidden: true },
      '#search-limit': limitSelect,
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
    copyError: $('#search-copy-error'),
    status: $('#search-status'),
    badge: $('#search-result-badge'),
    resultStatus: $('#search-result-status'),
    indexStatus: $('#search-index-status'),
    indexSpinner: $('#search-index-spinner'),
    resultsSpinner: $('#spinner'),
    results: $('#search-results'),
    copyResults: $('#search-copy-results'),
    requestUrl: $('#search-request-url'),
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
  assert.equal(h.resultStatus.hidden, true);
  assert.equal(h.requests[0].url.pathname, '/rest-api/1/1/2.abc_indexRepository/nodes');
  assert.deepEqual(
    h.index.options.slice(1).map((option) => option.value),
    ['303.custom', '303.online-v1', '301.user-v1']
  );
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);
  const initialRequestUrl = new URL(h.requestUrl.href);
  assert.equal(initialRequestUrl.pathname, '/rest-api/1/1/303.online-v1/search');
  assert.deepEqual(JSON.parse(initialRequestUrl.searchParams.get('json')), {
    query: '*:*',
    limit: 25,
    fields: ['id', 'name', 'title', 'URI', 'svtype', 'modified'],
  });

  h.query.value = '+name.analyzed:(test & more)';
  h.filter.value = '  +svtype:page  ';
  h.fields.value = ' id, title, URI, , svtype, ';
  await h.query.emit('input');
  await h.filter.emit('input');
  await h.fields.emit('input');
  await h.submit();
  const search = h.requests.at(-1);
  assert.equal(h.requestUrl.href, search.url.href);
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
  assert.equal(h.copyResults.disabled, false);
  const resultStatus = h.status.textContent;
  await h.copyResults.emit('click');
  assert.equal(h.env.clipboard.writes.at(-1), h.results.textContent);
  assert.equal(h.status.textContent, resultStatus);

  h.limit.value = '50';
  await h.limit.emit('change');
  assert.equal(JSON.parse(new URL(h.requestUrl.href).searchParams.get('json')).limit, 50);
  await h.submit();
  assert.equal(h.searchOptions().limit, 50);
});

test('search reports clipboard errors', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const resultStatus = h.status.textContent;
  let shouldFail = true;
  t.mock.method(navigator.clipboard, 'writeText', async () => {
    if (shouldFail) throw new Error('Clipboard unavailable');
  });

  await h.copyResults.emit('click');
  assert.equal(h.copyError.textContent, h.errorMessage('Clipboard unavailable'));
  assert.equal(h.status.textContent, resultStatus);
  assert.equal(h.error.textContent, '');
  await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  const targetWarning = h.error.textContent;
  shouldFail = false;
  await h.copyResults.emit('click');
  assert.equal(h.copyError.textContent, '');
  assert.equal(h.error.textContent, targetWarning);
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
  assert.equal(h.requestUrl.href, h.requests.at(-1).url.href);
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

test('new sort rows use the selected language', async (t) => {
  const h = await createSearchHarness(t);
  h.env.setLocale('sv');
  await i18n.initialize();
  await h.start();
  await h.addSort.emit('click');
  const [row] = h.sortRows;
  assert.equal(row.fieldLabel.textContent, h.env.message('search_sortField'));
  assert.equal(row.direction.getAttribute('aria-label'), h.env.message('search_sortDescending'));
  assert.equal(row.removeButton.getAttribute('aria-label'), h.env.message('search_removeSort'));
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
  assert.equal(h.resultStatus.hidden, false);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
  assert.equal(h.badge.classList.contains('badge-success'), true);
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 0, ANY));
});

test('search rejects invalid responses and retains previous results as stale', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  h.state.searchResponse = { unexpected: 'object' };
  await h.submit();
  assert.equal(h.error.textContent, h.errorMessage(h.env.message('search_invalidResults')));
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.badge.classList.contains('badge-warn'), true);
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

test('search displays HTTP failures and retains previous results until a successful refresh', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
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
    assert.equal(h.results.textContent, previous);
    assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
    assert.equal(h.submitButton.disabled, false);
  }
  h.state.responseStatus = 200;
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('version controls unlock after the initial index load', async (t) => {
  const h = await createSearchHarness(t);
  const tabAccess = deferred();
  const accessStarted = deferred();
  h.env.hooks.beforeTabAccess = () => {
    accessStarted.resolve();
    return tabAccess.promise;
  };
  const initializing = h.start();

  await accessStarted.promise;
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, true);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, true);
  tabAccess.resolve();
  await initializing;
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, false);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, false);
});

test('index and search loading indicators are shown independently', async (t) => {
  const h = await createSearchHarness(t);
  installFakeClock(t);

  async function checkPending(start, activeSpinner, inactiveSpinner, status, messageKey) {
    const requestStarted = deferred();
    const releaseRequest = deferred();
    h.env.hooks.beforeExecute = () => {
      requestStarted.resolve();
      return releaseRequest.promise;
    };
    const pending = start();
    try {
      await requestStarted.promise;
      assert.equal(activeSpinner.classList.contains('hidden'), false);
      assert.equal(inactiveSpinner.classList.contains('hidden'), true);
      assert.equal(status.textContent, h.env.message(messageKey));
    } finally {
      releaseRequest.resolve();
      await pending;
    }
    assert.equal(activeSpinner.classList.contains('hidden'), true);
  }

  await checkPending(
    () => h.start(),
    h.indexSpinner,
    h.resultsSpinner,
    h.indexStatus,
    'search_loadingIndexes'
  );
  assert.equal(h.indexStatus.textContent, '');
  await checkPending(
    () => h.submit(),
    h.resultsSpinner,
    h.indexSpinner,
    h.badge,
    'search_badgeSearching'
  );
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 1, ANY));

  h.state.responseStatus = 503;
  await checkPending(
    () => h.changeVersion('0'),
    h.indexSpinner,
    h.resultsSpinner,
    h.indexStatus,
    'search_loadingIndexes'
  );
  assert.equal(h.indexStatus.textContent, '');
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));
});

test('version changes preserve available indexes and fall back to Online', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.env.$('input[name="version"][value="1"]').disabled, false);
  assert.equal(h.env.$('input[name="version"][value="0"]').disabled, false);
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(new URL(h.requestUrl.href).pathname, '/rest-api/1/1/303.custom/search');
  await h.changeVersion('0');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.index.value, '303.custom');
  assert.equal(new URL(h.requestUrl.href).pathname, '/rest-api/1/0/303.custom/search');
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
  assert.equal(h.requestUrl.hidden, true);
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
  assert.equal(h.requestUrl.hidden, false);
  await h.submit();
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
});

test('invalid index responses preserve the previous selection and hide the request URL', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  await h.index.emit('change');
  const previousOptions = h.index.options.map((option) => option.value);

  for (const [response, version, message] of [
    [{ invalid: true }, '0', 'search_invalidIndexes'],
    [[], '1', 'search_noIndexes'],
  ]) {
    h.state.indexResponse = response;
    await h.changeVersion(version);
    assert.equal(h.error.textContent, h.errorMessage(h.env.message(message)));
    assert.deepEqual(
      h.index.options.map((option) => option.value),
      previousOptions
    );
    assert.equal(h.index.value, '303.custom');
    assert.equal(h.requestUrl.hidden, true);
    assert.equal(h.submitButton.disabled, true);
  }
});

test('an in-flight search deduplicates submission and queues a version change', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const tabAccess = deferred();
  h.env.hooks.beforeTabAccess = () => tabAccess.promise;
  const pendingSearch = h.submit();
  try {
    const requestCount = h.requests.length;
    assert.equal(h.submitButton.disabled, false);
    assert.equal(h.sortFieldset.disabled, false);
    await h.submit();
    await h.changeVersion('0');
    assert.equal(h.requests.length, requestCount);
  } finally {
    tabAccess.resolve();
    await pendingSearch;
  }
  assert.equal(h.requests.length, 4);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.sortFieldset.disabled, false);
});

test('automatic refresh starts only after a successful search, including empty results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.query.value = 'title:one';
  await h.query.emit('input');
  await h.query.emit('change');
  h.index.value = '303.custom';
  await h.index.emit('change');
  h.limit.value = '50';
  await h.limit.emit('change');
  assert.equal(h.requests.length, 1);

  h.state.searchResponse = [];
  await h.submit();
  assert.equal(h.results.textContent, '[]');
  const requestCount = h.requests.length;
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount);

  h.query.value = 'title:two';
  await h.query.emit('input');
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.searchOptions().query, 'title:two');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('a first in-flight search marks later edits as unsent and refreshes after success', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  const pending = h.submit();
  try {
    await started.promise;
    assert.equal(h.badge.textContent, h.env.message('search_badgeSearching'));
    assert.equal(h.badge.classList.contains('badge-running'), true);
    h.query.value = 'title:edited';
    await h.query.emit('input');
    assert.equal(h.badge.textContent, h.env.message('search_badgeUnsent'));
    await h.query.emit('change');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:edited');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('invalid drafts retain results without searching and valid sort changes refresh them', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const requestCount = h.requests.length;

  h.query.value = ' ';
  await h.query.emit('input');
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.query.validityMessage, '');
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.copyResults.disabled, false);

  h.query.value = '*:*';
  await h.query.emit('input');
  await h.addSort.emit('click');
  const [row] = h.sortRows;
  await row.direction.emit('click');
  assert.equal(h.requests.length, requestCount);
  assert.ok(!row.field.validityMessage);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));

  row.field.value = 'modified';
  await row.field.emit('input');
  assert.equal(h.requests.length, requestCount);
  await row.field.emit('change');
  assert.equal(h.requests.length, requestCount + 1);
  assert.deepEqual(h.searchOptions().sortFields, [{ name: 'modified', desc: true }]);
  await row.direction.emit('click');
  assert.equal(h.requests.length, requestCount + 2);
  assert.equal(h.searchOptions().sortFields[0].desc, false);
  await row.removeButton.emit('click');
  assert.equal(h.requests.length, requestCount + 3);
  assert.equal('sortFields' in h.searchOptions(), false);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('index, version and limit refresh using current field values', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');

  h.state.indexResponse = h.state.indexResponse.filter((node) => node.id !== '303.custom');
  const beforeVersion = h.requests.length;
  await h.changeVersion('0');
  assert.equal(h.requests.length, beforeVersion + 2);
  assert.equal(h.requests.at(-2).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');

  h.filter.value = '+svtype:page';
  await h.filter.emit('input');
  h.limit.value = '100';
  await h.limit.emit('change');
  assert.equal(h.searchOptions().limit, 100);
  assert.equal(h.searchOptions().filterQuery, '+svtype:page');
  const requestCount = h.requests.length;
  await h.filter.emit('change');
  assert.equal(h.requests.length, requestCount);
});

test('a text commit followed immediately by submit, index or version change is coalesced', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();

  h.query.value = 'title:submit';
  await h.query.emit('input');
  let count = h.requests.length;
  let commit = h.query.emit('change');
  await h.submit();
  await commit;
  assert.equal(h.requests.length, count + 1);
  assert.equal(h.searchOptions().query, 'title:submit');

  h.query.value = 'title:index';
  await h.query.emit('input');
  count = h.requests.length;
  commit = h.query.emit('change');
  h.index.value = '303.custom';
  await h.index.emit('change');
  await commit;
  assert.equal(h.requests.length, count + 1);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
  assert.equal(h.searchOptions().query, 'title:index');

  h.query.value = 'title:version';
  await h.query.emit('input');
  count = h.requests.length;
  commit = h.query.emit('change');
  await h.changeVersion('0');
  await commit;
  assert.equal(h.requests.length, count + 2);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.custom/search');
  assert.equal(h.searchOptions().query, 'title:version');
});

test('a text commit during index loading does not cancel the queued refresh', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  const pending = h.changeVersion('0');
  try {
    await started.promise;
    h.query.value = 'title:edited';
    await h.query.emit('change');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:edited');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');
});

test('queued changes replace obsolete searches and a submit does not duplicate them', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const firstStarted = deferred();
  const secondStarted = deferred();
  const firstRelease = deferred();
  const secondRelease = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    executions++;
    if (executions === 1) {
      firstStarted.resolve();
      return firstRelease.promise;
    }
    if (executions === 2) {
      secondStarted.resolve();
      return secondRelease.promise;
    }
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await firstStarted.promise;
    await h.submit();
    h.query.value = 'title:latest';
    await h.query.emit('input');
    await h.query.emit('change');
    await h.submit();
    h.state.searchResponse = [{ title: 'obsolete' }];
    firstRelease.resolve();
    await secondStarted.promise;
    assert.equal(h.results.textContent, previous);
    assert.equal(h.badge.textContent, h.env.message('search_badgeSearching'));
    h.state.searchResponse = [{ title: 'latest' }];
  } finally {
    firstRelease.resolve();
    secondRelease.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:latest');
  assert.deepEqual(JSON.parse(h.results.textContent), [{ title: 'latest' }]);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('a queued manual submit can refresh an already displayed query', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const before = h.requests.length;
  const originalQuery = h.query.value;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };

  h.query.value = 'title:obsolete';
  await h.query.emit('input');
  const pending = h.submit();
  try {
    await started.promise;
    h.query.value = originalQuery;
    await h.query.emit('input');
    await h.submit();
    h.state.searchResponse = [{ title: 'refreshed' }];
  } finally {
    release.resolve();
    await pending;
  }

  assert.equal(h.requests.length, before + 2);
  assert.equal(h.searchOptions().query, originalQuery);
  assert.deepEqual(JSON.parse(h.results.textContent), [{ title: 'refreshed' }]);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('target loss discards a pending refresh and keeps the previous results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const requestCount = h.requests.length;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = 'title:queued';
    await h.query.emit('input');
    await h.query.emit('change');
    await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(
    h.error.textContent,
    h.env.message('common_warningPrefix', h.env.message('common_targetClosed'))
  );
});

test('queued refreshes use committed values and ignore later drafts', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();

  h.query.value = 'title:blurred';
  await h.query.emit('input');
  const textCommit = h.query.emit('change');
  h.query.value = 'title:draft';
  await h.query.emit('input');
  await textCommit;
  assert.equal(h.searchOptions().query, 'title:blurred');

  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = 'title:queued';
    await h.query.emit('input');
    await h.query.emit('change');
    h.query.value = 'title:draft';
    await h.query.emit('input');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:queued');
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
});

test('a failed obsolete search keeps current results when the form is reverted', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const previousStatus = h.status.textContent;
  const requestCount = h.requests.length;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };
  const original = h.query.value;
  h.query.value = 'title:obsolete';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = original;
    await h.query.emit('input');
    await h.query.emit('change');
    h.state.responseStatus = 503;
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.status.textContent, previousStatus);
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('target loss hides the request address', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.requestUrl.hidden, false);
  await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  assert.equal(h.requestUrl.hidden, true);
  assert.equal(h.requestUrl.textContent, '');
});

test('failed index reload retains stale results and does not search the old index', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const previousStatus = h.status.textContent;
  const requestCount = h.requests.length;
  h.state.responseStatus = 503;
  await h.changeVersion('0');
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.status.textContent, previousStatus);
  assert.ok(h.error.textContent.includes(h.env.message('rest_apiError', 503)));

  h.state.responseStatus = 200;
  await h.changeVersion('1');
  assert.equal(h.requests.length, requestCount + 2);
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
  assert.equal(h.status.textContent, previousStatus);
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
