import assert from 'node:assert/strict';
import test from 'node:test';
import { englishMessages as messages, preserveGlobals } from '../../helpers/support.js';

class Element {
  constructor() {
    this.disabled = false;
    this.textContent = '';
    this.value = '';
    this.handlers = {};
    this.classList = { add() {}, remove() {} };
  }

  addEventListener(type, handler) {
    this.handlers[type] = handler;
  }

  setCustomValidity(message) {
    this.validityMessage = message;
  }

  reportValidity() {}

  focus() {}
}

class Select extends Element {
  constructor() {
    super();
    this.options = [];
  }

  replaceChildren() {
    this.options = [];
    this.value = '';
  }

  append(option) {
    this.options.push(option);
  }
}

async function createSearchHarness(t) {
  const windowHandlers = {};
  preserveGlobals(t, ['window', 'document', 'browser', 'fetch'], () => windowHandlers.pagehide?.());

  const state = {
    requests: [],
    responseStatus: 200,
    searchResponse: [{ id: '12.abc', title: 'Result' }],
    indexResponse: [
      { id: '303.custom', name: 'Custom', type: 'sv:nodeIndex' },
      { id: '303.online-v1', name: 'Online', type: 'sv:nodeIndex' },
      { id: '301.user-v1', name: 'User', type: 'sv:applicationIndex' },
      { id: 'irrelevant', name: 'Other', type: 'sv:folder' },
    ],
    beforeTabAccess: () => {},
    targetListener: null,
    removedListener: null,
    shortcutSubmissions: 0,
    windowOptions: null,
  };
  const form = new Element();
  form.requestSubmit = () => state.shortcutSubmissions++;
  const index = new Select();
  const query = new Element();
  query.value = '*:*';
  const filter = new Element();
  const fields = new Element();
  fields.value = 'id, name, title, URI, svtype, lastModified';
  const limit = new Element();
  limit.value = '25';
  const submitButton = new Element();
  const sortFieldset = new Element();
  const addSort = new Element();
  const sortRows = [];
  const sortList = { append: (row) => sortRows.push(row) };
  const sortTemplate = { content: {} };
  const error = new Element();
  const status = new Element();
  const results = new Element();
  const versions = [new Element(), new Element()];
  const openButton = new Element();
  openButton.disabled = true;
  const elements = {
    '#search-form': form,
    '#search-index': index,
    '#search-query': query,
    '#search-filter': filter,
    '#search-fields': fields,
    '#search-limit': limit,
    'input[name="version"][value="1"]': versions[0],
    'input[name="version"][value="0"]': versions[1],
    '#search-submit': submitButton,
    '#search-sort': sortFieldset,
    '#search-add-sort': addSort,
    '#search-sort-rows': sortList,
    '#search-sort-row': sortTemplate,
    '#error': error,
    '#search-status': status,
    '#search-results': results,
    '#spinner': new Element(),
    '#open-search': openButton,
  };
  globalThis.window = {
    addEventListener(type, handler, options) {
      windowHandlers[type] = options?.once
        ? (...args) => {
            delete windowHandlers[type];
            return handler(...args);
          }
        : handler;
    },
    location: {
      search: '?origin=https%3A%2F%2Fexample.test&anchorTabId=42&siteId=2.abc&version=1',
    },
  };
  globalThis.document = {
    documentElement: {},
    querySelector: (selector) => elements[selector] ?? null,
    querySelectorAll: (selector) => (selector === 'input[name="version"]' ? versions : []),
    createElement: () => new Element(),
    importNode(template) {
      assert.equal(template, sortTemplate.content);
      const field = new Element();
      const direction = new Element();
      const removeButton = new Element();
      const attributes = new Map([['aria-pressed', 'false']]);
      direction.getAttribute = (name) => attributes.get(name) ?? null;
      direction.setAttribute = (name, value) => attributes.set(name, value);
      const row = {
        field,
        direction,
        removeButton,
        querySelector(selector) {
          return {
            li: this,
            input: field,
            '.search-sort-direction': direction,
            '.search-sort-remove': removeButton,
          }[selector];
        },
        querySelectorAll: () => [],
        remove() {
          sortRows.splice(sortRows.indexOf(this), 1);
        },
      };
      return row;
    },
  };
  globalThis.browser = {
    storage: {
      sync: {
        async get() {
          return { locale: 'en' };
        },
      },
    },
    i18n: { getUILanguage: () => 'en', getMessage: () => '' },
    runtime: {
      getURL: (path) => path,
      sendMessage() {},
      onMessage: {
        addListener(listener) {
          state.targetListener = listener;
        },
        removeListener(listener) {
          state.removedListener = listener;
        },
      },
    },
    tabs: {
      async get() {
        await state.beforeTabAccess();
        return { url: 'https://example.test/page' };
      },
    },
    scripting: {
      async executeScript({ target, func, args }) {
        assert.equal(target.tabId, 42);
        return [{ result: await func(...args) }];
      },
    },
    windows: {
      async create(options) {
        state.windowOptions = options;
      },
    },
  };
  globalThis.fetch = async (input, options) => {
    if (input === '_locales/en/messages.json') {
      return {
        ok: true,
        async json() {
          return messages;
        },
      };
    }
    const url = new URL(input);
    state.requests.push({ url, options });
    const data = url.pathname.endsWith('/nodes') ? state.indexResponse : state.searchResponse;
    return {
      ok: state.responseStatus === 200,
      status: state.responseStatus,
      statusText: '',
      url: url.toString(),
      headers: new Headers(),
      async text() {
        return JSON.stringify(data);
      },
    };
  };

  const { i18n } = await import('../../../src/api/index.js');
  await i18n.initialize();
  return {
    state,
    form,
    index,
    query,
    filter,
    fields,
    limit,
    submitButton,
    sortFieldset,
    addSort,
    sortRows,
    error,
    status,
    results,
    openButton,
    windowHandlers,
    async start() {
      const { initSearchView } =
        await import('../../../src/views/search/modules/initSearchView.js');
      await initSearchView();
    },
    submit: () => form.handlers.submit({ preventDefault() {} }),
    async changeVersion(version) {
      versions[0].checked = version === '1';
      versions[1].checked = version === '0';
      await versions[version === '1' ? 0 : 1].handlers.change();
    },
    searchOptions: () => JSON.parse(state.requests.at(-1).url.searchParams.get('json')),
  };
}

