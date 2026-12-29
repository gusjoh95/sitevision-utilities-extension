import assert from 'node:assert/strict';
import { tagged } from '../../shared/assertions.js';
import { createExtensionFixture, rootId, siteId } from './extensionFixture.js';

const test = tagged('browser');

test('Chromium runs the installed extension with active-tab access', async (t) => {
  const fixture = await createExtensionFixture(t);
  const view = await fixture.openView('search', { siteId, version: '1' });
  await view.locator('#search-submit:enabled').waitFor();
  await view.locator('#search-submit').click();
  await view.locator('#search-results:not(:empty)').waitFor();
  assert.deepEqual(JSON.parse(await view.locator('#search-results').textContent()), [
    { id: rootId },
  ]);
  assert.equal(await view.locator('#error').textContent(), '');
});
