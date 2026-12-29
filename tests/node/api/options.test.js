import assert from 'node:assert/strict';
import { notifications, options } from '../../../src/api/index.js';
import { registerNotificationClicks } from '../../../src/background/modules/notificationClicks.js';
import { FakeElement } from '../helpers/dom.js';
import { createEnvironment, fakeResponse, viewUrl } from '../helpers/environment.js';
import { deferred, importFresh, tagged, waitFor } from '../helpers/support.js';

const test = tagged('api');

test('synced and local options use separate storage areas', async (t) => {
  const env = createEnvironment(t);

  await options.setSyncedOptions({ reloadOnChange: false });
  await options.setLocalOptions({ propertiesWordWrap: true });

  assert.equal((await env.browser.storage.sync.get(null)).reloadOnChange, false);
  assert.equal(
    Object.hasOwn(await env.browser.storage.sync.get(null), 'propertiesWordWrap'),
    false
  );
  assert.equal((await env.browser.storage.local.get(null)).propertiesWordWrap, true);
  assert.equal(await options.getSyncedOption('reloadOnChange'), false);
  assert.equal(await options.getLocalOption('propertiesWordWrap'), true);
});

test('option setters reject keys belonging to the other storage area', async (t) => {
  createEnvironment(t);

  await assert.rejects(
    options.setSyncedOptions({ propertiesWordWrap: true }),
    /Invalid synced option key/
  );
  await assert.rejects(
    options.setLocalOptions({ reloadOnChange: false }),
    /Invalid local option key/
  );
});

test('option setters reject values with invalid types or values', async (t) => {
  const env = createEnvironment(t);

  await assert.rejects(
    options.setSyncedOptions({ reloadOnChange: 'false' }),
    /Invalid synced option value/
  );
  await assert.rejects(options.setSyncedOptions({ locale: 'fr' }), /Invalid synced option value/);
  await assert.rejects(
    options.setSyncedOptions({ customLoginPaths: ['/login', false] }),
    /Invalid synced option value/
  );
  await assert.rejects(
    options.setLocalOptions({ notifyOnCompletion: 'false' }),
    /Invalid local option value/
  );

  await options.setSyncedOptions({ locale: 'sv', customLoginPaths: ['/login'] });
  assert.deepEqual(await env.browser.storage.sync.get(null), {
    locale: 'sv',
    customLoginPaths: ['/login'],
  });
});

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

async function openOptions(
  t,
  {
    enabled = false,
    granted = false,
    otherOptions = false,
    removeResult = true,
    settings = {},
    themes = [],
    anchorElements = false,
  } = {}
) {
  const env = createEnvironment(t, {
    localSettings: { notifyOnCompletion: enabled },
    settings,
    url: viewUrl('views/options/options.html'),
    globals: {
      localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
      HTMLAnchorElement: anchorElements ? FakeElement : class {},
    },
    window: { close() {} },
    respond: ({ url }) => fakeResponse(url.pathname.endsWith('/themes.json') ? themes : []),
  });
  env.permissions.notificationGranted = granted;
  env.permissions.notificationRemoveResult = removeResult;
  if (otherOptions) {
    env.otherExtensionViews.push({ location: { pathname: env.window.location.pathname } });
  }
  await importFresh('views/options/options.js');
  return env;
}

test('notification option requires permission and saves its local preference', async (t) => {
  const env = await openOptions(t);
  const checkbox = env.$('#notify-on-completion');
  env.permissions.notificationRequestResult = false;
  checkbox.checked = true;
  await checkbox.emit('change');
  assert.equal(checkbox.checked, false);
  assert.equal(env.$('#error').textContent, env.message('options_notificationPermissionDenied'));

  env.permissions.notificationRequestResult = true;
  checkbox.checked = true;
  await checkbox.emit('change');
  assert.equal(checkbox.checked, true);
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  await env.$('#save').emit('click');
  assert.equal(await options.getLocalOption('notifyOnCompletion'), true);

  await env.emitPermissionRemoved({ permissions: ['notifications'] });
  assert.equal(checkbox.checked, false);
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  assert.equal(env.$('#error').textContent, env.message('options_notificationPermissionLost'));
});

test('a saved notification preference is cleared if permission is missing', async (t) => {
  const env = await openOptions(t, { enabled: true });
  assert.equal(env.$('#notify-on-completion').checked, false);
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
});

test('saving rejects a notification preference when permission was lost', async (t) => {
  const env = await openOptions(t, { enabled: true, granted: true });
  assert.equal(env.$('#notify-on-completion').checked, true);
  env.permissions.notificationGranted = false;
  await env.$('#save').emit('click');
  assert.equal(env.$('#notify-on-completion').checked, false);
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  assert.equal(env.$('#error').textContent, env.message('options_notificationPermissionLost'));
});