test('search console loads searchable indexes and sends queries through the target tab', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.state.requests[0].url.pathname, '/rest-api/1/1/2.abc_indexRepository/nodes');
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
  const search = h.state.requests.at(-1);
  assert.equal(search.url.pathname, '/rest-api/1/1/303.online-v1/search');
  assert.equal(search.url.searchParams.get('format'), 'json');
  assert.deepEqual(h.searchOptions(), {
    query: h.query.value,
    filterQuery: '+svtype:page',
    fields: ['id', 'title', 'URI', 'svtype'],
    limit: 25,
  });

  assert.equal(search.options.headers['X-Requested-With'], 'Sitevision-Utilities-Extension');
  assert.deepEqual(JSON.parse(h.results.textContent), h.state.searchResponse);
  assert.match(h.status.textContent, /^Showing 1 hits - \d+ ms\.$/);
});

test('search view rejects an invalid target before making requests', async (t) => {
  const h = await createSearchHarness(t);
  window.location.search = '?origin=https%3A%2F%2Fexample.test&anchorTabId=1e2&siteId=2.abc';
  let registrations = 0;
  browser.runtime.sendMessage = () => registrations++;

  await h.start();

  assert.match(h.error.textContent, /site address or target tab.*invalid/i);
  assert.equal(h.submitButton.disabled, true);
  assert.equal(registrations, 0);
  assert.equal(h.state.requests.length, 0);
});

test('sorting validates fields and preserves rule order, direction and removal', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.addSort.handlers.click();
  h.addSort.handlers.click();
  const [first, second] = h.sortRows;
  first.field.value = ' lastModified.sortable ';
  first.direction.handlers.click();
  second.field.value = '   ';
  const requestCount = h.state.requests.length;
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  assert.equal(second.field.validityMessage, messages.search_sortFieldRequired.message);

  second.field.value = 'name.sortable';
  second.field.handlers.input();
  assert.equal(second.field.validityMessage, '');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: true },
    { name: 'name.sortable', desc: false },
  ]);
  first.direction.handlers.click();
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: false },
    { name: 'name.sortable', desc: false },
  ]);
  first.removeButton.handlers.click();
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [{ name: 'name.sortable', desc: false }]);
  second.removeButton.handlers.click();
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
  assert.match(h.status.textContent, /Showing 25 hits/);
  assert.match(h.status.textContent, /Limit reached; more hits may exist/);

  for (const limit of [100, 500]) {
    h.limit.value = String(limit);
    const requestCount = h.state.requests.length;
    await h.submit();
    assert.equal(h.state.requests.length, requestCount + 1);
    assert.equal(h.searchOptions().limit, limit);
    assert.doesNotMatch(h.status.textContent, /Limit reached/);
  }
  h.state.searchResponse = [];
  await h.submit();
  assert.equal(h.results.textContent, '[]');
  assert.match(h.status.textContent, /^Showing 0 hits - \d+ ms\.$/);
});

test('search rejects invalid responses and clears previous results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  h.state.searchResponse = { unexpected: 'object' };
  await h.submit();
  assert.match(h.error.textContent, /expected an array/);
  assert.equal(h.results.textContent, '');
  assert.equal(h.status.textContent, '');
});

