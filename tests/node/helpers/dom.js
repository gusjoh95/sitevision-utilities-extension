export class FakeText {
  constructor(text = '') {
    this.textContent = String(text);
    this.parent = null;
  }

  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
  }
}

function createEvent(type, target, properties) {
  return {
    type,
    target,
    currentTarget: target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...properties,
  };
}

/**
 * A small DOM element double. It records state the views write (text, attributes, classes,
 * children) and exposes listeners through `emit`, so tests drive views by dispatching events.
 *
 * - `selectors` maps descendant selectors to elements (or arrays for `querySelectorAll`).
 *   With `lazy`, unknown selectors create and remember a descendant instead of returning null.
 * - `closestTargets` maps selectors to the element `closest(selector)` should return.
 */
export class FakeElement {
  #text = '';

  constructor(tagName = 'div', init = {}) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.parent = null;
    this.attributes = {};
    this.dataset = {};
    this.listeners = new Map();
    this.selectors = {};
    this.closestTargets = {};
    this.lazy = false;
    this.className = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.style = {
      removeProperty(name) {
        delete this[name];
      },
    };
    Object.assign(this, init);
  }

  get textContent() {
    return this.children.length > 0
      ? this.children.map((child) => child.textContent ?? '').join('')
      : this.#text;
  }

  set textContent(value) {
    this.#text = String(value ?? '');
    this.children = [];
  }

  get childNodes() {
    const text = this.#text;
    return this.children.length === 0 && text ? [new FakeText(text)] : this.children;
  }

  hasChildNodes() {
    return this.childNodes.length > 0;
  }

  get lang() {
    return this.attributes.lang ?? '';
  }

  set lang(value) {
    this.attributes.lang = String(value);
  }

  get firstElementChild() {
    return this.children.find((child) => child instanceof FakeElement) ?? null;
  }

  get lastElementChild() {
    return this.children.findLast((child) => child instanceof FakeElement) ?? null;
  }

  get classList() {
    const element = this;
    const tokens = () => element.className.split(/\s+/).filter(Boolean);
    const write = (values) => {
      element.className = [...new Set(values)].join(' ');
    };
    return {
      add: (...names) => write([...tokens(), ...names]),
      remove: (...names) => write(tokens().filter((token) => !names.includes(token))),
      contains: (name) => tokens().includes(name),
      toggle(name, force) {
        const enabled = force ?? !tokens().includes(name);
        if (enabled) this.add(name);
        else this.remove(name);
        return enabled;
      },
    };
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof FakeFragment) {
        const fragmentChildren = node.children;
        node.children = [];
        this.append(...fragmentChildren);
        continue;
      }
      const child = typeof node === 'string' ? new FakeText(node) : node;
      child.parent = this;
      this.children.push(child);
    }
  }

  appendChild(child) {
    this.append(child);
    return child;
  }

  replaceChildren(...nodes) {
    this.#text = '';
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
  }

  cloneNode() {
    const clone = new this.constructor(this.tagName.toLowerCase());
    Object.assign(clone, { attributes: { ...this.attributes }, dataset: { ...this.dataset } });
    return clone;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }

  hasAttribute(name) {
    return name in this.attributes;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  querySelector(selector) {
    const match = this.selectors[selector];
    if (match !== undefined) return Array.isArray(match) ? (match[0] ?? null) : match;
    const descendant = this.descendants().find((element) => element.matches(selector));
    if (descendant) return descendant;
    if (!this.lazy) return null;
    return (this.selectors[selector] = new FakeElement());
  }

  querySelectorAll(selector) {
    const match = this.selectors[selector];
    if (Array.isArray(match)) return match;
    if (match) return [match];
    return this.descendants().filter((element) => element.matches(selector));
  }

  descendants() {
    return this.children.flatMap((child) =>
      child instanceof FakeElement ? [child, ...child.descendants()] : []
    );
  }

  /** Matches one compound selector: an optional tag followed by `.class`, `#id` or `[attr="value"]` parts. */
  matches(selector) {
    const compound =
      /^([a-z][a-z0-9-]*)?((?:\.[\w-]+|#[\w-]+|\[[\w-]+(?:=(?:"[^"]*"|'[^']*'|[^\]]*))?\])*)$/i.exec(
        selector.trim()
      );
    if (!compound) return false;
    const [, tag, parts] = compound;
    if (tag && this.tagName !== tag.toUpperCase()) return false;

    for (const [, kind, name, quoted, single, bare] of parts.matchAll(
      /([.#]|\[)([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]?/g
    )) {
      if (kind === '.') {
        if (!this.classList.contains(name)) return false;
      } else if (kind === '#') {
        if ((this.attributes.id ?? this.id) !== name) return false;
      } else {
        const actual = this.attributes[name] ?? this[name];
        const expected = quoted ?? single ?? bare;
        if (actual === undefined || actual === null) return false;
        if (expected !== undefined && String(actual) !== expected) return false;
      }
    }
    return true;
  }

  closest(selector) {
    return this.closestTargets[selector] ?? null;
  }

  addEventListener(type, handler, options) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ handler, once: Boolean(options?.once) });
  }

  removeEventListener(type, handler) {
    const entries = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      entries.filter((entry) => entry.handler !== handler)
    );
  }

  hasListener(type) {
    return this.listenerCount(type) > 0;
  }

  listenerCount(type) {
    return (this.listeners.get(type) ?? []).length;
  }

  /** Dispatches an event to every listener (and `on<type>` property) and awaits async handlers. */
  async emit(type, properties = {}) {
    const event = createEvent(type, this, properties);
    const results = [];
    for (const entry of [...(this.listeners.get(type) ?? [])]) {
      if (entry.once) this.removeEventListener(type, entry.handler);
      results.push(entry.handler.call(this, event));
    }
    const propertyHandler = this[`on${type}`];
    if (typeof propertyHandler === 'function') results.push(propertyHandler.call(this, event));
    await Promise.all(results);
    return event;
  }

  click() {
    return this.emit('click');
  }

  requestSubmit() {
    return this.emit('submit');
  }

  focus() {
    this.focused = true;
  }

  setCustomValidity(message) {
    this.validityMessage = message;
  }

  reportValidity() {
    return !this.validityMessage;
  }

  showModal() {
    this.open = true;
    this.modalCount = (this.modalCount ?? 0) + 1;
  }

  /** Closes a dialog like the real element, firing `close` with the given return value. */
  close(returnValue) {
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.open = false;
    return this.emit('close');
  }

  getBoundingClientRect() {
    return { top: 0, height: 0 };
  }
}

