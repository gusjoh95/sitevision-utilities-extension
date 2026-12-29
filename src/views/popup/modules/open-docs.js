import { dom } from '../../../api/index.js';
import { showPopupError } from './popup-ui.js';

/**
 * Registers the popup's documentation button.
 * @returns {Promise<void>}
 */
export async function initOpenDocs() {
  const docsButton = dom.getRequiredElement('#open-docs');
  docsButton.addEventListener('click', async () => {
    try {
      await browser.tabs.create({ url: browser.runtime.getURL('views/docs/docs.html') });
    } catch (error) {
      showPopupError(error);
    }
  });
}
