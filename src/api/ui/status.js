import * as dom from './dom.js';
import * as i18n from '../extension/i18n.js';

/** @typedef {'idle' | 'running' | 'success' | 'warn' | 'error'} StatusState */

function updateSummarySeparator() {
  const summaryText = /** @type {HTMLElement | null} */ (document.querySelector('#summary-text'));
  if (!summaryText) return;

  const summaryDetails = document.querySelector('#summary-details');
  const summaryLink = /** @type {HTMLElement | null} */ (document.querySelector('#summary-link'));
  const hasFollowingContent =
    Boolean(summaryDetails?.textContent) || Boolean(summaryLink && !summaryLink.hidden);

  if (hasFollowingContent) summaryText.dataset.hasFollowingContent = '';
  else delete summaryText.dataset.hasFollowingContent;
}

/**
 * Sets the status badge and short message of a view using the `#status-wrapper` markup.
 * A new status starts fresh, so the details and link rows below it are cleared.
 *
 * @param {StatusState} state - Status state, shown as a badge.
 * @param {string} message - Short summary message to display.
 * @returns {void}
 */
export function setStatus(state, message) {
  const summaryText = dom.getRequiredElement('#summary-text');
  const badge = dom.getRequiredElement('#status-wrapper .badge');

  clearDetails();
  summaryText.textContent = message;
  badge.className = `badge badge-${state}`;
  badge.textContent = i18n.getMessage(`common_status${state[0].toUpperCase()}${state.slice(1)}`);
}

/**
 * Shows longer details, such as counts, on a row below the message. Does nothing in views
 * without a `#summary-details` element.
 *
 * @param {string} details
 * @returns {void}
 */
export function setDetails(details) {
  const summaryDetails = document.querySelector('#summary-details');
  if (summaryDetails) summaryDetails.textContent = details;
  updateSummarySeparator();
}

/**
 * Shows a link on a row below the message. An empty URL hides it. Does nothing in views
 * without a `#summary-link` element.
 *
 * @param {string} url
 * @returns {void}
 */
export function setLink(url) {
  const summaryLink = /** @type {HTMLElement | null} */ (document.querySelector('#summary-link'));
  if (summaryLink) {
    summaryLink.dataset.url = url;
    summaryLink.textContent = url;
    summaryLink.hidden = !url;
  }
  updateSummarySeparator();
}

/**
 * Clears the details and link rows, keeping the badge and message.
 *
 * @returns {void}
 */
export function clearDetails() {
  setDetails('');
  setLink('');
}
