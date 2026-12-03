import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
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

function createHarness(t) {
  preserveGlobals(t, ['window', 'document', 'browser', 'fetch', 'sessionStorage', 'CustomEvent']);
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
    createTextNode: (text) => ({ text }),
  };
  globalThis.browser = {
    storage: {
      sync: {
        async get(defaults) {
          return { ...defaults, locale: 'en', useSyntaxHighlighting: false };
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

test('properties navigation retains its target and restores version and controls in history', async (t) => {
  const { elements, requests, location, activateOtherTab } = createHarness(t);
  await import('../../../src/views/properties/properties.js');
  await waitFor(() => elements['.json-holder pre'].textContent.includes('/1/1/19.abc/properties'));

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
