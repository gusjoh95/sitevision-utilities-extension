import { dom, errors, i18n } from '../../../api/index.js';

/**
 * Opens an extension view in a popup window.
 * @param {string} view - Folder and page name under `views/`, such as `search`.
 * @param {Record<string, string>} params - Query parameters, such as the target origin and tab.
 * @param {{ width?: number, height?: number }} [size]
 */
export async function openViewWindow(view, params, { width = 800, height = 600 } = {}) {
  await browser.windows.create({
    url: `/views/${view}/${view}.html?${new URLSearchParams(params)}`,
    type: 'popup',
    width,
    height,
  });
}

/**
 * Replaces the popup's error text with a localized message about the error.
 * @param {unknown} error
 * @param {string} [messageKey] - Message taking the error text as its only substitution.
 */
export function showPopupError(error, messageKey = 'common_errorPrefix') {
  dom.getRequiredElement('#error').textContent = i18n.getMessage(messageKey, [
    errors.messageOf(error),
  ]);
}
