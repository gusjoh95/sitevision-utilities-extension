import { dom, i18n, targetTab } from '../../../api/index.js';
import { showPopupError } from './popup-ui.js';

const COOKIE_NAME = 'sv-cookie-consent';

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
      const details = await browser.cookies.remove(cookieDetails);
      console.log(`Deleted cookie: ${details?.name ?? COOKIE_NAME}`);
      await targetTab.reloadInvocationTab(tab, false);
    } catch (error) {
      showPopupError(error);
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
    renderCookie(await browser.cookies.get(cookieDetails));
  }

  /** @returns {Promise<boolean>} Whether permission was granted and the cookie was read. */
  async function requestCookiePermission() {
    const granted = await browser.permissions.request({
      permissions: ['cookies'],
      origins: [origin],
    });
    if (!granted) {
      console.log('User denied cookie permission.');
      return false;
    }
    await readSitevisionCookie();
    return true;
  }

  /** @type {HTMLDivElement} */
  const promptWrapper = dom.getRequiredElement('#cookie-consent-prompt');
  const hasPermission = await browser.permissions.contains({
    permissions: ['cookies'],
    origins: [origin],
  });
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
      showPopupError(error);
    }
  });
}
