import assert from 'node:assert/strict';
import { i18n, status } from '../../../src/api/index.js';
import { FakeElement } from '../helpers/dom.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

test('status separator follows visible details and links', async (t) => {
  const summaryText = new FakeElement('span');
  const badge = new FakeElement('span');
  const summaryDetails = new FakeElement('span');
  const summaryLink = new FakeElement('a', { hidden: true });
  const env = createEnvironment(t, {
    elements: {
      '#summary-text': summaryText,
      '#status-wrapper .badge': badge,
      '#summary-details': summaryDetails,
      '#summary-link': summaryLink,
    },
  });
  await i18n.initialize();

  status.setDetails('3 nodes processed');
  assert.equal(summaryText.dataset.hasFollowingContent, '');

  status.setLink('https://example.test/page');
  status.setDetails('');
  assert.equal(summaryText.dataset.hasFollowingContent, '');

  status.setLink('');
  assert.equal(summaryText.dataset.hasFollowingContent, undefined);

  status.setDetails('old details');
  status.setLink('https://example.test/old');
  status.setStatus('running', 'Reindexing');
  assert.equal(summaryText.textContent, 'Reindexing');
  assert.equal(summaryText.dataset.hasFollowingContent, undefined);
  assert.equal(summaryDetails.textContent, '');
  assert.equal(summaryLink.hidden, true);
  assert.equal(badge.textContent, env.message('common_statusRunning'));
});
