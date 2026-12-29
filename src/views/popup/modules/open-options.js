import { dom } from '../../../api/index.js';
import { showPopupError } from './popup-ui.js';

/**
 * Registers the popup's options button.
 * @returns {Promise<void>}
 */
export async function initOpenOptions() {
  const optionsBtn = dom.getRequiredElement('#open-options');
  optionsBtn.addEventListener('click', async () => {
    try {
      if (browser.runtime.openOptionsPage) {
        await browser.runtime.openOptionsPage();
      } else {
        window.open(browser.runtime.getURL('options.html'));
      }
    } catch (error) {
      showPopupError(error);
    }
  });
}
