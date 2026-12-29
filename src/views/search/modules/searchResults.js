import { dom, errors, i18n, sitevisionRest } from '../../../api/index.js';

/**
 * Caches search result elements and returns the view's result and status helpers.
 * @returns {{
 *   spinnerElement: HTMLElement,
 *   copyButton: HTMLButtonElement,
 *   clearError: () => void,
 *   showPending: () => void,
 *   restoreStatus: () => void,
 *   showError: (error: unknown, options?: { preserveStatus?: boolean }) => void,
 *   showTargetLost: (message: string) => void,
 *   showResults: (result: unknown[], options: { limit: number, elapsedMs: number }) => void,
 *   setBadge: (state: 'current' | 'stale' | 'searching' | 'unsent' | null) => void,
 *   clearCopyError: () => void,
 *   showCopyError: (error: unknown) => void,
 *   copyResults: () => Promise<void>
 * }}
 */
export function initSearchResults() {
  const errorElement = dom.getRequiredElement('#error');
  const resultStatusElement = dom.getRequiredElement('#search-result-status');
  const badgeElement = dom.getRequiredElement('#search-result-badge');
  const statusElement = dom.getRequiredElement('#search-status');
  const copyErrorElement = dom.getRequiredElement('#search-copy-error');
  /** @type {HTMLButtonElement} */
  const copyButton = dom.getRequiredElement('#search-copy-results');
  const resultsElement = dom.getRequiredElement('#search-results');
  const spinnerElement = dom.getRequiredElement('#spinner');
  let serializedResults = '';
  let previousStatus = '';

  function clearError() {
    errorElement.textContent = '';
  }

  function showPending() {
    errorElement.textContent = '';
    previousStatus = statusElement.textContent ?? '';
    statusElement.textContent = '';
  }

  function restoreStatus() {
    statusElement.textContent = previousStatus;
  }

  /** @param {'current' | 'stale' | 'searching' | 'unsent' | null} state */
  function setBadge(state) {
    resultStatusElement.hidden = state === null;
    if (!state) return;
    const styles = { current: 'success', stale: 'warn', searching: 'running', unsent: 'warn' };
    const messages = {
      current: 'search_badgeCurrent',
      stale: 'search_badgeStale',
      searching: 'search_badgeSearching',
      unsent: 'search_badgeUnsent',
    };
    badgeElement.className = `badge badge-${styles[state]}`;
    badgeElement.textContent = i18n.getMessage(messages[state]);
  }

  /**
   * @param {unknown} error
   * @param {{ preserveStatus?: boolean }} [options]
   */
  function showError(error, { preserveStatus = false } = {}) {
    let message = errors.messageOf(error);
    if (error instanceof sitevisionRest.RestApiError) {
      let messageKey = '';
      if (error.status === 400) messageKey = 'search_badRequest';
      if (error.status === 401 || error.status === 403) messageKey = 'search_accessDenied';
      if (error.status === 404) messageKey = 'search_notFound';
      if (messageKey) message = `${i18n.getMessage(messageKey)} (HTTP ${error.status})`;
    }
    if (!preserveStatus) statusElement.textContent = '';
    errorElement.textContent = i18n.getMessage('common_errorPrefix', [message]);
  }

  /** @param {string} message */
  function showTargetLost(message) {
    statusElement.textContent = '';
    errorElement.textContent = i18n.getMessage('common_warningPrefix', [message]);
  }

  /**
   * @param {unknown[]} result
   * @param {{ limit: number, elapsedMs: number }} options
   */
  function showResults(result, { limit, elapsedMs }) {
    serializedResults = JSON.stringify(result, null, 2);
    resultsElement.textContent = serializedResults;
    copyButton.disabled = false;
    const messageKey = result.length >= limit ? 'search_resultsAtLimit' : 'search_results';
    statusElement.textContent = i18n.getMessage(messageKey, [
      String(result.length),
      String(Math.round(elapsedMs)),
    ]);
  }

  function clearCopyError() {
    copyErrorElement.textContent = '';
  }

  /** @param {unknown} error */
  function showCopyError(error) {
    copyErrorElement.textContent = i18n.getMessage('common_errorPrefix', [errors.messageOf(error)]);
  }

  async function copyResults() {
    await navigator.clipboard.writeText(serializedResults);
  }

  copyButton.disabled = true;
  return {
    spinnerElement,
    copyButton,
    clearError,
    showPending,
    restoreStatus,
    showError,
    showTargetLost,
    showResults,
    setBadge,
    clearCopyError,
    showCopyError,
    copyResults,
  };
}
