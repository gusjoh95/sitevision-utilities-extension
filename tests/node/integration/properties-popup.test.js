import assert from 'node:assert/strict';
import { initProperties } from '../../../src/views/popup/modules/properties.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('popup');

async function createHarness(t, { node = '19.abc_sitePage', browser } = {}) {
  const env = createEnvironment(t, {
    elements: {
      '#properties-id-input': { value: node },
      'input[name="radio"]:checked': { value: '1' },
    },
    browser,
  });
  await initProperties({ id: 42, url: 'https://example.test/page' }, null);
  return {
    env,
    error: env.$('#error'),
    submit: () =>
      env.$('#properties-form').emit('submit', { submitter: { value: 'getProperties' } }),
  };
}

test('properties popup opens the selected node and version for the target tab', async (t) => {
  const { env, submit } = await createHarness(t);
  await submit();
  const url = env.openedWindowUrl();

  assert.equal(url.pathname, '/views/properties/properties.html');
  assert.equal(url.searchParams.get('node'), '19.abc_sitePage');
  assert.equal(url.searchParams.get('version'), '1');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
  assert.equal(url.searchParams.get('origin'), 'https://example.test');
});

test('properties popup preserves special characters in a node ID', async (t) => {
  const node = '19.abc&version=0 +#';
  const { env, submit } = await createHarness(t, { node });

  await submit();
  const url = env.openedWindowUrl();
  assert.equal(url.searchParams.get('node'), node);
  assert.equal(url.searchParams.get('version'), '1');
  assert.equal(url.searchParams.get('anchorTabId'), '42');
});

test('properties popup displays failures to open its window', async (t) => {
  const { env, submit, error } = await createHarness(t, {
    browser: {
      windows: {
        async create() {
          throw new Error('window creation denied');
        },
      },
    },
  });
  await submit();

  assert.equal(error.textContent, env.message('common_errorPrefix', 'window creation denied'));
});
