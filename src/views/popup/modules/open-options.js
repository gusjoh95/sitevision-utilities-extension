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
      await browser.runtime.openOptionsPage();
    } catch (error) {
      showPopupError(error);
    }
  });
}
