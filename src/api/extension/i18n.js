import { getSyncedOption } from './options.js';

/** @typedef {{ message: string }} LocalizationMessage */
/** @typedef {'en' | 'sv'} Locale */

/** @type {Record<string, LocalizationMessage> | null} */
let activeMessages = null;
/** @type {Locale} */
let activeLocale = 'en';

/**
 * Loads the selected locale's message catalog.
 * @returns {Promise<void>}
 * @throws {Error} If the locale catalog cannot be loaded.
 */
export async function initialize() {
  const storedPreference = await getSyncedOption('locale');
  const preference =
    storedPreference === 'en' || storedPreference === 'sv' ? storedPreference : 'auto';
  const browserLocale = browser.i18n.getUILanguage().toLowerCase().split(/[-_]/)[0];
  activeLocale = preference === 'auto' ? (browserLocale === 'sv' ? 'sv' : 'en') : preference;
  const response = await fetch(browser.runtime.getURL(`_locales/${activeLocale}/messages.json`));

  if (!response.ok) {
    throw new Error(`Failed to load ${activeLocale} localization: HTTP ${response.status}`);
  }

  activeMessages = await response.json();
}

/**
 * Returns the locale currently used by the extension.
 * @returns {Locale}
 */
export function getLocale() {
  return activeLocale;
}

/**
 * @param {string} messageName
 * @param {string[]} [substitutions=[]]
 * @returns {string}
 */
export function getMessage(messageName, substitutions = []) {
  const message = activeMessages?.[messageName]?.message ?? browser.i18n.getMessage(messageName);
  if (!message) return messageName;

  return message.replace(/\$(\d+)/g, (placeholder, number) => {
    const value = substitutions[Number(number) - 1];
    return value === undefined ? placeholder : String(value);
  });
}

/**
 * Applies localized text and supported localized attributes to descendants of a root.
 * Localizes `data-i18n`, `data-i18n-aria-label`, `data-i18n-placeholder`, `data-i18n-title`,
 * and `data-i18n-tooltip` attributes.
 * @param {ParentNode} root - Root containing elements marked for localization.
 * @returns {void}
 */
export function localizeElements(root) {
  root.querySelectorAll('[data-i18n]').forEach((element) => {
    const messageName = element.getAttribute('data-i18n');
    if (messageName) {
      element.textContent = getMessage(messageName);
    }
  });

  const attributes = [
    ['data-i18n-aria-label', 'aria-label'],
    ['data-i18n-placeholder', 'placeholder'],
    ['data-i18n-title', 'title'],
    ['data-i18n-tooltip', 'data-tooltip'],
  ];

  for (const [sourceAttribute, targetAttribute] of attributes) {
    root.querySelectorAll(`[${sourceAttribute}]`).forEach((element) => {
      const messageName = element.getAttribute(sourceAttribute);
      if (messageName) {
        element.setAttribute(targetAttribute, getMessage(messageName));
      }
    });
  }
}

/**
 * Sets the document language and localizes its marked elements.
 * @param {Document} [root=document]
 * @returns {void}
 */
export function localizeDocument(root = document) {
  root.documentElement.lang = activeLocale;
  localizeElements(root);
}
