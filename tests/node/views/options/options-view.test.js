import assert from 'node:assert/strict';
import { options } from '../../../../src/api/index.js';
import { FakeElement } from '../../helpers/dom.js';
import { createEnvironment, fakeResponse, viewUrl } from '../../helpers/environment.js';
import { importFresh, tagged } from '../../helpers/support.js';

const test = tagged('options');
const COLOR_SCHEME_KEY = 'sitevision-utilities-color-scheme';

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
    colorScheme = null,
    respond = null,
  } = {}
) {
  const colorSchemes = new Map(colorScheme ? [[COLOR_SCHEME_KEY, colorScheme]] : []);
  const env = createEnvironment(t, {
    localSettings: { notifyOnCompletion: enabled },
    settings,
    url: viewUrl('views/options/options.html'),
    globals: {
      localStorage: {
        getItem: (key) => colorSchemes.get(key) ?? null,
        removeItem: (key) => colorSchemes.delete(key),
        setItem: (key, value) => colorSchemes.set(key, value),
      },
      HTMLAnchorElement: anchorElements ? FakeElement : class {},
    },
    window: { close() {} },
    respond: (request) =>
      respond?.(request) ??
      fakeResponse(request.url.pathname.endsWith('/themes.json') ? themes : []),
  });
  env.permissions.notificationGranted = granted;
  env.permissions.notificationRemoveResult = removeResult;
  if (otherOptions) {
    env.otherExtensionViews.push({ location: { pathname: env.window.location.pathname } });
  }
  env.colorSchemes = colorSchemes;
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
  assert.equal(env.$('#error').textContent, '');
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

test('the stored color scheme is selected and previewed when changed', async (t) => {
  const env = await openOptions(t, { colorScheme: 'dark' });
  const select = env.$('#color-scheme');
  const root = env.document.documentElement;
  assert.equal(select.value, 'dark');

  select.value = 'light';
  await select.emit('change');
  assert.equal(root.dataset.theme, 'light');

  const removed = t.mock.method(root, 'removeAttribute');
  select.value = 'auto';
  await select.emit('change');
  assert.deepEqual(removed.mock.calls[0].arguments, ['data-theme']);
});

test('an invalid stored color scheme falls back to auto', async (t) => {
  const env = await openOptions(t, { colorScheme: 'sepia' });
  assert.equal(env.$('#color-scheme').value, 'auto');
});

for (const { selected, stored } of [
  { selected: 'light', stored: 'light' },
  { selected: 'auto', stored: undefined },
]) {
  test(`saving the ${selected} color scheme updates local storage`, async (t) => {
    const env = await openOptions(t, { colorScheme: 'dark' });
    env.$('#color-scheme').value = selected;

    await env.$('#save').emit('click');

    assert.equal(env.colorSchemes.get(COLOR_SCHEME_KEY), stored);
  });
}

test('choosing a JSON theme applies it and opens the preview', async (t) => {
  const env = await openOptions(t);
  const dropdown = env.$('#theme-dropdown');

  dropdown.value = 'b.css';
  await dropdown.emit('change');
  assert.equal(new URL(env.$('#json-theme').href).pathname, '/resources/style/json-themes/b.css');
  assert.equal(env.$('#expandable').open, true);

  dropdown.value = '';
  await dropdown.emit('change');
  assert.equal(
    new URL(env.$('#json-theme').href).pathname,
    '/resources/style/json-themes/default.css'
  );
});

test('a theme list failure is reported without blocking saving', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const env = await openOptions(t, {
    respond: ({ url }) =>
      url.pathname.endsWith('/themes.json')
        ? fakeResponse('', { status: 500, statusText: 'Server Error' })
        : undefined,
  });

  assert.equal(
    env.$('#error').textContent,
    env.message('options_loadThemesFailed', '500', 'Server Error')
  );
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(env.$('#save').hasAttribute('disabled'), false);
});

test('a theme preview failure is reported when the preview is opened', async (t) => {
  const env = await openOptions(t, {
    respond: ({ url }) =>
      url.pathname.endsWith('/dummy.json')
        ? fakeResponse('', { status: 404, statusText: 'Not Found' })
        : undefined,
  });
  const expandable = env.$('#expandable');

  expandable.open = false;
  await expandable.emit('toggle');
  assert.equal(env.$('#error').textContent, '');

  expandable.open = true;
  await expandable.emit('toggle');
  assert.equal(
    env.$('#error').textContent,
    env.message('options_loadThemePreviewFailed', '404', 'Not Found')
  );
});

test('the theme preview is rendered once when first opened', async (t) => {
  const env = await openOptions(t, {
    respond: ({ url }) =>
      url.pathname.endsWith('/dummy.json') ? fakeResponse({ id: 1 }) : undefined,
  });
  const expandable = env.$('#expandable');
  const preview = env.$('.json-holder pre');
  const previewRequests = () =>
    env.requests.filter(({ url }) => url.pathname.endsWith('/dummy.json')).length;

  expandable.open = true;
  await expandable.emit('toggle');
  await expandable.emit('toggle');

  assert.equal(preview.hasChildNodes(), true);
  assert.equal(previewRequests(), 1);
  assert.equal(env.$('#error').textContent, '');
});
