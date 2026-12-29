import assert from 'node:assert/strict';
import { notifications, options } from '../../../src/api/index.js';
import { createEnvironment } from '../helpers/environment.js';
import { deferred, tagged, waitFor } from '../helpers/support.js';

const test = tagged('api');

test('completion notifications require an enabled setting, permission and an unfocused view', async (t) => {
  const env = createEnvironment(t);
  env.document.hasFocus = () => false;

  await notifications.notifyCompletion('Title', 'Done');
  await options.setLocalOptions({ notifyOnCompletion: true });
  await notifications.notifyCompletion('Title', 'Done');
  assert.equal(env.createdNotifications.length, 0);

  env.permissions.notificationGranted = true;
  env.document.hasFocus = () => true;
  await notifications.notifyCompletion('Title', 'Done');
  assert.equal(env.createdNotifications.length, 0);

  env.document.hasFocus = () => false;
  await notifications.notifyCompletion('Title', 'Done');
  assert.equal(env.createdNotifications.length, 1);
  assert.equal(env.createdNotifications[0].message, 'Done');

  await env.emitPermissionRemoved({ permissions: ['notifications'] });
  await notifications.notifyCompletion('Title', 'Done');
  assert.equal(env.createdNotifications.length, 1);
});

test('a view regaining focus while permission is checked is not notified', async (t) => {
  const env = createEnvironment(t, { localSettings: { notifyOnCompletion: true } });
  const permissionCheck = deferred();
  let checking = false;
  env.document.hasFocus = () => false;
  env.browser.permissions.contains = () => {
    checking = true;
    return permissionCheck.promise;
  };
  const notification = notifications.notifyCompletion('Title', 'Done');
  await waitFor(() => checking);
  env.document.hasFocus = () => true;
  permissionCheck.resolve(true);
  await notification;
  assert.equal(env.createdNotifications.length, 0);
});
