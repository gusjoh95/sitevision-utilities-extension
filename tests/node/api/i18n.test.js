import assert from 'node:assert/strict';
import { i18n } from '../../../src/api/index.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

test('message substitution preserves placeholder text inside substitution values', async (t) => {
  createEnvironment(t);
  await i18n.initialize();

  assert.equal(
    i18n.getMessage('popup_sectionInitializationFailed', ['Node $2', 'Details']),
    'Node $2 could not be initialized: Details'
  );
});
