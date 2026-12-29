import assert from 'node:assert/strict';
import { runDiscovery } from '../../../../src/views/find-login/modules/runDiscovery.js';
import { createEnvironment, fakeResponse, viewUrl } from '../../helpers/environment.js';
import { importFresh, tagged } from '../../helpers/support.js';

const test = tagged('find-login');

const FIND_LOGIN_VIEW = viewUrl('views/find-login/find-login.html', {
  origin: 'https://example.test',
  anchorTabId: 42,
});

class TestDOMParser {
  parseFromString(html) {
    return {
      querySelectorAll(selector) {
        if (selector === 'meta[http-equiv]') {
          return [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => ({
            getAttribute(name) {
              const match = tag.match(
                new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
              );
              return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
            },
          }));
        }

        if (selector === '.sv-login-portlet,.sv-login-form') {
          return /\bclass\s*=\s*["'][^"']*\bsv-login-(?:portlet|form)\b/i.test(html)
            ? [{ textContent: '', getAttribute: () => null }]
            : [];
        }

        return [];
      },
    };
  }
}

function createHarness(t, responses, environment = {}) {
  const env = createEnvironment(t, {
    ...environment,
    globals: { DOMParser: TestDOMParser },
    respond({ url }) {
      const response = responses[url.href] ?? { status: 404, body: '' };
      return fakeResponse(response.body, {
        status: response.status ?? 200,
        url: response.finalUrl ?? url.href,
        headers: response.headers,
      });
    },
  });

  return {
    env,
    $: env.$,
    requestedUrls() {
      assert.ok(env.requests.every((request) => request.tabId === 42));
      return env.requests.map((request) => request.url.href);
    },
  };
}

test('follows same-origin meta-refresh redirects to a local login form', async (t) => {
  const loginUrl = 'https://example.test/login';
  const { $, requestedUrls } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; URL='/login'">`,
    },
    [loginUrl]: { body: '<form class="sv-login-form"></form>' },
  });

  await runDiscovery(42, 'https://example.test');

  assert.deepEqual(requestedUrls(), ['https://example.test/edit', loginUrl]);
  assert.equal($('#status-wrapper .badge').className, 'badge badge-success');
  assert.equal($('#summary-link').dataset.url, loginUrl);
  assert.equal($('#summary-link').hidden, false);
});

test('does not follow meta-refresh redirects to another origin', async (t) => {
  const externalUrl = 'https://identity.example/login';
  const { requestedUrls } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; url=${externalUrl}">`,
    },
  });

  await runDiscovery(42, 'https://example.test');

  const urls = requestedUrls();
  assert.equal(urls.includes(externalUrl), false);
  assert.equal(
    urls.every((url) => new URL(url).origin === 'https://example.test'),
    true
  );
});

test('does not request cross-origin custom paths', async (t) => {
  const { env, $, requestedUrls } = createHarness(t, {});

  await runDiscovery(42, 'https://example.test', [
    '//identity.example/login',
    String.raw`/\identity.example/login`,
  ]);

  assert.ok(requestedUrls().every((url) => new URL(url).origin === 'https://example.test'));
  assert.equal(
    $('#log-container').textContent.includes(
      env.message('findLogin_crossOriginPathSkipped', ['identity.example'])
    ),
    true
  );
});

test('stops same-origin meta-refresh loops', async (t) => {
  const { requestedUrls } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; url=/edit">`,
    },
  });

  await runDiscovery(42, 'https://example.test');

  assert.equal(requestedUrls().filter((url) => url === 'https://example.test/edit').length, 1);
});

