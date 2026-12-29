import { SET_ACTIVE_TARGET_MESSAGE, TARGET_LOST_MESSAGE } from '../messages.js';

/**
 * @typedef {Object} ActiveTarget
 * @property {number} tabId - Target browser tab identifier.
 * @property {string} origin - Expected baseline origin.
 */

/**
 * Attaches background watchers to track active target tab closure or cross-origin navigation.
 *
 * @returns {void}
 */
export function registerTabWatchers() {
  /** @type {Map<number, ActiveTarget>} */
  const activeTargets = new Map();

  browser.runtime.onMessage.addListener((msg) => {
    if (msg.type === SET_ACTIVE_TARGET_MESSAGE) {
      activeTargets.set(msg.tabId, { tabId: msg.tabId, origin: msg.origin });
    }
  });

  /**
   * Stops watching a target and tells its views that the target is gone.
   * @param {number} tabId
   * @param {'closed' | 'cross-origin'} reason
   */
  function releaseTarget(tabId, reason) {
    void browser.runtime
      .sendMessage({ type: TARGET_LOST_MESSAGE, tabId, reason })
      .catch((error) => {
        console.warn('Failed to notify a view about target access loss:', error);
      });
    activeTargets.delete(tabId);
  }

  // 1. Detect if the tab is completely closed
  browser.tabs.onRemoved.addListener((tabId) => {
    if (activeTargets.has(tabId)) {
      releaseTarget(tabId, 'closed');
    }
  });

  // 2. Detect if the tab reloads or navigates
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // Skip immediately if it's the wrong tab or not in loading state
    const activeTarget = activeTargets.get(tabId);
    if (!activeTarget) return;
    if (changeInfo.status !== 'loading') return;

    // tab.pendingUrl is available during navigation, tab.url is the current address
    if (!isSameOriginNavigation(tab.pendingUrl || tab.url, activeTarget.origin)) {
      releaseTarget(tabId, 'cross-origin');
    }
  });
}

/**
 * Checks whether a loading tab still shows the target origin.
 * @param {string | undefined} currentUrl
 * @param {string} expectedOrigin
 * @returns {boolean}
 */
function isSameOriginNavigation(currentUrl, expectedOrigin) {
  // If Chrome hides the URL, the activeTab permission was lost (likely cross-origin)
  if (!currentUrl) {
    console.warn('ActiveTab permission lost! browser hid the URL. Likely cross-origin redirect.');
    return false;
  }

  let currentOrigin;
  try {
    currentOrigin = new URL(currentUrl).origin;
  } catch {
    // If the URL cannot be parsed (e.g., chrome:// or about:blank)
    return false;
  }

  // If the URL is visible but the origin differs from the starting point
  if (currentOrigin !== expectedOrigin) {
    console.warn(`Origin changed! Started at ${expectedOrigin} but navigated to ${currentOrigin}`);
    return false;
  }
  return true;
}