test('search validates query and limit and supports keyboard submission', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.state.requests.length;
  h.query.value = ' ';
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  assert.equal(h.query.validityMessage, messages.search_queryRequired.message);
  h.query.value = '*:*';
  h.query.handlers.input();
  assert.equal(h.query.validityMessage, '');
  h.limit.value = '501';
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  assert.equal(h.limit.validityMessage, messages.search_invalidLimit.message);
  h.limit.value = '10';
  h.limit.handlers.change();
  assert.equal(h.limit.validityMessage, '');

  for (const modifier of ['ctrlKey', 'metaKey']) {
    let defaultPrevented = false;
    h.query.handlers.keydown({
      key: 'Enter',
      [modifier]: true,
      preventDefault() {
        defaultPrevented = true;
      },
    });
    assert.equal(defaultPrevented, true);
  }
  assert.equal(h.state.shortcutSubmissions, 2);
});

test('search displays HTTP failures and clears errors when changing index', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  for (const status of [400, 403, 404]) {
    h.state.responseStatus = status;
    await h.submit();
    assert.ok(h.error.textContent.includes(`HTTP ${status}`));
    assert.equal(h.results.textContent, '');
    assert.equal(h.submitButton.disabled, false);
  }
  h.index.handlers.change();
  assert.equal(h.error.textContent, '');
});

test('version changes preserve available indexes and fall back to Online', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  h.index.handlers.change();
  await h.changeVersion('0');
  assert.equal(h.state.requests.at(-1).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.submitButton.disabled, false);
  await h.submit();
  assert.equal(h.state.requests.at(-1).url.pathname, '/rest-api/1/0/303.custom/search');

  h.state.indexResponse = h.state.indexResponse.filter((node) => node.id !== '303.custom');
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.online-v1');
});

test('failed index reload blocks search until a successful reload', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.index.value = '303.custom';
  h.index.handlers.change();
  h.state.responseStatus = 503;
  await h.changeVersion('0');
  assert.match(h.error.textContent, /HTTP 503/);
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, true);
  assert.equal(h.submitButton.disabled, true);
  const requestCount = h.state.requests.length;
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  h.index.handlers.change();
  assert.equal(h.submitButton.disabled, true);
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);

  h.state.responseStatus = 200;
  await h.changeVersion('1');
  assert.equal(h.index.value, '303.custom');
  assert.equal(h.index.disabled, false);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  await h.submit();
  assert.equal(h.state.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
});

test('busy search blocks duplicate submissions and index reloads', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  let releaseTabAccess;
  h.state.beforeTabAccess = () =>
    new Promise((resolve) => {
      releaseTabAccess = resolve;
    });
  const pendingSearch = h.submit();
  try {
    const requestCount = h.state.requests.length;
    assert.equal(h.submitButton.disabled, true);
    assert.equal(h.sortFieldset.disabled, true);
    await h.submit();
    await h.changeVersion('0');
    assert.equal(h.state.requests.length, requestCount);
  } finally {
    releaseTabAccess();
    await pendingSearch;
  }
  assert.equal(h.state.requests.length, 2);
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.sortFieldset.disabled, false);
});

test('target loss blocks further requests and pagehide removes the listener', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.state.requests.length;
  h.state.beforeTabAccess = () => {
    h.state.targetListener({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  };
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  for (const control of [h.submitButton, h.index, h.filter, h.fields, h.limit, h.sortFieldset]) {
    assert.equal(control.disabled, true);
  }
  assert.ok(h.error.textContent);
  const targetLostMessage = h.error.textContent;
  h.index.handlers.change();
  await h.changeVersion('0');
  await h.submit();
  assert.equal(h.state.requests.length, requestCount);
  assert.equal(h.error.textContent, targetLostMessage);
  h.windowHandlers.pagehide();
  assert.equal(h.state.removedListener, h.state.targetListener);
});

test('popup opens the console with the originating tab and edit-mode context', async (t) => {
  const h = await createSearchHarness(t);
  const { initSearch } = await import('../../../src/views/popup/modules/search.js');
  for (const siteId of ['', ' ', 'invalid', '4.abc', '2.abc_indexRepository', null, undefined]) {
    await initSearch({ id: 42, url: 'https://example.test/edit' }, siteId, true);
    assert.equal(h.openButton.disabled, true);
    assert.equal(h.openButton.handlers.click, undefined);
  }
  await initSearch({ id: 42, url: 'https://example.test/edit' }, '2.abc', true);
  assert.equal(h.openButton.disabled, false);
  await h.openButton.handlers.click();
  const url = new URL(h.state.windowOptions.url, 'https://extension.invalid');
  assert.equal(url.pathname, '/views/search/search.html');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('siteId'), '2.abc');
  assert.equal(url.searchParams.get('version'), '0');
});

test('search entrypoint initializes localization and the console', async (t) => {
  const h = await createSearchHarness(t);
  await import('../../../src/views/search/search.js');
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.error.textContent, '');
  assert.equal(h.state.requests.length, 1);
});

test('search entrypoint displays initialization failures', async (t) => {
  const h = await createSearchHarness(t);
  browser.storage.sync.get = async () => {
    throw new Error('Storage unavailable');
  };
  await import('../../../src/views/search/search.js?initialization-failure');
  assert.match(h.error.textContent, /Storage unavailable/);
  assert.equal(h.state.requests.length, 0);
});
