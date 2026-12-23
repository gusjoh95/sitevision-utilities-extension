import { dom } from '../../../api/index.js';

/**
 * Registers the popup's options button.
 * @returns {Promise<void>}
 */
export async function initOpenOptions() {
  const optionsBtn = dom.getRequiredElement('#open-options');
  optionsBtn.addEventListener('click', () => {
    if (browser.runtime.openOptionsPage) {
      browser.runtime.openOptionsPage();
    } else {
      window.open(browser.runtime.getURL('options.html'));
    }
  });
}
