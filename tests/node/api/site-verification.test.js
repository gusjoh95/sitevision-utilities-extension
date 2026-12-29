import assert from 'node:assert/strict';
import { siteVerification } from '../../../src/api/index.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');
const { Status } = siteVerification;

const siteTab = { id: 1, url: 'https://example.test/page?a=1' };
const sameOriginTab = { id: 2, url: 'https://example.test/other' };
const otherTab = { id: 3, url: 'http://other.test:8080/' };

test('verification status is cached per origin and unknown until set', async (t) => {
  createEnvironment(t);

  assert.equal(await siteVerification.get(siteTab), Status.UNKNOWN);

  await siteVerification.set(siteTab, true);
  await siteVerification.set(otherTab, false);

  assert.equal(await siteVerification.get(sameOriginTab), Status.VERIFIED);
  assert.equal(await siteVerification.get(otherTab), Status.REJECTED);
});

test('verification status stores truthiness as a boolean', async (t) => {
  createEnvironment(t);

  await siteVerification.set(siteTab, 'yes');
  await siteVerification.set(otherTab, 0);

  assert.deepEqual(await browser.storage.session.get(null), {
    'https://example.test': true,
    'http://other.test:8080': false,
  });
});

test('clearing a tab removes only its origin while clearing without a tab removes all', async (t) => {
  createEnvironment(t);
  await siteVerification.set(siteTab, true);
  await siteVerification.set(otherTab, true);

  await siteVerification.clear(sameOriginTab);
  assert.equal(await siteVerification.get(siteTab), Status.UNKNOWN);
  assert.equal(await siteVerification.get(otherTab), Status.VERIFIED);

  await siteVerification.clear();
  assert.equal(await siteVerification.get(otherTab), Status.UNKNOWN);
});

for (const { name, tab, message } of [
  { name: 'a missing tab', tab: undefined, message: 'Invalid tab: Missing URL.' },
  { name: 'a tab without a URL', tab: { id: 1 }, message: 'Invalid tab: Missing URL.' },
  {
    name: 'an unparsable URL',
    tab: { id: 1, url: 'not a url' },
    message: 'Invalid tab URL: Unable to resolve origin from "not a url".',
  },
  {
    name: 'a non-http URL',
    tab: { id: 1, url: 'chrome://extensions/' },
    message: 'Invalid tab URL: Unable to resolve origin from "chrome://extensions/".',
  },
]) {
  test(`verification rejects ${name}`, async (t) => {
    createEnvironment(t);

    await assert.rejects(siteVerification.get(tab), { message });
    await assert.rejects(siteVerification.set(tab, true), { message });
  });
}
