import {
  createFakeDocument,
  createFakeWindow,
  FakeButton,
  FakeElement,
  FakeHeading,
} from './dom.js';
import { getMessageText, installGlobals, messagePattern, messagesByLocale } from './support.js';

export const EXTENSION_ORIGIN = 'https://extension.test';

const statusTexts = { 200: 'OK', 404: 'Not Found' };

export class FakeResponse {
  constructor(body, { status = 200, statusText, url = '', headers = {} } = {}) {
    this.body = body;
    this.ok = status >= 200 && status < 300;
    this.status = status;
    this.statusText = statusText ?? statusTexts[status] ?? '';
    this.url = url;
    this.headers = new Headers(headers);
  }

  async text() {
    return typeof this.body === 'string' ? this.body : JSON.stringify(this.body);
  }

  async json() {
    return typeof this.body === 'string' ? JSON.parse(this.body) : this.body;
  }
}

/** Builds a `fetch` response. Objects are served as JSON, strings as raw text. */
export function fakeResponse(body, options) {
  return new FakeResponse(body, options);
}

/** URL of an extension page, as the popup would open it. */
export function viewUrl(path, params = {}) {
  const url = new URL(path, EXTENSION_ORIGIN);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(name, value);
  }
  return url.href;
}

function deepMerge(target, overrides) {
  for (const [key, value] of Object.entries(overrides)) {
    const isPlainObject = value && typeof value === 'object' && !Array.isArray(value);
    if (isPlainObject && target[key] && typeof target[key] === 'object') {
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function pickStored(store, keys) {
  if (keys == null) return { ...store };
  if (typeof keys === 'string') return keys in store ? { [keys]: store[keys] } : {};
  if (Array.isArray(keys))
    return Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]]));
  return Object.fromEntries(
    Object.keys(keys).map((key) => [key, key in store ? store[key] : keys[key]])
  );
}

function createStorageArea(store) {
  return {
    async get(keys) {
      return pickStored(store, keys);
    },
    async set(items) {
      Object.assign(store, items);
    },
    async remove(keys) {
      for (const key of [keys].flat()) delete store[key];
    },
    async clear() {
      for (const key of Object.keys(store)) delete store[key];
    },
  };
}

function createWebStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

function createEvent(listeners) {
  return {
    addListener: (listener) => listeners.add(listener),
    removeListener: (listener) => listeners.delete(listener),
    hasListener: (listener) => listeners.has(listener),
  };
}

/**
 * Installs a complete extension environment (`window`, `document`, `browser`, `fetch`, ...)
 * for one test and restores the previous globals afterwards.
 *
 * Everything a test needs to arrange or assert is exposed on the returned object:
 * recorded `requests`, `executions`, `sentMessages`, `createdWindows`, the active `tab`,
 * permission and cookie state, and `hooks` for injecting failures or delays.
 *
 * @param {import('node:test').TestContext} t
 * @param {object} [options]
 * @param {'en' | 'sv'} [options.locale] Stored language preference, UI language and `getMessage` source.
 * @param {Record<string, unknown>} [options.settings] Extra `storage.sync` values.
 * @param {Record<string, unknown>} [options.localSettings] Extra `storage.local` values.
 * @param {{ id: number, url: string } | null} [options.tab] The invocation/target tab; `null` for none.
 * @param {string} [options.url] Location of the view under test (see `viewUrl`).
 * @param {Record<string, FakeElement | object>} [options.elements] Registered by exact selector.
 * @param {boolean} [options.lazy] Create unregistered elements on demand (default true).
 * @param {string[]} [options.missingElements] Selectors that must resolve to nothing.
 * @param {object} [options.elementDefaults] Properties for lazily created elements.
 * @param {Record<string, unknown[]>} [options.elementLists] Results for `querySelectorAll`.
 * @param {(request: object) => unknown} [options.respond]
 *   Answers `fetch` calls (other than locale files). Return data, a `fakeResponse(...)`,
 *   or `undefined` to fail the test on an unexpected request.
 * @param {object} [options.browser] Deep-merged over the default `browser` double.
 * @param {object} [options.window] Extra `window` properties.
 * @param {Record<string, unknown>} [options.globals] Extra globals; `undefined` removes one.
 * @param {boolean} [options.pagehideOnCleanup] Emit `pagehide` before globals are restored.
 */
