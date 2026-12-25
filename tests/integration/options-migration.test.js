import assert from 'node:assert/strict';
import { registerWordWrapPreferenceMigration } from '../../src/background/modules/migrateWordWrapPreference.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('options');

test('word-wrap preference migrates only on extension update', async (t) => {
  const env = createEnvironment(t, { settings: { propertiesWordWrap: true } });
  registerWordWrapPreferenceMigration();

  await env.emitInstalled({ reason: 'install' });
  assert.equal(
    Object.hasOwn(await env.browser.storage.sync.get(null), 'propertiesWordWrap'),
    true
  );
  assert.equal(
    Object.hasOwn(await env.browser.storage.local.get(null), 'propertiesWordWrap'),
    false
  );

  await env.emitInstalled({ reason: 'update' });
  assert.equal((await env.browser.storage.local.get(null)).propertiesWordWrap, true);
  assert.equal(
    Object.hasOwn(await env.browser.storage.sync.get(null), 'propertiesWordWrap'),
    false
  );
});

test('word-wrap migration keeps an existing local value', async (t) => {
  const env = createEnvironment(t, {
    settings: { propertiesWordWrap: true },
    localSettings: { propertiesWordWrap: false },
  });
  registerWordWrapPreferenceMigration();

  await env.emitInstalled({ reason: 'update' });
  assert.equal((await env.browser.storage.local.get(null)).propertiesWordWrap, false);
  assert.equal(
    Object.hasOwn(await env.browser.storage.sync.get(null), 'propertiesWordWrap'),
    false
  );
});
