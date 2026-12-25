import { notifications } from '../../api/index.js';

/**
 * Registers notification click handling, including when optional permission is granted later.
 *
 * @returns {void}
 */
export function registerNotificationClicks() {
  /** @type {typeof browser.notifications.onClicked | null} */
  let clickEvent = null;

  /** @param {string} notificationId */
  async function handleClick(notificationId) {
    const target = notifications.getCompletionTarget(notificationId);
    if (!target) return;

    try {
      const tab = await browser.tabs.get(target.tabId);
      const currentUrl = tab.pendingUrl || tab.url;
      const expectedUrl = browser.runtime.getURL(target.path.slice(1));
      if (!currentUrl || currentUrl.split(/[?#]/, 1)[0] !== expectedUrl) {
        console.warn('The notification view is no longer available.');
        return;
      }

      await browser.tabs.update(target.tabId, { active: true });
      const targetWindow = await browser.windows.get(tab.windowId);
      await browser.windows.update(tab.windowId, {
        focused: true,
        ...(targetWindow.state === 'minimized' ? { state: 'normal' } : {}),
      });
    } catch (error) {
      console.warn('Could not open the notification view:', error);
    }
  }

  function registerClickListener() {
    if (clickEvent || !browser.notifications?.onClicked) return;
    clickEvent = browser.notifications.onClicked;
    clickEvent.addListener(handleClick);
  }

  browser.permissions.onAdded.addListener((added) => {
    if (added.permissions?.includes('notifications')) registerClickListener();
  });
  browser.permissions.onRemoved.addListener((removed) => {
    if (!removed.permissions?.includes('notifications') || !clickEvent) return;
    clickEvent.removeListener(handleClick);
    clickEvent = null;
  });
  registerClickListener();
}
