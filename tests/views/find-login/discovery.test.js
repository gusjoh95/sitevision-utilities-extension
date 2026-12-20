import assert from 'node:assert/strict';
import test from 'node:test';
import { runDiscovery } from '../../../src/views/find-login/modules/runDiscovery.js';
import { englishMessages, preserveGlobals } from '../../helpers/support.js';

class Element {
  constructor() {
    this.classList = {
      add() {},
      remove() {},
    };
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.textContent = '';
    this.scrollHeight = 0;
    this.scrollTop = 0;
    this.clientHeight = 0;
  }

  appendChild(element) {
    this.children.push(element);
    return element;
  }

  get lastElementChild() {
    return this.children.at(-1) ?? null;
  }

  getBoundingClientRect() {
    return { top: 0 };
  }
}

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
  const requests = [];
  const elements = {
    '#log-container': new Element(),
    '#summary-text': new Element(),
    '#status-wrapper .badge': new Element(),
    '#summary-link': new Element(),
  };
  preserveGlobals(t, ['browser', 'document', 'window', 'DOMParser', 'getComputedStyle', 'fetch']);

  globalThis.DOMParser = TestDOMParser;
  globalThis.document = {
    querySelector: (selector) => elements[selector] ?? null,
    createElement: () => new Element(),
  };
  globalThis.window = {
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.getComputedStyle = () => ({ paddingBottom: '0px' });
  globalThis.browser = {
    i18n: {
      getMessage: (key) => englishMessages[key]?.message ?? '',
    },
    scripting: {
      async executeScript({ target, func, args }) {
        assert.equal(target.tabId, 42);
        return [{ result: await func(...args) }];
      },
    },
  };
  globalThis.fetch = async (url) => {
    requests.push(url);
    const response = responses[url] ?? { status: 404, body: '' };
    const status = response.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 404 ? 'Not Found' : 'OK',
      headers: { forEach() {} },
      url: response.finalUrl ?? url,
      text: async () => response.body,
    };
  };

  return { elements, requests };
}

test('follows same-origin meta-refresh redirects to a local login form', async (t) => {
  const loginUrl = 'https://example.test/login';
  const { elements, requests } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; URL='/login'">`,
    },
    [loginUrl]: { body: '<form class="sv-login-form"></form>' },
  });

  await runDiscovery(42, 'https://example.test');

  assert.deepEqual(requests, ['https://example.test/edit', loginUrl]);
  assert.equal(elements['#status-wrapper .badge'].className, 'badge badge-success');
  assert.equal(elements['#summary-link'].dataset.url, loginUrl);
});

test('does not follow meta-refresh redirects to another origin', async (t) => {
  const externalUrl = 'https://identity.example/login';
  const { requests } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; url=${externalUrl}">`,
    },
  });

  await runDiscovery(42, 'https://example.test');

  assert.equal(requests.includes(externalUrl), false);
  assert.equal(
    requests.every((url) => new URL(url).origin === 'https://example.test'),
    true
  );
});

test('stops same-origin meta-refresh loops', async (t) => {
  const { requests } = createHarness(t, {
    'https://example.test/edit': {
      body: `<meta http-equiv="refresh" content="0; url=/edit">`,
    },
  });

  await runDiscovery(42, 'https://example.test');

  assert.equal(requests.filter((url) => url === 'https://example.test/edit').length, 1);
});
