import assert from 'node:assert/strict';
import { notifications } from '../../../src/api/index.js';
import { registerNotificationClicks } from '../../../src/background/modules/notificationClicks.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

test('notification clicks focus the originating tab and window after permission is granted', async (t) => {
  const env = createEnvironment(t, { localSettings: { notifyOnCompletion: true } });
  env.document.hasFocus = () => false;
  const notificationApi = env.browser.notifications;
  delete env.browser.notifications;
  registerNotificationClicks();
  env.browser.notifications = notificationApi;
  await env.emitPermissionAdded({ permissions: ['notifications'] });
  env.browser.tabs.getCurrent = async () => env.tab;

  env.window.history.replaceState(null, '', '/views/find-login/find-login.html?origin=first');
  env.setTab({ id: 101, windowId: 201, url: env.window.location.href });
  await notifications.notifyCompletion('Find login', 'Done');
  env.window.history.replaceState(null, '', '/views/re-index/re-index.html?origin=second');
  env.setTab({ id: 102, windowId: 202, url: env.window.location.href });
  await notifications.notifyCompletion('Reindex', 'Done');
  env.browser.windows.get = async (windowId) => ({
    id: windowId,
    state: windowId === 201 ? 'minimized' : 'normal',
  });

  await env.emitNotificationClick(env.createdNotifications[1].id);
  await env.emitNotificationClick(env.createdNotifications[0].id);
  assert.deepEqual(env.updatedTabs, [
    { tabId: 102, properties: { active: true } },
    { tabId: 101, properties: { active: true } },
  ]);
  assert.deepEqual(env.updatedWindows, [
    { windowId: 202, properties: { focused: true } },
    { windowId: 201, properties: { focused: true, state: 'normal' } },
  ]);

  await env.emitPermissionRemoved({ permissions: ['notifications'] });
  await env.emitPermissionAdded({ permissions: ['notifications'] });
  await env.emitNotificationClick(env.createdNotifications[1].id);
  assert.equal(env.updatedWindows.length, 3);
});

test('notification clicks do not focus a closed or navigated view', async (t) => {
  const env = createEnvironment(t, { localSettings: { notifyOnCompletion: true } });
  env.document.hasFocus = () => false;
  env.permissions.notificationGranted = true;
  registerNotificationClicks();
  await notifications.notifyCompletion('Title', 'Done');
  const id = env.createdNotifications[0].id;
  const warning = t.mock.method(console, 'warn', () => {});

  env.setTab({ id: 100, windowId: 200, url: 'https://other.test/' });
  await env.emitNotificationClick(id);
  env.closeTab(100);
  await env.emitNotificationClick(id);
  await env.emitNotificationClick('unrelated-notification');
  assert.equal(env.updatedTabs.length, 0);
  assert.equal(env.updatedWindows.length, 0);
  assert.equal(warning.mock.callCount(), 2);
});
