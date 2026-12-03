import { dom, errors, i18n } from '../../../api/index.js';

/**
 * Initializes the "Find login page" feature inside the popup.
 * Enables the button and attaches click event listener to launch discovery window.
 *
 * @param {chrome.tabs.Tab} tab - The active tab.
 * @returns {Promise<void>}
 */
export async function initFindLogin(tab) {
  /** @type {HTMLButtonElement} */
  const findLoginBtn = dom.getRequiredElement('#find-login');

  try {
    if (!tab?.url) {
      throw new Error(i18n.getMessage('popup_noActiveTabUrlFound'));
    }

    const origin = new URL(tab.url).origin;

    // Enable button once origin is resolved
    findLoginBtn.disabled = false;

    findLoginBtn.addEventListener('click', async () => {
      try {
        const params = new URLSearchParams({ origin, anchorTabId: String(tab.id) });
        await browser.windows.create({
          url: `/views/find-login/find-login.html?${params}`,
          type: 'popup',
          width: 800,
          height: 600,
        });
      } catch (err) {
        const msg = errors.messageOf(err);
        /** @type {HTMLDivElement} */
        const errEl = dom.getRequiredElement('#error');
        errEl.textContent = i18n.getMessage('common_errorOpeningWindow', [msg]);
      }
    });
  } catch (err) {
    const msg = errors.messageOf(err);
    /** @type {HTMLDivElement} */
    const errEl = dom.getRequiredElement('#error');
    errEl.textContent = i18n.getMessage('common_errorPrefix', [msg]);
  }
}