test('falls back to a Basic Auth endpoint only after probing every path', async (t) => {
  const webdavUrl = 'https://example.test/webdav/images/';
  const { $, requestedUrls } = createHarness(t, {
    [webdavUrl]: { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="dav"' } },
    'https://example.test/webdav/files/': { status: 401 },
  });

  const result = await runDiscovery(42, 'https://example.test', ['/custom']);

  assert.equal(result, 'found');
  assert.deepEqual(requestedUrls(), [
    'https://example.test/edit',
    webdavUrl,
    'https://example.test/webdav/files/',
    'https://example.test/custom',
  ]);
  assert.equal($('#status-wrapper .badge').className, 'badge badge-success');
  assert.equal($('#summary-link').dataset.url, webdavUrl);
});

test('a login form takes precedence over an earlier Basic Auth endpoint', async (t) => {
  const loginUrl = 'https://example.test/custom';
  const { $ } = createHarness(t, {
    'https://example.test/webdav/images/': {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic' },
    },
    [loginUrl]: { body: '<div class="sv-login-portlet"></div>' },
  });

  assert.equal(await runDiscovery(42, 'https://example.test', ['/custom']), 'found');
  assert.equal($('#summary-link').dataset.url, loginUrl);
});

test('does not inspect a page reached through a cross-origin HTTP redirect', async (t) => {
  const { $ } = createHarness(t, {
    'https://example.test/edit': {
      finalUrl: 'https://identity.example/login',
      body: '<form class="sv-login-form"></form>',
    },
  });

  assert.equal(await runDiscovery(42, 'https://example.test'), 'notFound');
  assert.match($('#log-container').textContent, /identity\.example/);
});

test('login discovery buffers its log while hidden and displays it when visible', async (t) => {
  const { env, $ } = createHarness(t, {});
  env.document.hidden = true;
  await runDiscovery(42, 'https://example.test');
  assert.equal($('#log-container').children.length, 0);
  env.document.hidden = false;
  await env.document.emit('visibilitychange');
  assert.ok($('#log-container').children.length > 0);
  assert.match($('#log-container').lastElementChild.textContent, /No login/i);
});

for (const { name, responses, expected } of [
  {
    name: 'a login endpoint is found',
    responses: { 'https://example.test/edit': { body: '<form class="sv-login-form"></form>' } },
    expected: 'notification_findLoginFound',
  },
  { name: 'no login endpoint is found', responses: {}, expected: 'notification_findLoginNotFound' },
]) {
  test(`notifies when ${name} in an unfocused view`, async (t) => {
    const { env } = createHarness(t, responses, {
      localSettings: { notifyOnCompletion: true },
      url: FIND_LOGIN_VIEW,
    });
    env.document.hasFocus = () => false;
    env.permissions.notificationGranted = true;
    await importFresh('views/find-login/find-login.js');
    assert.equal(env.createdNotifications.length, 1);
    assert.equal(env.createdNotifications[0].message, env.message(expected));
  });
}

test('notifies when login discovery cannot access its target', async (t) => {
  const { env } = createHarness(
    t,
    {},
    {
      localSettings: { notifyOnCompletion: true },
      url: FIND_LOGIN_VIEW,
    }
  );
  env.document.hasFocus = () => false;
  env.permissions.notificationGranted = true;
  env.closeTab(42);
  await importFresh('views/find-login/find-login.js');
  assert.equal(env.createdNotifications.length, 1);
  assert.equal(env.createdNotifications[0].message, env.message('notification_findLoginError'));
});

async function openFindLoginView(t, environment = {}) {
  const harness = createHarness(t, {}, { url: FIND_LOGIN_VIEW, ...environment });
  await importFresh('views/find-login/find-login.js');
  return harness;
}

test('the summary link opens its target URL in a new tab', async (t) => {
  const { env, $ } = await openFindLoginView(t);
  const link = $('#summary-link');
  link.dataset.url = 'https://example.test/login';

  const event = await link.emit('click');

  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(env.createdTabs, [{ url: 'https://example.test/login' }]);
});

test('the summary link does nothing without a target URL', async (t) => {
  const { env, $ } = await openFindLoginView(t);
  const link = $('#summary-link');
  delete link.dataset.url;

  const event = await link.emit('click');

  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(env.createdTabs, []);
});

test('the summary link shows an error when the tab cannot be opened', async (t) => {
  const { env, $ } = await openFindLoginView(t, {
    browser: {
      tabs: {
        create: async () => {
          throw new Error('Tabs unavailable');
        },
      },
    },
  });
  const link = $('#summary-link');
  link.dataset.url = 'https://example.test/login';

  await link.emit('click');

  assert.equal($('#error').textContent, env.message('common_errorPrefix', 'Tabs unavailable'));
});

test('login discovery shows an error and sends no requests when the target is gone', async (t) => {
  const { env, $ } = createHarness(t, {}, { url: FIND_LOGIN_VIEW });
  env.closeTab(42);

  await importFresh('views/find-login/find-login.js');

  assert.equal(
    $('#error').textContent,
    env.message('common_errorPrefix', env.message('common_targetClosed'))
  );
  assert.deepEqual(env.requests, []);
});
