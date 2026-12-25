import { getSyncedOptions } from '../extension/options.js';

/**
 * Asynchronously loads and applies the user-selected JSON theme to a given link element.
 *
 * @param {HTMLLinkElement} linkElement - The HTML link element whose href will be updated.
 * @returns {void}
 */
export function assignJsonTheme(linkElement) {
  getSyncedOptions()
    .then((opts) => {
      const themeFile = opts?.jsonTheme;
      if (!themeFile) return;
      linkElement.href = browser.runtime.getURL(`resources/style/json-themes/${themeFile}`);
    })
    .catch((error) => console.error('Failed to apply JSON theme:', error));
}
