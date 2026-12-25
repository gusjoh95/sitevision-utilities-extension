/**
 * Registers the one-time migration of the word-wrap preference from sync to local storage.
 *
 * @returns {void}
 */
export function registerWordWrapPreferenceMigration() {
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'update') return;

    return migrateWordWrapPreference().catch((error) => {
      console.error('Failed to migrate the word-wrap preference to local storage:', error);
    });
  });
}

async function migrateWordWrapPreference() {
  const key = 'propertiesWordWrap';
  const [localItems, syncedItems] = await Promise.all([
    browser.storage.local.get(key),
    browser.storage.sync.get(key),
  ]);

  if (!Object.hasOwn(localItems, key) && Object.hasOwn(syncedItems, key)) {
    await browser.storage.local.set({ [key]: Boolean(syncedItems[key]) });
  }

  if (Object.hasOwn(syncedItems, key)) {
    await browser.storage.sync.remove(key);
  }
}
