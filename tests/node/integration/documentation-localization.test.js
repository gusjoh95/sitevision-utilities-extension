import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import htmlParser from '@html-eslint/parser';
import { createEnvironment, fakeResponse } from '../helpers/environment.js';
import { createElementForTag } from '../helpers/dom.js';
import { importFresh, tagged, waitFor } from '../helpers/support.js';

const test = tagged('docs');

async function createHarness(t, { view = 'docs', missingGuide = false, url } = {}) {
  const html = await readFile(
    new URL(`../../../src/views/${view}/${view}.html`, import.meta.url),
    'utf8'
  );
  const elements = {};

  function registerIds(node) {
    if (node.type === 'Tag') {
      const id = node.attributes.find((attribute) => attribute.key.value === 'id')?.value?.value;
      if (id) {
        const element = createElementForTag(node.name);
        element.setAttribute('id', id);
        elements[`#${id}`] = element;
      }
    }
    for (const child of node.children ?? []) registerIds(child);
  }
  for (const node of htmlParser.parseForESLint(html).ast.body) registerIds(node);
  const scrolls = [];

  const env = createEnvironment(t, {
    version: '1.1.0.0',
    uiLanguage: 'sv',
    elements,
    lazy: false,
    url,
    window: { scrollTo: (x, y) => scrolls.push([x, y]) },
    browser: {
      storage: {
        sync: {
          get: async () => {
            throw new Error('Documentation views should not read the language preference');
          },
        },
      },
    },
    respond({ url }) {
      switch (url.pathname) {
        case '/resources/releases/versions.json':
          return { releases: [{ version: '1.0.0.0' }, { version: '1.1.0.0' }] };
        case '/resources/docs/user-guide.md':
          return fakeResponse('English guide content.', { status: missingGuide ? 404 : 200 });
        case '/resources/releases/1.1.0.0.md':
          return fakeResponse('# English release notes\n\nEnglish content.');
        default:
          return fakeResponse('', { status: 404 });
      }
    },
  });
  env.document.documentElement.lang = 'en';
  env.scrolls = scrolls;
  return env;
}

function assertNoLanguage(element) {
  assert.equal(element.lang, '');
  assert.equal(element.hasAttribute('lang'), false);
}

test('guide remains entirely English when the browser language is Swedish', async (t) => {
  const env = await createHarness(t);
  const html = await readFile(
    new URL('../../../src/views/docs/docs.html', import.meta.url),
    'utf8'
  );
  assert.match(html, /<html lang="en"/);
  assert.match(html, /id="content-wrapper"/);
  assert.doesNotMatch(html, /data-i18n/);
  await importFresh('views/docs/docs.js');
  await waitFor(() => env.$('#content-wrapper').textContent === 'English guide content.');

  assert.equal(env.document.documentElement.lang, 'en');
  assertNoLanguage(env.$('#content-wrapper'));
});

test('guide loading errors remain English', async (t) => {
  const env = await createHarness(t, { missingGuide: true });
  await importFresh('views/docs/docs.js');
  await waitFor(() => env.$('#content-wrapper').textContent.includes('could not be loaded'));

  assert.match(env.$('#content-wrapper').textContent, /User guide unavailable/);
  assertNoLanguage(env.$('#content-wrapper'));
});

test('release notes and loading errors remain English when the browser language is Swedish', async (t) => {
  const env = await createHarness(t, { view: 'changelog' });
  const html = await readFile(
    new URL('../../../src/views/changelog/changelog.html', import.meta.url),
    'utf8'
  );
  assert.match(html, /<html lang="en"/);
  assert.match(html, /id="content-wrapper"/);
  assert.doesNotMatch(html, /data-i18n/);
  await importFresh('views/changelog/changelog.js');
  await waitFor(() => env.$('#prev-version').hasListener('click'));

  assert.equal(env.document.documentElement.lang, 'en');
  assert.equal(env.document.title, "What's new - v1.1.0.0");
  assert.equal(env.$('#page-title').textContent, 'English release notes');
  assertNoLanguage(env.$('#page-title'));
  assertNoLanguage(env.$('#content-wrapper'));

  await env.$('#prev-version').emit('click');
  assert.equal(
    env.$('#page-title').textContent,
    'Sitevision Utilities has been updated to v1.0.0.0'
  );
  assertNoLanguage(env.$('#page-title'));
  assertNoLanguage(env.$('#content-wrapper'));
  assert.equal(env.$('#content-wrapper').textContent, 'No release notes found for v1.0.0.0.');
});

test('release note navigation steps through the catalogue and disables at its ends', async (t) => {
  const env = await createHarness(t, { view: 'changelog' });
  await importFresh('views/changelog/changelog.js');
  await waitFor(() => env.$('#prev-version').hasListener('click'));
  const prev = env.$('#prev-version');
  const next = env.$('#next-version');
  const state = () => [env.$('#version-label').textContent, prev.disabled, next.disabled];

  assert.equal(env.$('#version-nav').classList.contains('hidden'), false);
  assert.deepEqual(state(), ['1.1.0.0', false, true]);
  await next.emit('click');
  assert.deepEqual(state(), ['1.1.0.0', false, true]);

  await prev.emit('click');
  assert.deepEqual(state(), ['1.0.0.0', true, false]);
  assert.equal(env.document.title, "What's new - v1.0.0.0");
  await prev.emit('click');
  assert.deepEqual(state(), ['1.0.0.0', true, false]);

  await next.emit('click');
  assert.deepEqual(state(), ['1.1.0.0', false, true]);
  assert.equal(env.$('#page-title').textContent, 'English release notes');
});

test('switching release notes drops the previous section hash and records the version', async (t) => {
  const env = await createHarness(t, {
    view: 'changelog',
    url: 'https://extension.test/views/changelog/changelog.html?version=1.1.0.0#a-section',
  });
  await importFresh('views/changelog/changelog.js');
  await waitFor(() => env.$('#prev-version').hasListener('click'));

  await env.$('#prev-version').emit('click');

  assert.equal(env.window.location.search, '?version=1.0.0.0');
  assert.equal(env.window.location.hash, '');
  assert.deepEqual(env.scrolls, [[0, 0]]);
});
