import assert from 'node:assert/strict';
import { initParamButtons } from '../../../../src/views/popup/modules/params.js';
import { createEnvironment } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('popup');

const tab = { id: 42, url: 'https://example.test/page' };

/**
 * Answers `querySelectorAll` by the asset or heading a selector looks for, independent of how
 * the selectors are combined.
 * @param {{ profiling?: boolean, minifiedAssets?: string[], slimRender?: boolean }} page
 */
function pageLists({ profiling = false, minifiedAssets = [], slimRender = false }) {
  return new Proxy(
    {},
    {
      get(_, selector) {
        if (typeof selector !== 'string') return undefined;
        if (selector === 'body table th') {
          return profiling ? [{ textContent: ' Profiling results ' }] : [{ textContent: 'Other' }];
        }
        if (selector.includes('slim.js')) return slimRender ? [{}] : [];
        return minifiedAssets.filter((asset) => selector.includes(asset)).map(() => ({}));
      },
    }
  );
}

async function initToggles(t, page) {
  const env = createEnvironment(t, { tab, elementLists: pageLists(page) });
  await initParamButtons(tab, 'online');
  return {
    env,
    profiling: env.$('#toggle-profiling'),
    jsdebug: env.$('#toggle-jsdebug'),
    slimrender: env.$('#toggle-slimrender'),
  };
}

test('session parameter toggles reflect the rendered page', async (t) => {
  const minified = await initToggles(t, {
    minifiedAssets: ['/sv-template-asset.js', '/webapp-assets.js'],
  });
  assert.deepEqual(
    [minified.profiling.checked, minified.jsdebug.checked, minified.slimrender.checked],
    [false, false, false]
  );
  assert.equal(minified.jsdebug.disabled, false);
  assert.equal(minified.env.executions[0].tabId, 42);

  for (const asset of ['/sv-template-asset.js', '/sv-template-asset.css', '/webapp-assets.js']) {
    const { jsdebug } = await initToggles(t, { minifiedAssets: [asset] });
    assert.equal(jsdebug.checked, false, asset);
  }

  const debug = await initToggles(t, { profiling: true, slimRender: true });
  assert.deepEqual(
    [debug.profiling.checked, debug.jsdebug.checked, debug.slimrender.checked],
    [true, true, true]
  );
});

test('session parameters are skipped outside the online model', async (t) => {
  t.mock.method(console, 'info', () => {});
  const env = createEnvironment(t, { tab });
  await initParamButtons(tab, 'offline');
  assert.equal(env.executions.length, 0);
});
