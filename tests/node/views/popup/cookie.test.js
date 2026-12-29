import assert from 'node:assert/strict';
import { initCookieConsent } from '../../../../src/views/popup/modules/cookie.js';
import { createEnvironment } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('popup');

const tab = { id: 42, url: 'https://example.test/page' };
const origin = 'https://example.test/';
const cookieName = 'sv-cookie-consent';

function createCookieHarness(t) {
  t.mock.method(console, 'log', () => {});
  const env = createEnvironment(t, { tab });
  env.window.location.reload = t.mock.fn();
  return {
    env,
    prompt: env.$('#cookie-consent-prompt'),
    promptButton: env.$('#cookie-consent-prompt-button'),
    promptHelp: env.$('#cookie-consent-prompt-help'),
    info: env.$('#cookie-consent-info'),
    acceptedLabel: env.$('#cookie-consent-accepted-label'),
    acceptedValues: env.$('#cookie-consent-accepted-values'),
    deniedLabel: env.$('#cookie-consent-denied-label'),
    deniedValues: env.$('#cookie-consent-denied-values'),
    missing: env.$('#cookie-consent-missing'),
    deleteButton: env.$('#cookie-consent-delete-button'),
    error: env.$('#error'),
  };
}

function consentCookie(accepted, denied = []) {
  return `${btoa(accepted.join(','))}.${btoa(denied.join(','))}`;
}

test('a missing tab URL is reported before any permission is checked', async (t) => {
  const h = createCookieHarness(t);

  await assert.rejects(
    initCookieConsent({ id: 42 }),
    new Error(h.env.message('popup_noActiveTabCookieUrl'))
  );
});

test('without permission the prompt explains which origin needs access', async (t) => {
  const h = createCookieHarness(t);
  h.promptButton.disabled = true;

  await initCookieConsent(tab);

  assert.equal(h.promptHelp.textContent, h.env.message('popup_cookiePermissionForOrigin', origin));
  assert.equal(h.promptButton.disabled, false);
  assert.equal(h.prompt.hidden, false);
});

test('granting permission reads the consent cookie and hides the prompt', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.requestResult = true;
  h.env.cookies.value = consentCookie(['necessary', 'analytics'], ['marketing']);
  await initCookieConsent(tab);

  await h.promptButton.emit('click');

  assert.equal(h.prompt.hidden, true);
  assert.equal(h.acceptedValues.textContent, 'necessary\nanalytics');
});

test('declining permission keeps the prompt and shows no error', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.requestResult = false;
  await initCookieConsent(tab);

  await h.promptButton.emit('click');

  assert.equal(h.prompt.hidden, false);
  assert.equal(h.error.textContent, '');
});

test('a permission request failure is displayed', async (t) => {
  const h = createCookieHarness(t);
  await initCookieConsent(tab);
  h.env.failWithRuntimeError('permissions', 'request', 'Permission request failed');

  await h.promptButton.emit('click');

  assert.equal(
    h.error.textContent,
    h.env.message('common_errorPrefix', 'Permission request failed')
  );
  assert.equal(h.prompt.hidden, false);
});

test('a permission check failure rejects initialization', async (t) => {
  const h = createCookieHarness(t);
  h.env.failWithRuntimeError('permissions', 'contains', 'Permission check failed');

  await assert.rejects(initCookieConsent(tab), new Error('Permission check failed'));
  assert.equal(h.promptButton.hasListener('click'), false);
});

test('the consent cookie lists accepted and denied categories with counts', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.granted = true;
  h.env.cookies.value = consentCookie(['necessary', 'analytics'], ['marketing']);

  await initCookieConsent(tab);

  assert.equal(h.prompt.hidden, true);
  assert.equal(h.info.hidden, false);
  assert.equal(h.acceptedLabel.textContent, h.env.message('popup_acceptedCookiesCount', 2));
  assert.equal(h.acceptedValues.textContent, 'necessary\nanalytics');
  assert.equal(h.deniedLabel.textContent, h.env.message('popup_deniedCookiesCount', 1));
  assert.equal(h.deniedValues.textContent, 'marketing');
  assert.equal(h.missing.hidden, true);
  assert.equal(h.deleteButton.hidden, false);
});

test('a cookie that accepts everything has no denied categories', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.granted = true;
  h.env.cookies.value = `${btoa('necessary,analytics')}.`;

  await initCookieConsent(tab);

  assert.equal(h.acceptedLabel.textContent, h.env.message('popup_acceptedCookiesCount', 2));
  assert.equal(h.deniedLabel.textContent, h.env.message('popup_deniedCookiesCount', 0));
  assert.equal(h.deniedValues.textContent, '');
});

test('a missing consent cookie is reported instead of listed', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.granted = true;

  await initCookieConsent(tab);

  assert.equal(h.missing.textContent, h.env.message('popup_missingCookie', cookieName));
  assert.equal(h.missing.hidden, false);
  assert.equal(h.deleteButton.hidden, true);
  assert.equal(h.acceptedLabel.textContent, '');
  assert.equal(h.deniedLabel.textContent, '');
});

test('deleting the consent cookie removes it and reloads the page', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.granted = true;
  h.env.cookies.value = consentCookie(['necessary']);
  await initCookieConsent(tab);

  await h.deleteButton.emit('click');

  assert.deepEqual(h.env.cookies.removed, [{ url: tab.url, name: cookieName }]);
  assert.equal(h.env.window.location.reload.mock.callCount(), 1);
  assert.equal(h.error.textContent, '');
});

test('a failed cookie deletion is displayed and does not reload the page', async (t) => {
  const h = createCookieHarness(t);
  h.env.permissions.granted = true;
  h.env.cookies.value = consentCookie(['necessary']);
  await initCookieConsent(tab);
  h.env.failWithRuntimeError('cookies', 'remove', 'Cookie removal failed');

  await h.deleteButton.emit('click');

  assert.equal(h.error.textContent, h.env.message('common_errorPrefix', 'Cookie removal failed'));
  assert.equal(h.env.window.location.reload.mock.callCount(), 0);
});
