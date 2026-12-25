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

    try {
      const localOpts = await options.getLocalOptions();
      const revision = permissionRevision;
      const hasNotificationPermission = await browser.permissions.contains({
        permissions: ['notifications'],
      });
      notifyOnCompletion.checked =
        localOpts.notifyOnCompletion &&
        hasNotificationPermission &&
        revision === permissionRevision;
      notificationsEnabledAtOpen = notifyOnCompletion.checked;
      if (localOpts.notifyOnCompletion && !notifyOnCompletion.checked) {
        await options.setLocalOptions({ notifyOnCompletion: false });
        errorElem.textContent = i18n.getMessage('options_notificationPermissionLost');
      }
      if (
        !localOpts.notifyOnCompletion &&
        hasNotificationPermission &&
        !(await options.getLocalOption('notifyOnCompletion')) &&
        !hasOtherOptionsView()
      ) {
        await removeNotificationPermission();
      }
      notifyOnCompletion.disabled = false;
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
      notifyOnCompletion.disabled = false;
    }

    const jsonTheme = opts?.jsonTheme || '';
    try {
      const jsonUrl = browser.runtime.getURL('resources/style/json-themes/themes.json');
      const response = await fetch(jsonUrl);
      if (!response.ok) {
        throw new Error(
          i18n.getMessage('options_loadThemesFailed', [
            String(response.status),
            response.statusText,
          ])
        );
      }
      /** @type {{ file: string, name: string }[]} */
      const themes = await response.json();

      /**
       * @param {{ file: string, name: string }} theme
       */
      const renderTheme = (theme) => {
        const option = document.createElement('option');
        option.value = theme.file;
        option.selected = theme.file === jsonTheme;
        option.textContent = theme.name;
        dropdown.appendChild(option);
      };

      themes.forEach(renderTheme);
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

  notifyOnCompletion.addEventListener('change', async () => {
    if (!notifyOnCompletion.checked) return;
    notifyOnCompletion.checked = false;
    notifyOnCompletion.disabled = true;
    saveBtn.disabled = true;
    try {
      const granted = await browser.permissions.request({ permissions: ['notifications'] });
      notifyOnCompletion.checked =
        granted && (await browser.permissions.contains({ permissions: ['notifications'] }));
      if (!notifyOnCompletion.checked) {
        errorElem.textContent = i18n.getMessage('options_notificationPermissionDenied');
      } else {
        errorElem.textContent = '';
      }
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    } finally {
      notifyOnCompletion.disabled = false;
      saveBtn.disabled = false;
    }
  });

  async function handleSave() {
    const notificationControlWasDisabled = notifyOnCompletion.disabled;
    try {
      saveBtn.setAttribute('disabled', '');
      notifyOnCompletion.disabled = true;
      if (
        notifyOnCompletion.checked &&
        !(await browser.permissions.contains({ permissions: ['notifications'] }))
      ) {
        notifyOnCompletion.checked = false;
        await options.setLocalOptions({ notifyOnCompletion: false });
        errorElem.textContent = i18n.getMessage('options_notificationPermissionLost');
        return;
      }
      if (!notifyOnCompletion.checked) {
        const wasEnabled = await options.getLocalOption('notifyOnCompletion');
        await options.setLocalOptions({ notifyOnCompletion: false });
        if (
          (await browser.permissions.contains({ permissions: ['notifications'] })) &&
          (wasEnabled || notificationsEnabledAtOpen || !hasOtherOptionsView())
        ) {
          await removeNotificationPermission();
        }
      }
      const parsedPaths = customLoginPaths.value
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => (p.startsWith('/') ? p : `/${p}`));

      const toStore = {
        customLoginPaths: parsedPaths,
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

      errorElem.textContent = JSON.stringify(toStore, null, 2);
    } catch (error) {
      const msg = errors.messageOf(error);
      errorElem.textContent = msg;
    } finally {
      saveBtn.removeAttribute('disabled');
      notifyOnCompletion.disabled = notificationControlWasDisabled;
    }
  }
  saveBtn.addEventListener('click', handleSave);

  expandable.addEventListener('toggle', async () => {
    try {
      if (expandable.open) {
        if (!preview.hasChildNodes()) {
          const dummyJson = await fetch(
            browser.runtime.getURL('views/options/dummydata/dummy.json')
          );
          if (!dummyJson.ok) {
            throw new Error(
              i18n.getMessage('options_loadThemePreviewFailed', [
                String(dummyJson.status),
                dummyJson.statusText,
              ])
            );
          }
          preview.replaceChildren(jsonRenderer.highlight(await dummyJson.json()));
          jsonRenderer.addCopyButtons(preview, copyButtonTemplate);
        }
      }
    } catch (error) {
      errorElem.textContent = errors.messageOf(error);
    }
  });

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
        void browser.tabs.create({ url: changelogUrl.href });
      });
    }
  } catch (error) {
    console.warn('Failed to initialize release notes link:', error);
  }
}

await initializeOptionsView();
