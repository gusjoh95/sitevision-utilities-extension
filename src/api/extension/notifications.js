import { getLocalOption } from './options.js';

/**
 * @param {string} notificationId
 * @returns {{ tabId: number, path: string } | null}
 */
export function getCompletionTarget(notificationId) {
  const match = /^completion:(\d+):([^:]+):[a-f\d-]+$/i.exec(notificationId);
  if (!match) return null;

  const tabId = Number(match[1]);
  if (!Number.isSafeInteger(tabId) || tabId <= 0) return null;

  try {
    const path = decodeURIComponent(match[2]);
    return path.startsWith('/views/') ? { tabId, path } : null;
  } catch {
    return null;
  }
}

/**
 * Displays a completion notification only while the view is out of focus.
 * The operation's own status remains authoritative if notification delivery fails.
 *
 * @param {string} title
 * @param {string} message
 * @returns {Promise<void>}
 */
export async function notifyCompletion(title, message) {
  if (document.hasFocus()) return;

  try {
    if (!(await getLocalOption('notifyOnCompletion'))) return;
    if (!(await browser.permissions.contains({ permissions: ['notifications'] }))) return;
    const tab = await browser.tabs.getCurrent();
    if (!tab?.id || !window.location.pathname.startsWith('/views/')) {
      throw new Error('Unable to identify the notification view.');
    }
    if (document.hasFocus()) return;
    const notificationId = `completion:${tab.id}:${encodeURIComponent(window.location.pathname)}:${crypto.randomUUID()}`;
    await browser.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: browser.runtime.getURL('resources/icons/128.png'),
      title,
      message,
    });
  } catch (error) {
    console.error('Failed to display completion notification:', error);
  }
}
