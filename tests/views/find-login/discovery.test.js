import assert from 'node:assert/strict';
import { runDiscovery } from '../../../src/views/find-login/modules/runDiscovery.js';
import { createEnvironment, fakeResponse } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('find-login');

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

function createHarness(t, responses) {
  const env = createEnvironment(t, {
    globals: { DOMParser: TestDOMParser },
    respond({ url }) {
      const response = responses[url.href] ?? { status: 404, body: '' };
      return fakeResponse(response.body, {
        status: response.status ?? 200,
        url: response.finalUrl ?? url.href,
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

test('stops same-origin meta-refresh loops', async (t) => {
  const { requestedUrls } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; url=/edit">`,
    },
  });

  await runDiscovery(42, 'https://example.test');

  assert.equal(requestedUrls().filter((url) => url === 'https://example.test/edit').length, 1);
});