export class FakeFragment extends FakeElement {}
export class FakeButton extends FakeElement {}
export class FakeHeading extends FakeElement {}

export class FakeSelect extends FakeElement {
  constructor(tagName = 'select', init = {}) {
    super(tagName, { value: '', ...init });
  }

  get options() {
    return this.children;
  }

  replaceChildren(...nodes) {
    super.replaceChildren(...nodes);
    this.value = '';
  }
}

const elementClassesByTag = { button: FakeButton, select: FakeSelect };

export function createElementForTag(tagName) {
  const tag = tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return new FakeHeading(tag);
  return new (elementClassesByTag[tag] ?? FakeElement)(tag);
}

/**
 * A `document` double. Elements are registered by the exact selector the view queries.
 *
 * @param {object} [options]
 * @param {Record<string, FakeElement | object>} [options.elements]
 *   Selector to element; plain objects become elements initialised with those properties.
 * @param {boolean} [options.lazy]
 *   Create an element for any selector that is not registered, so views can add elements
 *   without every test having to know about them.
 * @param {string[]} [options.missing] Selectors that must resolve to nothing, even when lazy.
 * @param {object} [options.defaults] Properties for lazily created elements.
 * @param {Record<string, unknown[]>} [options.lists] Results for `querySelectorAll`.
 */
export function createFakeDocument({
  elements = {},
  lazy = false,
  missing = [],
  defaults = {},
  lists = {},
} = {}) {
  const registry = new Map();
  const listeners = new Map();
  const missingSelectors = new Set(missing);
  const create = (init) => new FakeElement('div', { ...defaults, ...init });

  for (const [selector, value] of Object.entries(elements)) {
    registry.set(selector, value instanceof FakeElement ? value : create(value));
  }

  const document = {
    documentElement: new FakeElement('html'),
    body: new FakeElement('body'),
    title: '',
    hasFocus: () => true,
    hidden: false,
    elements: registry,
    lists,
    querySelector(selector) {
      if (missingSelectors.has(selector)) return null;
      if (!registry.has(selector)) {
        if (!lazy) return null;
        registry.set(selector, create({}));
      }
      return registry.get(selector);
    },
    querySelectorAll: (selector) => lists[selector] ?? [],
    getElementById: (id) => document.querySelector(`#${id}`),
    createElement: createElementForTag,
    createDocumentFragment: () => new FakeFragment('fragment'),
    createTextNode: (text) => new FakeText(text),
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    emit(type) {
      return Promise.all([...(listeners.get(type) ?? [])].map((handler) => handler({ type })));
    },
  };
  return document;
}

/**
 * A `window` double with listeners and a working history stack, so views that push or
 * replace state and react to `popstate` behave as they would in a browser.
 */
export function createFakeWindow({
  url = 'https://extension.test/views/test.html',
  ...properties
} = {}) {
  const entries = [{ url: new URL(url), state: null }];
  let index = 0;
  const location = {};
  const listeners = new Map();

  function syncLocation() {
    const { href, origin, pathname, search, hash } = entries[index].url;
    Object.assign(location, { href, origin, pathname, search, hash });
  }

  function emit(type, event = {}) {
    const results = [];
    for (const entry of [...(listeners.get(type) ?? [])]) {
      if (entry.once) fakeWindow.removeEventListener(type, entry.handler);
      results.push(entry.handler({ type, ...event }));
    }
    return Promise.all(results);
  }

  const fakeWindow = {
    location,
    listeners,
    innerHeight: 600,
    history: {
      get state() {
        return entries[index].state;
      },
      replaceState(state, _title, nextUrl) {
        const resolved = nextUrl ? new URL(nextUrl, entries[index].url) : entries[index].url;
        entries[index] = { state, url: resolved };
        syncLocation();
      },
      pushState(state, _title, nextUrl) {
        entries.splice(index + 1);
        entries.push({ state, url: new URL(nextUrl, entries[index].url) });
        index++;
        syncLocation();
      },
      back() {
        if (index === 0) return;
        index--;
        syncLocation();
        void emit('popstate', { state: entries[index].state });
      },
      forward() {
        if (index >= entries.length - 1) return;
        index++;
        syncLocation();
        void emit('popstate', { state: entries[index].state });
      },
    },
    addEventListener(type, handler, options) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ handler, once: Boolean(options?.once) });
    },
    removeEventListener(type, handler) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((entry) => entry.handler !== handler)
      );
    },
    listenerCount: (type) => (listeners.get(type) ?? []).length,
    dispatchEvent: (event) => emit(event.type, event),
    emit,
    open() {},
    ...properties,
  };
  syncLocation();
  return fakeWindow;
}
