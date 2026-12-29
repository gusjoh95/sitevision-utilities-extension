import assert from 'node:assert/strict';
import { getMessageText, tagged } from '../../shared/assertions.js';
import { childId, createExtensionFixture, excludedId, rootId } from './extensionFixture.js';

const test = tagged('browser');

test('Chromium opens Properties from the popup for the original tab and origin', async (t) => {
  const fixture = await createExtensionFixture(t);
  const popup = await fixture.openPopup();
  const currentNodeButton = popup.locator('button[value="getCurrentPage"]');
  await currentNodeButton.locator(':scope:enabled').waitFor();

  const opened = fixture.context.waitForEvent('page');
  await currentNodeButton.click();
  const properties = await opened;
  await properties.waitForURL(/\/views\/properties\/properties\.html\?/);
  await properties.locator('.json-holder pre').getByText('"Root"').waitFor();

  const params = new URL(properties.url()).searchParams;
  assert.equal(params.get('anchorTabId'), String(fixture.tabId));
  assert.equal(params.get('origin'), fixture.origin);
  assert.equal(params.get('node'), rootId);
  assert.equal(params.get('version'), '1');
  assert.ok(
    fixture.requests.some(
      (request) =>
        request.method === 'GET' && request.pathname === `/rest-api/1/1/${rootId}/properties`
    )
  );
  assert.equal(await properties.locator('#error').textContent(), '');
});

test('Chromium navigates between Properties nodes and back through history', async (t) => {
  const fixture = await createExtensionFixture(t);
  const properties = await fixture.openView('properties', { node: rootId, version: '1' });
  const json = properties.locator('.json-holder pre');
  await json.getByText('"Root"').waitFor();
  await json.locator('.json-id').filter({ hasText: childId }).click();
  await json.getByText('"Child"').waitFor();
  assert.equal(new URL(properties.url()).searchParams.get('node'), childId);

  await properties.locator('#back:enabled').click();
  await json.getByText('"Root"').waitFor();
  const params = new URL(properties.url()).searchParams;
  assert.equal(params.get('node'), rootId);
  assert.equal(params.get('origin'), fixture.origin);
  assert.equal(params.get('anchorTabId'), String(fixture.tabId));
  assert.equal(await properties.locator('#forward').isEnabled(), true);
  assert.deepEqual(
    fixture.requests
      .filter((request) => request.pathname.endsWith('/properties'))
      .map((request) => request.pathname),
    [
      `/rest-api/1/1/${rootId}/properties`,
      `/rest-api/1/1/${childId}/properties`,
      `/rest-api/1/1/${rootId}/properties`,
    ]
  );
});

test('Chromium previews a local reindex tree without mutating requests', async (t) => {
  const fixture = await createExtensionFixture(t);
  const view = await fixture.openView('re-index', { rootNodeId: rootId });
  await view.locator('#preview-reindex-btn:enabled').click();
  await view
    .locator('#summary-text')
    .getByText(getMessageText('en', 'reindex_statusPreviewReady'))
    .waitFor();
  await view.locator('#preview-reindex-btn:enabled').waitFor();
  assert.equal(
    await view.locator('#summary-details').textContent(),
    getMessageText('en', 'reindex_previewSummary', [
      '3',
      '2',
      '1',
      '0',
      getMessageText('en', 'reindex_respectingRobotsIndex'),
    ])
  );
  assert.equal(await view.locator('#error').textContent(), '');
  assert.deepEqual(
    fixture.requests.filter((request) => request.method !== 'GET'),
    []
  );
  assert.deepEqual(
    fixture.requests
      .filter((request) => request.pathname.endsWith('/nodes'))
      .map((request) => request.pathname),
    [
      `/rest-api/1/1/${rootId}/nodes`,
      `/rest-api/1/1/${childId}/nodes`,
      `/rest-api/1/1/${excludedId}/nodes`,
    ]
  );
});
