import assert from 'node:assert/strict';
import { options } from '../../../src/api/index.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

test('synced and local options use separate storage areas', async (t) => {
  const env = createEnvironment(t);

  await options.setSyncedOptions({ reloadOnChange: false });
  await options.setLocalOptions({ propertiesWordWrap: true });

  assert.equal((await env.browser.storage.sync.get(null)).reloadOnChange, false);
  assert.equal(
    Object.hasOwn(await env.browser.storage.sync.get(null), 'propertiesWordWrap'),
    false
  );
  assert.equal((await env.browser.storage.local.get(null)).propertiesWordWrap, true);
  assert.equal(await options.getSyncedOption('reloadOnChange'), false);
  assert.equal(await options.getLocalOption('propertiesWordWrap'), true);
});

test('option setters reject keys belonging to the other storage area', async (t) => {
  createEnvironment(t);

  await assert.rejects(
    options.setSyncedOptions({ propertiesWordWrap: true }),
    /Invalid synced option key/
  );
  await assert.rejects(
    options.setLocalOptions({ reloadOnChange: false }),
    /Invalid local option key/
  );
});

test('option setters reject values with invalid types or values', async (t) => {
  const env = createEnvironment(t);

  await assert.rejects(
    options.setSyncedOptions({ reloadOnChange: 'false' }),
    /Invalid synced option value/
  );
  await assert.rejects(options.setSyncedOptions({ locale: 'fr' }), /Invalid synced option value/);
  await assert.rejects(
    options.setSyncedOptions({ customLoginPaths: ['/login', false] }),
    /Invalid synced option value/
  );
  await assert.rejects(
    options.setLocalOptions({ notifyOnCompletion: 'false' }),
    /Invalid local option value/
  );

  await options.setSyncedOptions({ locale: 'sv', customLoginPaths: ['/login'] });
  assert.deepEqual(await env.browser.storage.sync.get(null), {
    locale: 'sv',
    customLoginPaths: ['/login'],
  });
});