test('saving disabled notifications removes permission without reporting it as unexpected', async (t) => {
  const env = await openOptions(t, { enabled: true, granted: true });
  const checkbox = env.$('#notify-on-completion');
  checkbox.checked = false;
  await checkbox.emit('change');
  assert.equal(env.permissions.notificationGranted, true);

  await env.$('#save').emit('click');
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  assert.equal(env.permissions.notificationGranted, false);
  assert.deepEqual(env.removedPermissions, [{ permissions: ['notifications'] }]);
  assert.notEqual(env.$('#error').textContent, env.message('options_notificationPermissionLost'));
});

test('opening options removes permission left by an unsaved notification change', async (t) => {
  const env = await openOptions(t, { enabled: false, granted: true });
  assert.equal(env.$('#notify-on-completion').checked, false);
  assert.equal(env.permissions.notificationGranted, false);
  assert.deepEqual(env.removedPermissions, [{ permissions: ['notifications'] }]);
  assert.equal(env.$('#error').textContent, '');
});

test('cleanup does not revoke a permission while another options view is open', async (t) => {
  const env = await openOptions(t, { granted: true, otherOptions: true });
  assert.equal(env.permissions.notificationGranted, true);
  assert.equal(env.removedPermissions.length, 0);
  await env.$('#save').emit('click');
  assert.equal(env.permissions.notificationGranted, true);
  assert.equal(env.removedPermissions.length, 0);
});

test('explicitly disabling saved notifications removes permission even with another options view open', async (t) => {
  const env = await openOptions(t, { enabled: true, granted: true, otherOptions: true });
  env.$('#notify-on-completion').checked = false;
  await env.$('#save').emit('click');
  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  assert.equal(env.permissions.notificationGranted, false);
});

test('opening options reports a failed cleanup and keeps the control available', async (t) => {
  const env = await openOptions(t, { granted: true, removeResult: false });
  assert.equal(env.$('#notify-on-completion').checked, false);
  assert.equal(env.$('#notify-on-completion').disabled, false);
  assert.equal(env.permissions.notificationGranted, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('options_notificationPermissionRemoveFailed')
  );
});

test('permission removal failure leaves notifications disabled and reports the error', async (t) => {
  const env = await openOptions(t, { enabled: true, granted: true, otherOptions: true });
  let closed = false;
  env.window.close = () => {
    closed = true;
  };
  env.permissions.notificationRemoveResult = false;
  env.$('#notify-on-completion').checked = false;
  await env.$('#save').emit('click');

  assert.equal(await options.getLocalOption('notifyOnCompletion'), false);
  assert.equal(env.permissions.notificationGranted, true);
  assert.equal(
    env.$('#error').textContent,
    env.message('options_notificationPermissionRemoveFailed')
  );
  assert.equal(closed, false);

  env.permissions.notificationRemoveResult = true;
  await env.$('#save').emit('click');
  assert.equal(env.permissions.notificationGranted, false);
  assert.equal(closed, true);
});

test('saving normalizes custom login paths and stores the synced options', async (t) => {
  const env = await openOptions(t);
  env.$('#custom-login-paths').value = ' login, /admin\n\n  sv/login ,';
  env.$('#use-syntax-highlighting').checked = true;
  env.$('#reload-on-change').checked = false;
  await env.$('#save').emit('click');

  const saved = await options.getSyncedOptions();
  assert.deepEqual(saved.customLoginPaths, ['/login', '/admin', '/sv/login']);
  assert.equal(saved.useSyntaxHighlighting, true);
  assert.equal(saved.reloadOnChange, false);
});

test('JSON themes are listed with the saved theme selected', async (t) => {
  const env = await openOptions(t, {
    settings: { jsonTheme: 'b.css' },
    themes: [
      { file: 'a.css', name: 'A' },
      { file: 'b.css', name: 'B' },
    ],
  });
  assert.deepEqual(
    env
      .$('#theme-dropdown')
      .children.map((option) => [option.value, option.textContent, option.selected]),
    [
      ['a.css', 'A', false],
      ['b.css', 'B', true],
    ]
  );
  assert.equal(env.$('#save').hasAttribute('disabled'), false);
});

test('the release notes link opens the changelog for the installed version', async (t) => {
  const env = await openOptions(t, { anchorElements: true });
  const link = env.$('#release-notes-link');
  const version = env.browser.runtime.getManifest().version;
  assert.equal(link.hidden, false);
  assert.equal(link.textContent, version);
  assert.equal(new URL(link.href).pathname, '/views/changelog/changelog.html');
  assert.equal(new URL(link.href).searchParams.get('version'), version);

  const event = await link.emit('click');
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(env.createdTabs, [{ url: link.href }]);
});
