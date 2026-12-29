import assert from 'node:assert/strict';
import { installBrowserMock } from '../../../scripts/screenshots/browser-mock.js';
import { nodeId, origin, siteId, siteResponse } from '../../../scripts/screenshots/fixtures.js';
import { preserveGlobals, tagged } from '../helpers/support.js';

const test = tagged('screenshots');

/** Installs the screenshot browser mock on a fresh, test-scoped `window`. */
function installMock(t, options = {}) {
  preserveGlobals(t, ['window', 'localStorage']);
  globalThis.window = {};
  globalThis.localStorage = { setItem() {} };
  installBrowserMock({ locale: 'en', theme: 'light', origin, ...options });
  return window.browser;
}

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

for (const cookiePermission of [false, true]) {
  test(`popup fixture reports cookie permission as ${cookiePermission}`, (t) => {
    const browser = installMock(t, { cookiePermission });
    let granted;
    browser.permissions.contains({}, (value) => {
      granted = value;
    });

    assert.equal(granted, cookiePermission);
    if (granted) {
      let consent;
      browser.cookies.get({}, (cookie) => {
        consent = atob(cookie.value.split('.')[0]);
      });
      assert.match(consent, /analytics/);
    }
  });
}

test('options fixture supports local notification settings without granting permission', async (t) => {
  const browser = installMock(t);
  assert.deepEqual(await browser.storage.local.get({ notifyOnCompletion: false }), {
    notifyOnCompletion: false,
  });
  assert.equal(await browser.permissions.contains({ permissions: ['notifications'] }), false);
  assert.equal(typeof browser.permissions.onRemoved.addListener, 'function');
});

test('screenshot fixture supports the background reindex delay', async (t) => {
  const browser = installMock(t);

  assert.deepEqual(await browser.runtime.sendMessage({ type: 'REINDEX_DELAY', delayMs: 1 }), {
    waited: true,
  });
});
