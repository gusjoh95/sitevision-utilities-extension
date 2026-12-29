import assert from 'node:assert/strict';
import { editMode, pageContext, targetTab } from '../../../src/api/index.js';
import { initParamButtons } from '../../../src/views/popup/modules/params.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('target');

test('enabling profiling updates the session when the invocation tab remains active', async (t) => {
  const env = createEnvironment(t, {
    settings: { reloadOnChange: false },
    respond: () => ({}),
  });
  const profiling = env.$('#toggle-profiling');

  await initParamButtons(env.tab, 'online');
  profiling.checked = true;
  await profiling.emit('click');

  assert.deepEqual(
    env.requests.map(({ url, method, tabId }) => ({ url: url.href, method, tabId })),
    [{ url: 'https://example.test/page?profiling=true', method: 'GET', tabId: 42 }]
  );
  assert.deepEqual(
    env.executions.map((call) => call.tabId),
    [42, 42]
  );
  assert.equal(profiling.checked, true);
});

test('reload protection uses the edit URL path rather than matching the query string', async (t) => {
  const env = createEnvironment(t);
  env.window.location.reload = t.mock.fn();

  await targetTab.reloadInvocationTab(
    { id: 42, url: 'https://example.test/page?next=/edit/settings' },
    false
  );
  await targetTab.reloadInvocationTab(
    { id: 43, url: 'https://example.test/edit/settings?next=/page' },
    false
  );

  assert.deepEqual(
    env.executions.map(({ tabId }) => tabId),
    [42]
  );
});

test('page context detects online and edit modes for the current tab', async (t) => {
  const env = createEnvironment(t, {
    elements: {
      '#content-frame': { contentWindow: { sv: { PageContext: { pageId: '19.def' } } } },
    },
  });
  env.hooks.beforeExecute = ({ tabId }) => {
    if (tabId === 42) env.window.sv = { PageContext: { pageId: '19.abc' } };
    else delete env.window.sv;
  };
  const onlineTab = { id: 42, url: 'https://example.test/page' };
  const offlineTab = { id: 43, url: 'https://other.test/edit' };

  assert.equal((await pageContext.getPageContext(onlineTab.id)).pageId, '19.abc');
  assert.equal(await pageContext.getSitevisionMode(onlineTab), 'online');
  assert.equal((await pageContext.getPageContext(offlineTab.id)).pageId, '19.def');
  assert.equal(await pageContext.getSitevisionMode(offlineTab), 'offline');
  assert.ok(env.executions.every((call) => call.world === 'MAIN'));
});

test('a bare edit URL is recognized without a page context', async (t) => {
  createEnvironment(t, {
    browser: {
      scripting: { executeScript: async () => [{ result: { pageContext: null, source: null } }] },
    },
  });
  const tab = { id: 42, url: 'https://example.test/edit' };

  assert.equal(await pageContext.getPageContext(tab.id), null);
  assert.equal(await pageContext.getSitevisionMode(tab), 'offline');
});

test('editor state access errors are not mistaken for a missing node', async (t) => {
  const env = createEnvironment(t);
  const failure = new Error('Target is inaccessible');
  env.hooks.beforeExecute = () => {
    throw failure;
  };

  await assert.rejects(
    editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/file' }),
    (error) => error.message === 'Target is inaccessible' && error.cause === failure
  );
});

test('a missing script result is not mistaken for an absent editor node', async (t) => {
  const env = createEnvironment(t, {
    browser: { scripting: { executeScript: async () => [] } },
  });

  await assert.rejects(
    editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/file' }),
    { message: env.message('editMode_noEditorStateResult') }
  );
});
