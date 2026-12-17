import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { i18n } from '../../../src/api/index.js';
import { englishMessages, preserveGlobals } from '../../helpers/support.js';

class Element {
  constructor() {
    this.handlers = {};
    this.attributes = {};
    this.children = [];
    this.style = { removeProperty() {} };
    this.classList = { add() {}, remove() {}, toggle() {} };
    this.textContent = '';
  }

  addEventListener(type, handler) {
    this.handlers[type] = handler;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }

  append(...children) {
    this.children.push(...children);
  }

  appendChild(child) {
    this.children.push(child);
  }

  replaceChildren(...children) {
    this.children = children;
  }

  querySelectorAll() {
    return this.children.flatMap((label) =>
      label.children.filter((child) => child.name === 'endpoint')
    );
  }

  getBoundingClientRect() {
    return { height: 0 };
  }
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await setImmediate();
  }
  assert.fail('Properties view did not reach the expected state');
}

function createHarness(t, { highlight = false } = {}) {
  preserveGlobals(t, [
    'window',
    'document',
    'browser',
    'fetch',
    'sessionStorage',
    'CustomEvent',
    'Element',
    'HTMLButtonElement',
    'navigator',
  ]);
  globalThis.Element = Element;
  globalThis.HTMLButtonElement = Element;
  const selectors = [
    '.json-holder pre',
    '#json-id-copy-template',
    '#error',
    '#json-theme',
    '#back',
    '#forward',
    '#copy',
    '#wrap',
    '#version-toggle',
    '#properties-title',
    '#endpoint-selector',
    '#request-url',
    '#spinner',
  ];
  const elements = Object.fromEntries(selectors.map((selector) => [selector, new Element()]));
  const handlers = new Map();
  const requests = [];
  let activeTab = { id: 42, url: 'https://example.test/page' };
  const initialUrl =
    'https://extension.test/views/properties/properties.html?origin=https%3A%2F%2Fexample.test&node=19.abc&version=1&anchorTabId=42';
  const historyEntries = [{ url: new URL(initialUrl), state: null }];
  let historyIndex = 0;
  const location = {};

  function applyLocation() {
    const url = historyEntries[historyIndex].url;
    location.pathname = url.pathname;
    location.search = url.search;
  }

  function dispatch(type, event) {
    for (const handler of handlers.get(type) ?? []) handler(event);
  }

  applyLocation();
  globalThis.window = {
    location,
    history: {
      get state() {
        return historyEntries[historyIndex].state;
      },
      replaceState(state, _title, url) {
        historyEntries[historyIndex] = {
          state,
          url: url
            ? new URL(url, historyEntries[historyIndex].url)
            : historyEntries[historyIndex].url,
        };
        applyLocation();
      },
      pushState(state, _title, url) {
        historyEntries.splice(historyIndex + 1);
        historyEntries.push({ state, url: new URL(url, historyEntries[historyIndex].url) });
        historyIndex++;
        applyLocation();
      },
      back() {
        if (historyIndex === 0) return;
        historyIndex--;
        applyLocation();
        dispatch('popstate', { state: this.state });
      },
      forward() {
        if (historyIndex >= historyEntries.length - 1) return;
        historyIndex++;
        applyLocation();
        dispatch('popstate', { state: this.state });
      },
    },
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
    },
    dispatchEvent(event) {
      dispatch(event.type, event);
    },
  };
  globalThis.CustomEvent = class {
    constructor(type) {
      this.type = type;
    }
  };
  const sessionValues = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => sessionValues.get(key) ?? null,
    setItem: (key, value) => sessionValues.set(key, value),
  };
  globalThis.document = {
    documentElement: {},
    querySelector: (selector) => elements[selector] ?? null,
    querySelectorAll: () => [],
    createElement: () => new Element(),
    createDocumentFragment: () => new Element(),
    createTextNode: (text) => ({ text }),
  };
  globalThis.browser = {
    storage: {
      sync: {
        async get(defaults) {
          return { ...defaults, locale: 'en', useSyntaxHighlighting: highlight };
        },
      },
    },
    i18n: { getUILanguage: () => 'en', getMessage: () => '' },
    runtime: {
      getURL: (path) => path,
      sendMessage() {},
      onMessage: { addListener() {} },
    },
    tabs: {
      async get(tabId) {
        assert.equal(tabId, 42);
        return { url: 'https://example.test/page' };
      },
      query: async () => [activeTab],
    },
    scripting: {
      async executeScript({ target, func, args }) {
        assert.equal(target.tabId, 42);
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async (input) => {
    if (input === '_locales/en/messages.json') {
      return { ok: true, json: async () => englishMessages };
    }
    const url = new URL(input);
    requests.push(url.pathname);
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      url: url.href,
      headers: new Headers(),
      text: async () => JSON.stringify({ path: url.pathname }),
    };
  };
  return {
    elements,
    requests,
    location,
    activateOtherTab() {
      activeTab = { id: 43, url: 'https://other.test/page' };
    },
  };
}

test('properties modules can be imported without initializing the view', async () => {
  await import('../../../src/views/properties/modules/initPropertiesView.js');
});

test('properties navigation retains its target and restores version and controls in history', async (t) => {
  const { elements, requests, location, activateOtherTab } = createHarness(t);
  await import('../../../src/views/properties/properties.js');
  await waitFor(() => elements['.json-holder pre'].textContent.includes('/1/1/19.abc/properties'));
  assert.equal(document.title, 'https://example.test/rest-api/1/1/19.abc/properties');

  activateOtherTab();
  assert.equal(elements['#back'].disabled, true);
  assert.equal(elements['#forward'].disabled, true);
  await elements['#version-toggle'].handlers.click();
  assert.equal(new URLSearchParams(location.search).get('version'), '0');
  assert.match(elements['.json-holder pre'].textContent, /\/1\/0\/19\.abc\/properties/);
  assert.equal(elements['#version-toggle'].getAttribute('aria-pressed'), 'false');
  assert.equal(elements['#back'].disabled, false);

  elements['#back'].handlers.click();
  await waitFor(() => elements['.json-holder pre'].textContent.includes('/1/1/19.abc/properties'));
  assert.equal(new URLSearchParams(location.search).get('version'), '1');
  assert.equal(elements['#version-toggle'].getAttribute('aria-pressed'), 'true');
  assert.equal(elements['#forward'].disabled, false);

  elements['#forward'].handlers.click();
  await waitFor(() => elements['.json-holder pre'].textContent.includes('/1/0/19.abc/properties'));
  assert.equal(new URLSearchParams(location.search).get('version'), '0');
  assert.equal(elements['#version-toggle'].getAttribute('aria-pressed'), 'false');
  assert.deepEqual(requests, [
    '/rest-api/1/1/19.abc/properties',
    '/rest-api/1/0/19.abc/properties',
    '/rest-api/1/1/19.abc/properties',
    '/rest-api/1/0/19.abc/properties',
  ]);
});

test('properties heading follows the selected endpoint and browser history', async (t) => {
  const { elements, requests } = createHarness(t);
  const { initPropertiesView } =
    await import('../../../src/views/properties/modules/initPropertiesView.js');
  await i18n.initialize();
  await initPropertiesView();

  assert.equal(elements['#properties-title'].textContent, 'Properties');

  const endpointRadios = elements['#endpoint-selector'].children.map((label) => label.children[0]);
  const nodesRadio = endpointRadios.find((radio) => radio.value === 'nodes');
  assert.ok(nodesRadio);
  nodesRadio.checked = true;
  await nodesRadio.handlers.change();
  await waitFor(() => requests.includes('/rest-api/1/1/19.abc/nodes'));
  assert.equal(elements['#properties-title'].textContent, 'Nodes');

  const contentNodesRadio = endpointRadios.find((radio) => radio.value === 'contentnodes');
  assert.ok(contentNodesRadio);
  contentNodesRadio.checked = true;
  await contentNodesRadio.handlers.change();
  await waitFor(() => requests.includes('/rest-api/1/1/19.abc/contentnodes'));
  assert.equal(elements['#properties-title'].textContent, 'Content nodes');

  elements['#back'].handlers.click();
  await waitFor(() => elements['#properties-title'].textContent === 'Nodes');
  await waitFor(() => elements['.json-holder pre'].textContent.includes('/1/1/19.abc/nodes'));
  assert.equal(nodesRadio.checked, true);

  elements['#back'].handlers.click();
  await waitFor(() => elements['#properties-title'].textContent === 'Properties');
  await waitFor(() =>
    elements['.json-holder pre'].textContent.includes('/1/1/19.abc/properties')
  );
  assert.equal(elements['#endpoint-selector'].children[0].children[0].checked, true);
});

test('highlighted node IDs still navigate after renderer initialization', async (t) => {
  const { elements, requests, location } = createHarness(t, { highlight: true });
  const { initPropertiesView } =
    await import('../../../src/views/properties/modules/initPropertiesView.js');
  await i18n.initialize();
  await initPropertiesView();

  const node = new Element();
  node.textContent = '"19.def"';
  node.closest = (selector) => (selector === '.json-id' ? node : null);
  elements['.json-holder pre'].handlers.click({ target: node });
  await waitFor(() => document.title === 'https://example.test/rest-api/1/1/19.def/properties');

  assert.ok(requests.includes('/rest-api/1/1/19.def/properties'));
  assert.equal(new URLSearchParams(location.search).get('node'), '19.def');
});

test('a date copy button copies the formatted date without navigating', async (t) => {
  const { elements, requests } = createHarness(t, { highlight: true });
  const { initPropertiesView } =
    await import('../../../src/views/properties/modules/initPropertiesView.js');
  await i18n.initialize();
  await initPropertiesView();

  let copied;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async (text) => (copied = text) } },
  });
  const button = new Element();
  button.dataset = { copyDate: '2023-11-14T22:13:20.000Z' };
  button.closest = (selector) => (selector === '.json-id-copy[data-copy-date]' ? button : null);
  const requestCount = requests.length;
  elements['.json-holder pre'].handlers.click({ target: button });

  assert.equal(copied, button.dataset.copyDate);
  assert.equal(requests.length, requestCount);
});

