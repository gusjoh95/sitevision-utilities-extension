import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { preserveGlobals } from '../helpers/support.js';

class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
    this.childNodes = [];
    this.attributes = {};
    this.dataset = {};
    this.handlers = {};
    this.classList = { remove() {} };
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    this.childNodes = [{ textContent: value }];
  }

  get firstElementChild() {
    return this.childNodes.find((child) => child instanceof Element) ?? null;
  }

  set lang(value) {
    this.attributes.lang = value;
  }

  get lang() {
    return this.attributes.lang ?? '';
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  append(...children) {
    for (const child of children) {
      child.parent = this;
      this.childNodes.push(child);
    }
  }

  appendChild(child) {
    this.append(child);
  }

  replaceChildren(...children) {
    this.childNodes = [];
    for (const child of children) {
      this.append(...(child instanceof Fragment ? [...child.childNodes] : [child]));
    }
  }

  remove() {
    this.parent.childNodes = this.parent.childNodes.filter((child) => child !== this);
  }

  addEventListener(type, handler) {
    this.handlers[type] = handler;
  }
}

class Heading extends Element {}
class Fragment extends Element {}

async function createHarness(t, { missingGuide = false } = {}) {
  preserveGlobals(t, ['browser', 'document', 'fetch', 'window', 'HTMLHeadingElement']);
  const selectors = [
    '#content',
    '#changelog-link',
    '#page-title',
    '#user-guide-link',
    '#version-nav',
    '#prev-version',
    '#next-version',
    '#version-label',
  ];
  const elements = Object.fromEntries(selectors.map((selector) => [selector, new Element()]));
  globalThis.HTMLHeadingElement = Heading;
  globalThis.document = {
    documentElement: { lang: 'en' },
    querySelector: (selector) => elements[selector] ?? null,
    querySelectorAll: () => [],
    createElement: (tag) => (/^h[1-6]$/.test(tag) ? new Heading(tag) : new Element(tag)),
    createDocumentFragment: () => new Fragment(),
    createTextNode: (text) => ({ textContent: text }),
  };
  globalThis.window = { location: { search: '' } };
  globalThis.browser = {
    storage: {
      sync: {
        get: async () => {
          throw new Error('Documentation views should not read the language preference');
        },
      },
    },
    i18n: { getUILanguage: () => 'sv' },
    runtime: {
      getURL: (path) => `https://extension.test/${path}`,
      getManifest: () => ({ version: '1.1.0.0' }),
    },
  };
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname === '/resources/releases/versions.json') {
      return {
        ok: true,
        json: async () => ({ releases: [{ version: '1.0.0.0' }, { version: '1.1.0.0' }] }),
      };
    }
    if (url.pathname === '/resources/docs/user-guide.md') {
      return { ok: !missingGuide, text: async () => 'English guide content.' };
    }
    if (url.pathname === '/resources/releases/1.1.0.0.md') {
      return { ok: true, text: async () => '# English release notes\n\nEnglish content.' };
    }
    return { ok: false };
  };
  return elements;
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await setImmediate();
  }
  assert.fail('Documentation view did not reach the expected state');
}

test('guide remains entirely English when the browser language is Swedish', async (t) => {
  const elements = await createHarness(t);
  const html = await readFile(new URL('../../src/views/docs/docs.html', import.meta.url), 'utf8');
  assert.match(html, /<html lang="en"/);
  assert.doesNotMatch(html, /data-i18n/);
  await import('../../src/views/docs/docs.js?english-guide');
  await waitFor(() => elements['#content'].textContent === 'English guide content.');

  assert.equal(document.documentElement.lang, 'en');
  assert.equal(elements['#content'].lang, '');
});

test('guide loading errors remain English', async (t) => {
  const elements = await createHarness(t, { missingGuide: true });
  await import('../../src/views/docs/docs.js?missing-guide');
  await waitFor(() => elements['#content'].textContent.includes('could not be loaded'));

  assert.match(elements['#content'].textContent, /User guide unavailable/);
  assert.equal(elements['#content'].lang, '');
});

test('release notes and loading errors remain English when the browser language is Swedish', async (t) => {
  const elements = await createHarness(t);
  const html = await readFile(
    new URL('../../src/views/changelog/changelog.html', import.meta.url),
    'utf8'
  );
  assert.match(html, /<html lang="en"/);
  assert.doesNotMatch(html, /data-i18n/);
  await import('../../src/views/changelog/changelog.js?english-notes');
  await waitFor(() => Boolean(elements['#prev-version'].handlers.click));

  assert.equal(document.documentElement.lang, 'en');
  assert.equal(document.title, "What's new - v1.1.0.0");
  assert.equal(elements['#page-title'].textContent, 'English release notes');
  assert.equal(elements['#page-title'].lang, '');
  assert.equal(elements['#content'].lang, '');

  await elements['#prev-version'].handlers.click();
  assert.equal(
    elements['#page-title'].textContent,
    'Sitevision Utilities has been updated to v1.0.0.0'
  );
  assert.equal(elements['#page-title'].lang, '');
  assert.equal(elements['#content'].lang, '');
  assert.equal(elements['#content'].textContent, 'No release notes found for v1.0.0.0.');
});
