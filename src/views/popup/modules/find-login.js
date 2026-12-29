import { dom, i18n } from '../../../api/index.js';
import { openViewWindow, showPopupError } from './popup-ui.js';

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
        await openViewWindow('find-login', { origin, anchorTabId: String(tab.id) });
      } catch (err) {
        showPopupError(err, 'common_errorOpeningWindow');
      }
    });
  } catch (err) {
    showPopupError(err);
  }
}
