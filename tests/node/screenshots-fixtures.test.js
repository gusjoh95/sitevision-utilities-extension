import assert from 'node:assert/strict';
import { installBrowserMock } from '../../scripts/screenshots/browser-mock.js';
import { nodeId, origin, siteId, siteResponse } from '../../scripts/screenshots/fixtures.js';
import { preserveGlobals, tagged } from './helpers/support.js';

const test = tagged('screenshots');

test('screenshot fixtures provide the search index and traversable node tree', () => {
  const index = JSON.parse(
    siteResponse(`${origin}/rest-api/1/1/${siteId}_indexRepository/nodes`, 'GET').body
  );
  const children = JSON.parse(siteResponse(`${origin}/rest-api/1/1/${nodeId}/nodes`, 'GET').body);
  assert.ok(index.some((node) => node.type === 'sv:nodeIndex'));
  assert.ok(children.some((node) => node.properties.robotsIndex === false));
  for (const child of children) {
    assert.deepEqual(
      JSON.parse(siteResponse(`${origin}/rest-api/1/1/${child.id}/nodes`, 'GET').body),
      []
    );
  }
});

test('screenshot fixtures reject mutations and unexpected endpoints', () => {
  assert.throws(() => siteResponse(`${origin}/edit`, 'POST'), /Unexpected Sitevision method/);
  assert.throws(() => siteResponse(`${origin}/unknown`, 'GET'), /No Sitevision fixture/);
});

test('popup fixtures represent both missing and granted cookie permission', (t) => {
  preserveGlobals(t, ['window', 'localStorage']);
  globalThis.window = {};
  globalThis.localStorage = { setItem() {} };
  for (const cookiePermission of [false, true]) {
    installBrowserMock({ locale: 'en', theme: 'light', origin, cookiePermission });
    let granted;
    window.browser.permissions.contains({}, (value) => {
      granted = value;
    });

    assert.equal(granted, cookiePermission);
    if (granted) {
      window.browser.cookies.get({}, (cookie) => {
        assert.match(atob(cookie.value.split('.')[0]), /analytics/);
      });
    }
  }
});

test('options fixture supports local notification settings without granting permission', async (t) => {
  preserveGlobals(t, ['window', 'localStorage']);
  globalThis.window = {};
  globalThis.localStorage = { setItem() {} };
  installBrowserMock({ locale: 'en', theme: 'light', origin });
  assert.deepEqual(await window.browser.storage.local.get({ notifyOnCompletion: false }), {
    notifyOnCompletion: false,
  });
  assert.equal(
    await window.browser.permissions.contains({ permissions: ['notifications'] }),
    false
  );
  assert.equal(typeof window.browser.permissions.onRemoved.addListener, 'function');
});

test('screenshot fixture supports the background reindex delay', async (t) => {
  preserveGlobals(t, ['window', 'localStorage']);
  globalThis.window = {};
  globalThis.localStorage = { setItem() {} };
  installBrowserMock({ locale: 'en', theme: 'light', origin });

  assert.deepEqual(
    await window.browser.runtime.sendMessage({ type: 'REINDEX_DELAY', delayMs: 1 }),
    {
      waited: true,
    }
  );
});
