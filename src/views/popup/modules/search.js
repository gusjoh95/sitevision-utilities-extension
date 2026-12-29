import { dom, i18n } from '../../../api/index.js';
import { openViewWindow, showPopupError } from './popup-ui.js';

/**
 * @param {chrome.tabs.Tab} tab
 * @param {string} siteId
 * @param {boolean} isEditMode
 */
export async function initSearch(tab, siteId, isEditMode) {
  /** @type {HTMLButtonElement} */
  const searchButton = dom.getRequiredElement('#open-search');

  if (typeof siteId !== 'string' || !/^2\.[a-f\d]+$/i.test(siteId)) {
    return;
  }

  searchButton.disabled = false;
  searchButton.addEventListener('click', async () => {
    try {
      if (!tab.url || typeof tab.id !== 'number') {
        throw new Error(i18n.getMessage('popup_noActiveTabUrlFound'));
      }
      await openViewWindow('search', {
        origin: new URL(tab.url).origin,
        anchorTabId: String(tab.id),
        siteId,
        version: isEditMode ? '0' : '1',
      });
    } catch (error) {
      showPopupError(error, 'common_errorOpeningWindow');
    }
  });
}