test('a later navigation remains visible when an earlier request finishes last', async (t) => {
  const { elements, location } = createHarness(t);
  const { initPropertiesView } =
    await import('../../../src/views/properties/modules/initPropertiesView.js');
  await i18n.initialize();
  await initPropertiesView();

  const fetchResponse = globalThis.fetch;
  let releaseRequest;
  let requestStarted;
  const started = new Promise((resolve) => {
    requestStarted = resolve;
  });
  const released = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  globalThis.fetch = async (input, ...args) => {
    if (new URL(input).pathname === '/rest-api/1/0/19.abc/properties') {
      requestStarted();
      await released;
    }
    return fetchResponse(input, ...args);
  };

  const first = elements['#version-toggle'].handlers.click();
  try {
    await Promise.race([
      started,
      first.then(() => {
        throw new Error('The earlier navigation completed without starting the expected request');
      }),
    ]);
    await elements['#version-toggle'].handlers.click();
  } finally {
    releaseRequest();
    await first;
  }

  assert.equal(new URLSearchParams(location.search).get('version'), '1');
  assert.match(elements['.json-holder pre'].textContent, /\/1\/1\/19\.abc\/properties/);
  assert.equal(document.title, 'https://example.test/rest-api/1/1/19.abc/properties');
});

test('renderer initialization errors are displayed in the properties view', async (t) => {
  const { elements, requests } = createHarness(t);
  const getOptions = browser.storage.sync.get;
  browser.storage.sync.get = async (defaults) => {
    if ('useSyntaxHighlighting' in defaults) throw new Error('Settings unavailable');
    return getOptions(defaults);
  };

  await import('../../../src/views/properties/properties.js?settings-error');
  await waitFor(() => elements['.json-holder pre'].textContent.includes('Settings unavailable'));

  assert.equal(elements['.json-holder pre'].textContent, 'Error: Settings unavailable');
  assert.equal(requests.length, 0);
});

test('properties view rejects an invalid target before making requests', async (t) => {
  const { elements, requests } = createHarness(t);
  const { initPropertiesView } =
    await import('../../../src/views/properties/modules/initPropertiesView.js');
  window.history.replaceState(
    null,
    '',
    '?origin=https%3A%2F%2Fexample.test&node=19.abc&anchorTabId=1e2'
  );
  let registrations = 0;
  browser.runtime.sendMessage = () => registrations++;
  await i18n.initialize();
  await initPropertiesView();

  assert.match(elements['.json-holder pre'].textContent, /site address or target tab.*invalid/i);
  assert.equal(registrations, 0);
  assert.equal(requests.length, 0);
});
