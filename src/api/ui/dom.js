/**
 * Retrieves a required HTML element from the DOM and casts it to the expected type.
 * @template {HTMLElement} T
 * @param {string} selector - CSS selector for the target element.
 * @returns {T}
 * @throws {Error} If the element is not found in the DOM.
 */
export function getRequiredElement(selector) {
  const element = document.querySelector(selector);
  if (!element) {
    throw new Error(`Required element not found: ${selector}`);
  }
  return /** @type {T} */ (element);
}

/**
 * Scrolls to the element named by a URL hash. Use after rendering content that loads after the
 * page, which the browser cannot scroll to itself. A malformed hash is ignored.
 * @param {string} hash - A URL hash such as `#section-id`.
 */
export function scrollToHash(hash) {
  if (!hash) return;
  let id;
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    return;
  }
  document.getElementById(id)?.scrollIntoView();
}

/**
 * @typedef {Object} MatchOptions
 * @property {string} [selector='*'] - CSS selector to target specific elements (e.g., 'script', 'meta').
 * @property {RegExp | string} [pattern] - The regex pattern to match against element content.
 */

/**
 * Tests HTML content against a CSS selector and a regular expression pattern.
 * @param {string} html - The raw HTML string to parse and check.
 * @param {MatchOptions} [options={}] - Matching configuration options.
 * @returns {boolean} True if the HTML yields matching content, otherwise false.
 */
export function matchDOM(html, { selector = '*', pattern = '' } = {}) {
  if (!html) {
    return false;
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const elements = doc.querySelectorAll(selector);

  const patternSource = pattern instanceof RegExp ? pattern.source : pattern;
  const patternFlags = pattern instanceof RegExp ? pattern.flags : 'i';
  const regex = new RegExp(patternSource, patternFlags);

  for (const el of elements) {
    const targetText = el.textContent || el.getAttribute('content') || '';
    if (regex.test(targetText)) {
      return true;
    }
  }

  return false;
}
