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
  let queue = Promise.resolve();
  /** @param {() => void | Promise<void>} task */
  function enqueue(task) {
    queue = queue.then(task).catch((error) => console.warn('Target watcher failed:', error));
  }

  /** @param {number} tabId */
  function getKey(tabId) {
    return `watchedTarget:${tabId}`;
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg.type === SET_ACTIVE_TARGET_MESSAGE) {
      enqueue(async () => {
        const target = { tabId: msg.tabId, origin: msg.origin };
        await browser.storage.session.set({ [getKey(msg.tabId)]: target });
      });
    }
  });

  // 1. Detect if the tab is completely closed
  browser.tabs.onRemoved.addListener((tabId) => {
    enqueue(async () => {
      const key = getKey(tabId);
      const stored = await browser.storage.session.get(key);
      if (!stored[key]) return;
      await browser.storage.session.remove(key);
      await browser.runtime.sendMessage({ type: TARGET_LOST_MESSAGE, tabId, reason: 'closed' });
    });
  });

  // 2. Detect if the tab reloads or navigates
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'loading') return;
    enqueue(async () => {
      const key = getKey(tabId);
      const stored = await browser.storage.session.get(key);
      /** @type {ActiveTarget | undefined} */
      const activeTarget = stored[key];
      if (!activeTarget) return;
      if (isSameOriginNavigation(tab.pendingUrl || tab.url, activeTarget.origin)) return;
      await browser.storage.session.remove(key);
      await browser.runtime.sendMessage({
        type: TARGET_LOST_MESSAGE,
        tabId,
        reason: 'cross-origin',
      });
    });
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
