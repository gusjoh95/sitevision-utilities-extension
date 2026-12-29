import { dom, errors, i18n, jsonRenderer, options, theme } from '../../api/index.js';

const COLOR_SCHEME_STORAGE_KEY = 'sitevision-utilities-color-scheme';

/**
 * @returns {'auto' | 'light' | 'dark'}
 */
function getColorScheme() {
  try {
    const colorScheme = localStorage.getItem(COLOR_SCHEME_STORAGE_KEY) ?? '';
    if (colorScheme === 'auto' || colorScheme === 'light' || colorScheme === 'dark') {
      return colorScheme;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

/**
 * @param {string} colorScheme
 */
function applyColorScheme(colorScheme) {
  if (colorScheme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
    return;
  }

  if (colorScheme === 'light' || colorScheme === 'dark') {
    document.documentElement.dataset.theme = colorScheme;
  }
}

/**
 * @param {string} colorScheme
 */
function saveColorScheme(colorScheme) {
  if (colorScheme === 'auto') {
    localStorage.removeItem(COLOR_SCHEME_STORAGE_KEY);
  } else if (colorScheme === 'light' || colorScheme === 'dark') {
    localStorage.setItem(COLOR_SCHEME_STORAGE_KEY, colorScheme);
  }
}

/**
 * Splits custom login paths on newlines and commas, and makes each path root-relative.
 * @param {string} value
 * @returns {string[]}
 */
function parseLoginPaths(value) {
  return value
    .split(/[\n,]+/)
    .map((path) => path.trim())
    .filter(Boolean)
    .map((path) => (path.startsWith('/') ? path : `/${path}`));
}

/** @returns {Promise<boolean>} */
function hasNotificationPermission() {
  return browser.permissions.contains({ permissions: ['notifications'] });
}

/**
 * Lists the bundled JSON themes, selecting the saved one.
 * @param {HTMLSelectElement} dropdown
 * @param {string} selectedTheme
 * @returns {Promise<void>}
 */
async function populateThemes(dropdown, selectedTheme) {
  const response = await fetch(browser.runtime.getURL('resources/style/json-themes/themes.json'));
  if (!response.ok) {
    throw new Error(
      i18n.getMessage('options_loadThemesFailed', [String(response.status), response.statusText])
    );
  }
  /** @type {{ file: string, name: string }[]} */
  const themes = await response.json();
  for (const theme of themes) {
    const option = document.createElement('option');
    option.value = theme.file;
    option.selected = theme.file === selectedTheme;
    option.textContent = theme.name;
    dropdown.appendChild(option);
  }
}

/**
 * Renders sample data in the theme preview the first time it is opened.
 * @param {HTMLPreElement} preview
 * @param {HTMLButtonElement} copyButtonTemplate
 * @returns {Promise<void>}
 */
async function loadThemePreview(preview, copyButtonTemplate) {
  if (preview.hasChildNodes()) return;
  const response = await fetch(browser.runtime.getURL('views/options/dummydata/dummy.json'));
  if (!response.ok) {
    throw new Error(
      i18n.getMessage('options_loadThemePreviewFailed', [
        String(response.status),
        response.statusText,
      ])
    );
  }
  preview.replaceChildren(jsonRenderer.highlight(await response.json()));
  jsonRenderer.addCopyButtons(preview, copyButtonTemplate);
}

function initReleaseNotesLink() {
  try {
    const releaseNotesLink = dom.getRequiredElement('#release-notes-link');
    const version = browser.runtime.getManifest().version;

    if (
      releaseNotesLink instanceof HTMLAnchorElement &&
      typeof version === 'string' &&
      version.length > 0
    ) {
      const changelogUrl = new URL(browser.runtime.getURL('views/changelog/changelog.html'));
      changelogUrl.searchParams.set('version', version);
      releaseNotesLink.href = changelogUrl.href;
      releaseNotesLink.textContent = version;
      releaseNotesLink.hidden = false;
      releaseNotesLink.addEventListener('click', (clickEvent) => {
        clickEvent.preventDefault();
        void browser.tabs.create({ url: changelogUrl.href }).catch((error) => {
          console.error('Failed to open the release notes:', error);
        });
      });
    }
  } catch (error) {
    console.warn('Failed to initialize release notes link:', error);
  }
}

await i18n.initialize();
i18n.localizeDocument();

async function initializeOptionsView() {
  /** @type {HTMLInputElement} */
  const useSyntaxHighlighting = dom.getRequiredElement('#use-syntax-highlighting');
  /** @type {HTMLInputElement} */
  const reloadOnChange = dom.getRequiredElement('#reload-on-change');
  /** @type {HTMLInputElement} */
  const notifyOnCompletion = dom.getRequiredElement('#notify-on-completion');
  /** @type {HTMLTextAreaElement} */
  const customLoginPaths = dom.getRequiredElement('#custom-login-paths');
  /** @type {HTMLPreElement} */
  const errorElem = dom.getRequiredElement('#error');
  /** @type {HTMLSelectElement} */
  const dropdown = dom.getRequiredElement('#theme-dropdown');
  /** @type {HTMLSelectElement} */
  const colorSchemeSelect = dom.getRequiredElement('#color-scheme');
  /** @type {HTMLSelectElement} */
  const localeDropdown = dom.getRequiredElement('#locale-select');
  /** @type {HTMLDetailsElement} */
  const expandable = dom.getRequiredElement('#expandable');
  /** @type {HTMLButtonElement} */
  const saveBtn = dom.getRequiredElement('#save');
  /** @type {HTMLButtonElement} */
  const copyButtonTemplate = dom.getRequiredElement('#json-id-copy-template');
  /** @type {HTMLPreElement} */
  const preview = dom.getRequiredElement('.json-holder pre');
  let permissionRevision = 0;
  let notificationsEnabledAtOpen = false;

  /** @param {chrome.permissions.Permissions} removed */
  function handlePermissionRemoved(removed) {
    if (!removed.permissions?.includes('notifications')) return;
    permissionRevision++;
    const wasEnabled = notifyOnCompletion.checked;
    notifyOnCompletion.checked = false;
    if (wasEnabled) errorElem.textContent = i18n.getMessage('options_notificationPermissionLost');
    void options.setLocalOptions({ notifyOnCompletion: false }).catch((error) => {
      errorElem.textContent = errors.messageOf(error);
    });
  }
  browser.permissions.onRemoved.addListener(handlePermissionRemoved);
  window.addEventListener(
    'pagehide',
    () => browser.permissions.onRemoved.removeListener(handlePermissionRemoved),
    { once: true }
  );

  function hasOtherOptionsView() {
    return browser.extension
      .getViews()
      .some((view) => view !== window && view.location.pathname === window.location.pathname);
  }

  async function removeNotificationPermission() {
    const removed = await browser.permissions.remove({ permissions: ['notifications'] });
    if (!removed) {
      throw new Error(i18n.getMessage('options_notificationPermissionRemoveFailed'));
    }
  }

  /**
   * Shows the saved notification preference only while its permission is still granted, and
   * removes a permission left behind by an unsaved change when no other options view needs it.
   */
  async function loadNotificationOption() {
    try {
      const localOpts = await options.getLocalOptions();
      const revision = permissionRevision;
      const hasPermission = await hasNotificationPermission();
      notifyOnCompletion.checked =
        localOpts.notifyOnCompletion && hasPermission && revision === permissionRevision;
      notificationsEnabledAtOpen = notifyOnCompletion.checked;
      if (localOpts.notifyOnCompletion && !notifyOnCompletion.checked) {
        await options.setLocalOptions({ notifyOnCompletion: false });
        errorElem.textContent = i18n.getMessage('options_notificationPermissionLost');
      }
      if (
        !localOpts.notifyOnCompletion &&
        hasPermission &&
        !(await options.getLocalOption('notifyOnCompletion')) &&
        !hasOtherOptionsView()
      ) {
        await removeNotificationPermission();
      }
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    }
    notifyOnCompletion.disabled = false;
  }

  async function requestNotificationPermission() {
    if (!notifyOnCompletion.checked) return;
    notifyOnCompletion.checked = false;
    notifyOnCompletion.disabled = true;
    saveBtn.disabled = true;
    try {
      const granted = await browser.permissions.request({ permissions: ['notifications'] });
      notifyOnCompletion.checked = granted && (await hasNotificationPermission());
      errorElem.textContent = notifyOnCompletion.checked
        ? ''
        : i18n.getMessage('options_notificationPermissionDenied');
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    } finally {
      notifyOnCompletion.disabled = false;
      saveBtn.disabled = false;
    }
  }

  /**
   * Prepares the notification preference for saving. Disabling it removes the permission unless
   * another options view may still need it for an unsaved change.
   * @returns {Promise<boolean>} False when the enabled preference lost its permission.
   */
  async function prepareNotificationOption() {
    if (notifyOnCompletion.checked && !(await hasNotificationPermission())) {
      notifyOnCompletion.checked = false;
      await options.setLocalOptions({ notifyOnCompletion: false });
      errorElem.textContent = i18n.getMessage('options_notificationPermissionLost');
      return false;
    }
    if (!notifyOnCompletion.checked) {
      const wasEnabled = await options.getLocalOption('notifyOnCompletion');
      await options.setLocalOptions({ notifyOnCompletion: false });
      if (
        (await hasNotificationPermission()) &&
        (wasEnabled || notificationsEnabledAtOpen || !hasOtherOptionsView())
      ) {
        await removeNotificationPermission();
      }
    }
    return true;
  }

  async function handleSave() {
    const notificationControlWasDisabled = notifyOnCompletion.disabled;
    try {
      saveBtn.setAttribute('disabled', '');
      notifyOnCompletion.disabled = true;
      if (!(await prepareNotificationOption())) return;

      const toStore = {
        customLoginPaths: parseLoginPaths(customLoginPaths.value),
        useSyntaxHighlighting: Boolean(useSyntaxHighlighting?.checked),
        reloadOnChange: Boolean(reloadOnChange?.checked),
        jsonTheme: String(dropdown.value),
        locale: localeDropdown.value,
      };
      if (await options.setSyncedOptions(toStore)) {
        await options.setLocalOptions({ notifyOnCompletion: notifyOnCompletion.checked });
        saveColorScheme(colorSchemeSelect.value);
        window.close();
      }
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    } finally {
      saveBtn.removeAttribute('disabled');
      notifyOnCompletion.disabled = notificationControlWasDisabled;
    }
  }

  colorSchemeSelect.value = getColorScheme();
  colorSchemeSelect.addEventListener('change', () => {
    applyColorScheme(colorSchemeSelect.value);
  });

  preview.addEventListener('click', jsonRenderer.handleCopyClick);

  /** @type {HTMLLinkElement} */
  const themeLink = dom.getRequiredElement('#json-theme');
  theme.assignJsonTheme(themeLink);

  try {
    const opts = await options.getSyncedOptions();
    useSyntaxHighlighting.checked = Boolean(opts.useSyntaxHighlighting);
    reloadOnChange.checked = Boolean(opts.reloadOnChange);
    customLoginPaths.value = opts.customLoginPaths.join('\n');
    localeDropdown.value = opts.locale;

    await loadNotificationOption();

    try {
      await populateThemes(dropdown, opts?.jsonTheme || '');
    } catch (error) {
      console.error('Failed to load themes', error);
      errorElem.textContent = errors.messageOf(error);
    }
    dropdown.addEventListener('change', () => {
      const selectedTheme = dropdown.value || 'default.css';
      themeLink.href = browser.runtime.getURL(`resources/style/json-themes/${selectedTheme}`);
      expandable.open = true;
    });

    saveBtn.removeAttribute('disabled');
  } catch (error) {
    errorElem.textContent = errors.messageOf(error);
  }

  notifyOnCompletion.addEventListener('change', requestNotificationPermission);
  saveBtn.addEventListener('click', handleSave);
  expandable.addEventListener('toggle', async () => {
    if (!expandable.open) return;
    try {
      await loadThemePreview(preview, copyButtonTemplate);
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    }
  });

  initReleaseNotesLink();
}

await initializeOptionsView();
