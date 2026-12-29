import assert from 'node:assert/strict';
import { createEnvironment } from '../helpers/environment.js';
import { getMessageText, importFresh, tagged } from '../helpers/support.js';

const test = tagged('popup');

const getProperties = "button[type='submit'][value='getProperties']";
const getCurrentPage = "button[type='submit'][value='getCurrentPage']";

function createHarness(
  t,
  {
    editorError = false,
    editorMissing = false,
    parameterError = false,
    cookieError = false,
    docsError = false,
    locale = 'en',
  } = {}
) {
  const context = { pageId: '19.abc', siteId: '2.abc', userIdentityId: '4.abc' };
  const inEditor = editorError || editorMissing;
  const env = createEnvironment(t, {
    locale,
    tab: {
      id: 42,
      url: inEditor ? 'https://example.test/edit/19.abc/file' : 'https://example.test/page',
    },
    window: inEditor ? {} : { sv: { PageContext: context } },
    elements: { '#content-frame': { contentWindow: { sv: { PageContext: context } } } },
    elementDefaults: { disabled: true },
    missingElements: docsError ? ['#open-docs'] : [],
  });
  if (cookieError) env.failWithRuntimeError('permissions', 'contains', 'Cookie access failed');
  env.hooks.beforeExecute = ({ world, args }) => {
    if (editorError && args.length > 0) throw new Error('Editor access failed');
    if (parameterError && world !== 'MAIN') throw new Error('Parameter access failed');
  };
  env.sectionError = (sectionKey, reason) =>
    env.message('popup_sectionInitializationFailed', env.message(sectionKey), reason);
  return env;
}

test('a failed popup section reports its error while other sections remain usable', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, cookieError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    [
      env.sectionError('common_sessionParameters', 'Parameter access failed'),
      env.sectionError('popup_consentCookie', 'Cookie access failed'),
    ].join(' ')
  );
  assert.equal(errors.mock.callCount(), 2);
  assert.ok(errors.mock.calls[0].arguments[0].includes(env.message('common_sessionParameters')));
  assert.ok(errors.mock.calls[1].arguments[0].includes(env.message('popup_consentCookie')));
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$('#open-search').disabled, false);
  assert.equal(env.$('#reindex-tree').disabled, false);
  assert.ok(env.$('#open-docs').hasListener('click'));
  assert.ok(env.$('#open-options').hasListener('click'));
});

test('an editor access failure leaves unrelated popup features usable without guessing the node', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { editorError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    env.sectionError('popup_currentNode', 'Editor access failed')
  );
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$(getCurrentPage).disabled, true);
  assert.equal(env.$('#reindex-tree').disabled, true);
  assert.equal(env.$('#open-search').disabled, false);
  assert.equal(env.$('#properties-offline-mode').checked, true);
});

test('an absent editor node is not reported as an access failure', async (t) => {
  const env = createHarness(t, { editorMissing: true });

  await importFresh('views/popup/popup.js');

  assert.equal(env.$('#error').textContent, '');
  assert.equal(env.$(getCurrentPage).disabled, true);
  assert.equal(env.$(getProperties).disabled, false);
  assert.equal(env.$('#open-search').disabled, false);
});

test('a documentation initialization failure does not hide earlier errors or block options', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, docsError: true });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    [
      env.sectionError('common_sessionParameters', 'Parameter access failed'),
      env.sectionError('popup_openUserGuide', 'Required element not found: #open-docs'),
    ].join(' ')
  );
  assert.equal(errors.mock.callCount(), 2);
  assert.ok(env.$('#open-options').hasListener('click'));
});

test('popup initialization errors follow the selected language', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = createHarness(t, { parameterError: true, locale: 'sv' });

  await importFresh('views/popup/popup.js');

  assert.equal(
    env.$('#error').textContent,
    env.sectionError('common_sessionParameters', 'Parameter access failed')
  );
  assert.notEqual(
    env.$('#error').textContent,
    getMessageText('en', 'popup_sectionInitializationFailed', [
      getMessageText('en', 'common_sessionParameters'),
      'Parameter access failed',
    ])
  );
});
