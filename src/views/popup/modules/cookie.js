import { dom, errors, i18n, targetTab } from '../../../api/index.js';

const COOKIE_NAME = 'sv-cookie-consent';

/**
 * Calls a callback-style extension API and rejects when `runtime.lastError` reports a failure.
 * @template T
 * @param {(callback: (result: T) => void) => void} invoke
 * @returns {Promise<T>}
 */
function callExtensionApi(invoke) {
  return new Promise((resolve, reject) => {
    invoke((result) => {
      // chrome-types declares `runtime.lastError` through an alias that some TypeScript
      // versions, including editor language services, do not resolve.
      const { lastError: runtimeError } = /** @type {{ lastError?: { message?: string } }} */ (
        browser.runtime
      );
      if (runtimeError) {
        reject(new Error(runtimeError.message));
        return;
      }
      resolve(result);
    });
  });
}

/**
 * Decodes the consent cookie value. It holds up to two Base64-encoded, comma-separated lists
 * separated by a dot: accepted categories, then denied ones. "Accept all" leaves the second empty.
 * @param {string} value
 * @returns {{ accepted: string[], denied: string[] }}
 */
function parseConsentCookie(value) {
  const [accepted, denied] = value.split('.');
  return {
    accepted: atob(accepted || '')
      .split(',')
      .filter(Boolean),
    denied: atob(denied || '')
      .split(',')
      .filter(Boolean),
  };
}

/** @param {unknown} error */
function showError(error) {
  dom.getRequiredElement('#error').textContent = i18n.getMessage('common_errorPrefix', [
    errors.messageOf(error),
  ]);
}

/**
 * @param {chrome.tabs.Tab} tab - The active tab.
 */
export async function initCookieConsent(tab) {
  const activeTabUrl = tab?.url;
  if (!activeTabUrl) {
    throw new Error(i18n.getMessage('popup_noActiveTabCookieUrl'));
  }
  /** @type {string} */
  const safeTabUrl = activeTabUrl;
  const url = new URL(safeTabUrl);
  const origin = `${url.protocol}//${url.hostname}/`;
  const cookieDetails = { url: safeTabUrl, name: COOKIE_NAME };

  async function deleteConsentCookie() {
    try {
      const details = await callExtensionApi((done) => browser.cookies.remove(cookieDetails, done));
      console.log(`Deleted cookie: ${details}`);
      await targetTab.reloadInvocationTab(tab, false);
    } catch (error) {
      showError(error);
    }
  }

  /** @param {chrome.cookies.Cookie | null | undefined} cookie */
  function renderCookie(cookie) {
    /** @type {HTMLDivElement} */
    const infoWrapper = dom.getRequiredElement('#cookie-consent-info');
    /** @type {HTMLParagraphElement} */
    const acceptedLabel = dom.getRequiredElement('#cookie-consent-accepted-label');
    /** @type {HTMLPreElement} */
    const acceptedValues = dom.getRequiredElement('#cookie-consent-accepted-values');
    /** @type {HTMLParagraphElement} */
    const deniedLabel = dom.getRequiredElement('#cookie-consent-denied-label');
    /** @type {HTMLPreElement} */
    const deniedValues = dom.getRequiredElement('#cookie-consent-denied-values');
    /** @type {HTMLParagraphElement} */
    const missingCookieMessage = dom.getRequiredElement('#cookie-consent-missing');
    /** @type {HTMLButtonElement} */
    const deleteConsentCookieBtn = dom.getRequiredElement('#cookie-consent-delete-button');

    infoWrapper.hidden = false;
    missingCookieMessage.hidden = true;
    missingCookieMessage.textContent = '';
    acceptedValues.textContent = '';
    deniedValues.textContent = '';
    deleteConsentCookieBtn.hidden = false;

    if (!cookie) {
      acceptedLabel.textContent = '';
      deniedLabel.textContent = '';
      missingCookieMessage.textContent = i18n.getMessage('popup_missingCookie', [COOKIE_NAME]);
      missingCookieMessage.hidden = false;
      deleteConsentCookieBtn.hidden = true;
      return;
    }

    const { accepted, denied } = parseConsentCookie(cookie.value);
    acceptedLabel.textContent = i18n.getMessage('popup_acceptedCookiesCount', [
      String(accepted.length),
    ]);
    acceptedValues.textContent = accepted.join('\n');
    deniedLabel.textContent = i18n.getMessage('popup_deniedCookiesCount', [String(denied.length)]);
    deniedValues.textContent = denied.join('\n');
    deleteConsentCookieBtn.onclick = deleteConsentCookie;
  }

  async function readSitevisionCookie() {
    renderCookie(await callExtensionApi((done) => browser.cookies.get(cookieDetails, done)));
  }

  /** @returns {Promise<boolean>} Whether permission was granted and the cookie was read. */
  async function requestCookiePermission() {
    const granted = await callExtensionApi((done) =>
      browser.permissions.request({ permissions: ['cookies'], origins: [origin] }, done)
    );
    if (!granted) {
      console.log('User denied cookie permission.');
      return false;
    }
    await readSitevisionCookie();
    return true;
  }

  /** @type {HTMLDivElement} */
  const promptWrapper = dom.getRequiredElement('#cookie-consent-prompt');
  const hasPermission = await callExtensionApi((done) =>
    browser.permissions.contains({ permissions: ['cookies'], origins: [origin] }, done)
  );
  if (hasPermission) {
    promptWrapper.hidden = true;
    await readSitevisionCookie();
    return;
  }

  /** @type {HTMLButtonElement} */
  const promptBtn = dom.getRequiredElement('#cookie-consent-prompt-button');
  const promptHelp = dom.getRequiredElement('#cookie-consent-prompt-help');
  promptHelp.textContent = i18n.getMessage('popup_cookiePermissionForOrigin', [origin]);
  promptBtn.disabled = false;
  promptBtn.addEventListener('click', async () => {
    try {
      if (await requestCookiePermission()) {
        promptWrapper.hidden = true;
      }
    } catch (error) {
      showError(error);
    }
  });
}
