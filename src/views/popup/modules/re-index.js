import { dom, i18n } from '../../../api/index.js';
import { openViewWindow, showPopupError } from './popup-ui.js';

/**
 * Initializes the "Reindex node tree" feature inside the popup.
 *
 * @param {chrome.tabs.Tab} tab - The active tab.
 * @param {string} rootNodeId - The root node ID to reindex recursively.
 * @returns {Promise<void>}
 */
export async function initReindex(tab, rootNodeId) {
  /** @type {HTMLButtonElement} */
  const reindexBtn = dom.getRequiredElement('#reindex-tree');

  try {
    if (!tab?.url) {
      throw new Error(i18n.getMessage('popup_noActiveTabUrlFound'));
    }

    const origin = new URL(tab.url).origin;
    reindexBtn.disabled = false;

    reindexBtn.addEventListener('click', async () => {
      try {
        await openViewWindow('re-index', { origin, anchorTabId: String(tab.id), rootNodeId });
      } catch (err) {
        showPopupError(err, 'common_errorOpeningWindow');
      }
    });
  } catch (err) {
    showPopupError(err);
  }
}
