import assert from 'node:assert/strict';
import { i18n } from '../../../src/api/index.js';
import { FakeElement, FakeFragment, FakeSelect } from './dom.js';
import { createEnvironment, fakeResponse, viewUrl } from './environment.js';
import { importSource, installImmediateTimers } from './support.js';

export const origin = 'https://example.test';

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

/**
 * Builds the search view with a fake target tab whose index and search responses are taken
 * from `state`. Timers fire on the next event-loop turn unless `immediateTimers` is false.
 */
export async function createSearchHarness(t, { params = {}, immediateTimers = true } = {}) {
  const timers = immediateTimers ? installImmediateTimers(t) : null;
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
    timers,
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
