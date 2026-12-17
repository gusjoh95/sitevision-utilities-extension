import assert from 'node:assert/strict';
import test from 'node:test';
import { editMode, pageContext } from '../../src/api/index.js';
import { initParamButtons } from '../../src/views/popup/modules/params.js';
import { englishMessages, preserveGlobals } from '../helpers/support.js';

test('enabling profiling updates the session when the invocation tab remains active', async (t) => {
  preserveGlobals(t, ['browser', 'document', 'fetch']);
  const tab = { id: 42, url: 'https://example.test/page' };
  const buttons = Object.fromEntries(
    ['#toggle-profiling', '#toggle-jsdebug', '#toggle-slimrender'].map((selector) => [
      selector,
      {
        checked: false,
        addEventListener(type, handler) {
          this[type] = handler;
        },
      },
    ])
  );
  const executions = [];
  const requests = [];
  globalThis.document = { querySelector: (selector) => buttons[selector] ?? null };
  globalThis.browser = {
    i18n: { getMessage: () => '' },
    tabs: { query: async () => [tab] },
    storage: { sync: { get: async () => ({ reloadOnChange: false }) } },
    scripting: {
      async executeScript({ target, func, args }) {
        if (args.length === 0) {
          return [{ result: { profiling: false, jsdebug: false, slimrender: false } }];
        }
        executions.push({ tabId: target.tabId });
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, method: options.method });
    return { ok: true, status: 200 };
  };

  await initParamButtons(tab, 'online');
  buttons['#toggle-profiling'].checked = true;
  await buttons['#toggle-profiling'].click();

  assert.deepEqual(executions, [{ tabId: 42 }]);
  assert.deepEqual(requests, [{ url: 'https://example.test/page?profiling=true', method: 'GET' }]);
  assert.equal(buttons['#toggle-profiling'].checked, true);
});

test('page context detects online and edit modes for the current tab', async (t) => {
  preserveGlobals(t, ['browser', 'window', 'document']);
  globalThis.browser = {
    scripting: {
      async executeScript({ target, func, args, world }) {
        assert.equal(world, 'MAIN');
        globalThis.window =
          target.tabId === 42 ? { sv: { PageContext: { pageId: '19.abc' } } } : {};
        globalThis.document = {
          querySelector: (selector) =>
            selector === '#content-frame'
              ? { contentWindow: { sv: { PageContext: { pageId: '19.def' } } } }
              : null,
        };
        return [{ result: await func(...args) }];
      },
    },
  };
  const onlineTab = { id: 42, url: 'https://example.test/page' };
  const offlineTab = { id: 43, url: 'https://other.test/edit' };

  assert.equal((await pageContext.getPageContext(onlineTab.id)).pageId, '19.abc');
  assert.equal(await pageContext.getSitevisionMode(onlineTab), 'online');
  assert.equal((await pageContext.getPageContext(offlineTab.id)).pageId, '19.def');
  assert.equal(await pageContext.getSitevisionMode(offlineTab), 'offline');
});

test('a bare edit URL is recognized without a page context', async (t) => {
  preserveGlobals(t, ['browser']);
  globalThis.browser = {
    scripting: {
      async executeScript() {
        return [{ result: { pageContext: null, source: null } }];
      },
    },
  };
  const tab = { id: 42, url: 'https://example.test/edit' };

  assert.equal(await pageContext.getPageContext(tab.id), null);
  assert.equal(await pageContext.getSitevisionMode(tab), 'offline');
});

test('editor state access errors are not mistaken for a missing node', async (t) => {
  preserveGlobals(t, ['browser']);
  const failure = new Error('Target is inaccessible');
  globalThis.browser = {
    scripting: {
      async executeScript() {
        throw failure;
      },
    },
  };

  await assert.rejects(
    editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/file' }),
    (error) => error.message === 'Target is inaccessible' && error.cause === failure
  );
});

test('a missing script result is not mistaken for an absent editor node', async (t) => {
  preserveGlobals(t, ['browser']);
  globalThis.browser = {
    i18n: { getMessage: (key) => englishMessages[key]?.message ?? '' },
    scripting: { executeScript: async () => [] },
  };

  await assert.rejects(
    editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/file' }),
    /Could not read the current editor state/
  );
});