export function createEnvironment(t, options = {}) {
  const {
    locale = 'en',
    settings = {},
    localSettings = {},
    tab = { id: 42, url: 'https://example.test/page' },
    url,
    elements,
    lazy = true,
    missingElements,
    elementDefaults,
    elementLists,
    respond,
    browser: browserOverrides = {},
    window: windowProperties = {},
    globals = {},
    pagehideOnCleanup = false,
    version = '1.0.0.0',
    uiLanguage,
  } = options;

  const state = { locale, tab: tab && { ...tab }, executingTabId: null, version };
  const knownTabs = new Map(state.tab ? [[state.tab.id, state.tab]] : []);
  const requests = [];
  const executions = [];
  const sentMessages = [];
  const createdWindows = [];
  const createdTabs = [];
  const runtimeListeners = new Set();
  const installListeners = new Set();
  const permissionAddedListeners = new Set();
  const permissionRemovedListeners = new Set();
  const notificationClickedListeners = new Set();
  const permissions = {
    granted: false,
    requestResult: true,
    notificationGranted: false,
    notificationRequestResult: true,
    notificationRemoveResult: true,
  };
  const createdNotifications = [];
  const removedPermissions = [];
  const otherExtensionViews = [];
  const updatedTabs = [];
  const updatedWindows = [];
  const cookies = { value: null, removed: [] };
  const clipboard = { writes: [] };
  const hooks = {};
  const syncStore = { locale, ...settings };
  const localStore = { ...localSettings };

  const document = createFakeDocument({
    elements,
    lazy,
    missing: missingElements,
    defaults: elementDefaults,
    lists: elementLists,
  });
  const window = createFakeWindow({ url, ...windowProperties });

  const browser = {
    extension: {
      getViews: () => [window, ...otherExtensionViews],
    },
    i18n: {
      getUILanguage: () => uiLanguage ?? state.locale,
      getMessage: (key) => messagesByLocale[state.locale]?.[key]?.message ?? '',
    },
    storage: {
      sync: createStorageArea(syncStore),
      local: createStorageArea(localStore),
      session: createStorageArea({}),
    },
    runtime: {
      getURL: (path) => new URL(path, `${EXTENSION_ORIGIN}/`).href,
      getManifest: () => ({ version: state.version }),
      async sendMessage(message) {
        sentMessages.push(message);
        return hooks.onSendMessage
          ? hooks.onSendMessage(message)
          : { installed: true, removed: true };
      },
      onMessage: createEvent(runtimeListeners),
      onInstalled: createEvent(installListeners),
    },
    tabs: {
      async getCurrent() {
        const viewTab = { id: 100, windowId: 200, url: window.location.href };
        knownTabs.set(viewTab.id, viewTab);
        return viewTab;
      },
      async get(tabId) {
        await hooks.beforeTabAccess?.(tabId);
        if (!knownTabs.has(tabId)) throw new Error(`No tab with id: ${tabId}`);
        return knownTabs.get(tabId);
      },
      query: async () => (state.tab ? [state.tab] : []),
      async create(properties) {
        createdTabs.push(properties);
        return { id: 1000 + createdTabs.length, ...properties };
      },
      async update(tabId, properties) {
        updatedTabs.push({ tabId, properties });
        return knownTabs.get(tabId);
      },
      onUpdated: createEvent(new Set()),
      onRemoved: createEvent(new Set()),
    },
    windows: {
      async create(properties) {
        createdWindows.push(properties);
        return { id: 2000 + createdWindows.length };
      },
      async get(windowId) {
        return { id: windowId, state: 'normal' };
      },
      async update(windowId, properties) {
        updatedWindows.push({ windowId, properties });
        return { id: windowId, ...properties };
      },
    },
    scripting: {
      async executeScript({ target, func, args = [], world }) {
        const call = { tabId: target?.tabId, world, args, func };
        executions.push(call);
        await hooks.beforeExecute?.(call);
        state.executingTabId = call.tabId;
        try {
          return [{ result: await func(...args) }];
        } finally {
          state.executingTabId = null;
        }
      },
    },
    permissions: {
      contains(details, callback) {
        const granted = details.permissions?.includes('notifications')
          ? permissions.notificationGranted
          : permissions.granted;
        if (callback) callback(granted);
        else return Promise.resolve(granted);
      },
      request(details, callback) {
        const isNotification = details.permissions?.includes('notifications');
        const granted = isNotification
          ? permissions.notificationRequestResult
          : permissions.requestResult;
        if (isNotification && granted) permissions.notificationGranted = true;
        if (callback) callback(granted);
        else return Promise.resolve(granted);
      },
      async remove(details) {
        removedPermissions.push(details);
        if (!permissions.notificationRemoveResult) return false;
        if (details.permissions?.includes('notifications')) permissions.notificationGranted = false;
        for (const listener of [...permissionRemovedListeners]) listener(details);
        return true;
      },
      onRemoved: createEvent(permissionRemovedListeners),
      onAdded: createEvent(permissionAddedListeners),
    },
    notifications: {
      async create(id, properties) {
        createdNotifications.push({ id, ...properties });
        return id;
      },
      onClicked: createEvent(notificationClickedListeners),
    },
    cookies: {
      async get(details) {
        return cookies.value === null ? null : { name: details.name, value: cookies.value };
      },
      async remove(details) {
        cookies.removed.push(details);
        return details;
      },
    },
  };
  deepMerge(browser, browserOverrides);

  async function fetchImpl(input, init = {}) {
    const resource = new URL(
      typeof input === 'string' ? input : (input.url ?? String(input)),
      EXTENSION_ORIGIN
    );
    const localeFile = /^\/_locales\/(\w+)\/messages\.json$/.exec(resource.pathname);
    if (resource.origin === EXTENSION_ORIGIN && localeFile) {
      return fakeResponse(messagesByLocale[localeFile[1]]);
    }

    const request = {
      url: resource,
      method: init.method ?? 'GET',
      headers: init.headers,
      init,
      tabId: state.executingTabId,
    };
    requests.push(request);
    const result = await respond?.(request);
    if (result === undefined) {
      throw new Error(`Unexpected fetch request: ${request.method} ${resource.href}`);
    }
    return result instanceof FakeResponse ? result : fakeResponse(result, { url: resource.href });
  }

  const domGlobals = {
    Element: FakeElement,
    HTMLElement: FakeElement,
    HTMLButtonElement: FakeButton,
    HTMLHeadingElement: FakeHeading,
    CustomEvent: class {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    },
  };

  installGlobals(
    t,
    {
      window,
      document,
      browser,
      fetch: fetchImpl,
      sessionStorage: createWebStorage(),
      getComputedStyle: () => ({ paddingBottom: '0px' }),
      navigator: {
        clipboard: { writeText: async (text) => void clipboard.writes.push(text) },
      },
      ...domGlobals,
      ...globals,
    },
    { beforeRestore: pagehideOnCleanup ? () => void window.emit('pagehide') : undefined }
  );

  return {
    browser,
    window,
    document,
    requests,
    executions,
    sentMessages,
    createdWindows,
    createdTabs,
    runtimeListeners,
    permissions,
    removedPermissions,
    otherExtensionViews,
    createdNotifications,
    updatedTabs,
    updatedWindows,
    cookies,
    clipboard,
    hooks,
    get tab() {
      return state.tab;
    },
    /** Makes a tab the active one; earlier tabs stay retrievable by ID until `closeTab`. */
    setTab(nextTab) {
      state.tab = nextTab && { ...nextTab };
      if (state.tab) knownTabs.set(state.tab.id, state.tab);
    },
    /** Removes a tab so that looking it up by ID fails like it does for a closed tab. */
    closeTab(tabId) {
      knownTabs.delete(tabId);
      if (state.tab?.id === tabId) state.tab = null;
    },
    /**
     * Makes an extension API reject or report `runtime.lastError`, depending on the API style
     * used by the caller.
     */
    failWithRuntimeError(api, method, message) {
      const original = browser[api][method];
      browser[api][method] = (details, callback) => {
        if (!callback) return Promise.reject(new Error(message));
        browser.runtime.lastError = { message };
        try {
          original(details, callback);
        } finally {
          delete browser.runtime.lastError;
        }
      };
    },
    /** Returns the element the view receives for `selector`. */
    $: (selector) => document.querySelector(selector),
    get locale() {
      return state.locale;
    },
    /** Switches the language; call `i18n.initialize()` afterwards to reload messages. */
    setLocale(nextLocale) {
      state.locale = nextLocale;
      syncStore.locale = nextLocale;
    },
    /** Localized message text for the current language, with substitutions applied. */
    message: (key, ...substitutions) => getMessageText(state.locale, key, substitutions),
    /** Pattern for a message whose substitutions are partly unknown (use `ANY`). */
    messagePattern: (key, ...substitutions) => messagePattern(state.locale, key, substitutions),
    /** The URL of the window most recently opened by the code under test. */
    openedWindowUrl: (index = -1) => new URL(createdWindows.at(index).url, EXTENSION_ORIGIN),
    /** Delivers a runtime message to every registered listener, like the background would. */
    emitRuntimeMessage(message) {
      for (const listener of [...runtimeListeners]) listener(message, {}, () => {});
    },
    emitInstalled(details) {
      return Promise.all([...installListeners].map((listener) => listener(details)));
    },
    emitPermissionRemoved(details) {
      if (details.permissions?.includes('notifications')) permissions.notificationGranted = false;
      return Promise.all([...permissionRemovedListeners].map((listener) => listener(details)));
    },
    emitPermissionAdded(details) {
      if (details.permissions?.includes('notifications')) permissions.notificationGranted = true;
      return Promise.all([...permissionAddedListeners].map((listener) => listener(details)));
    },
    emitNotificationClick(id) {
      return Promise.all([...notificationClickedListeners].map((listener) => listener(id)));
    },
  };
}
