const DEFAULT_SYNC_OPTIONS = {
  useSyntaxHighlighting: true,
  reloadOnChange: true,
  jsonTheme: '',
  locale: 'auto',
  /** @type {string[]} */
  customLoginPaths: [],
};

const DEFAULT_LOCAL_OPTIONS = {
  propertiesWordWrap: false,
  notifyOnCompletion: false,
};

/** @typedef {typeof DEFAULT_SYNC_OPTIONS} SyncedOptions */
/** @typedef {keyof SyncedOptions} SyncedOptionKey */
/** @typedef {typeof DEFAULT_LOCAL_OPTIONS} LocalOptions */
/** @typedef {keyof LocalOptions} LocalOptionKey */

/**
 * @template {string} K
 * @param {K} key
 * @param {Record<string, unknown>} defaults
 * @param {'synced' | 'local'} storageType
 */
function assertOptionKey(key, defaults, storageType) {
  if (!Object.hasOwn(defaults, key)) {
    throw new TypeError(
      `Invalid ${storageType} option key "${String(key)}". Allowed keys: ${Object.keys(defaults).join(', ')}`
    );
  }
}

/**
 * Normalizes values read from synchronized storage so damaged or legacy values do not leak
 * outside the option API.
 * @param {Record<string, unknown>} [items={}]
 * @returns {SyncedOptions}
 */
function normalizeSyncedOptions(items = {}) {
  return {
    useSyntaxHighlighting:
      typeof items.useSyntaxHighlighting === 'boolean'
        ? items.useSyntaxHighlighting
        : DEFAULT_SYNC_OPTIONS.useSyntaxHighlighting,
    reloadOnChange:
      typeof items.reloadOnChange === 'boolean'
        ? items.reloadOnChange
        : DEFAULT_SYNC_OPTIONS.reloadOnChange,
    jsonTheme:
      typeof items.jsonTheme === 'string' ? items.jsonTheme : DEFAULT_SYNC_OPTIONS.jsonTheme,
    locale:
      items.locale === 'en' || items.locale === 'sv' || items.locale === 'auto'
        ? items.locale
        : DEFAULT_SYNC_OPTIONS.locale,
    customLoginPaths: Array.isArray(items.customLoginPaths)
      ? items.customLoginPaths.filter((item) => typeof item === 'string')
      : [],
  };
}

/**
 * Retrieves a single synchronized option value by key.
 *
 * @template {SyncedOptionKey} K
 * @param {K} key
 * @returns {Promise<SyncedOptions[K]>}
 */
export async function getSyncedOption(key) {
  assertOptionKey(key, DEFAULT_SYNC_OPTIONS, 'synced');
  const items = await browser.storage.sync.get({ [key]: DEFAULT_SYNC_OPTIONS[key] });
  return /** @type {SyncedOptions[K]} */ (normalizeSyncedOptions(items)[key]);
}

/**
 * Retrieves all synchronized options merged with defaults.
 *
 * @returns {Promise<SyncedOptions>}
 */
export async function getSyncedOptions() {
  const items = await browser.storage.sync.get(DEFAULT_SYNC_OPTIONS);
  return normalizeSyncedOptions(items);
}

/**
 * Saves one or more synchronized options.
 *
 * @param {Partial<SyncedOptions>} [options={}]
 * @returns {Promise<boolean>}
 */
export async function setSyncedOptions(options = {}) {
  validateOptions(options, DEFAULT_SYNC_OPTIONS, 'synced');
  await browser.storage.sync.set(options);
  return true;
}

/**
 * Retrieves a local-only option value by key.
 *
 * @template {LocalOptionKey} K
 * @param {K} key
 * @returns {Promise<LocalOptions[K]>}
 */
export async function getLocalOption(key) {
  assertOptionKey(key, DEFAULT_LOCAL_OPTIONS, 'local');
  const items = await browser.storage.local.get({ [key]: DEFAULT_LOCAL_OPTIONS[key] });
  const value = items[key];
  return /** @type {LocalOptions[K]} */ (
    typeof value === 'boolean' ? value : DEFAULT_LOCAL_OPTIONS[key]
  );
}

/**
 * Retrieves all local-only options merged with defaults.
 *
 * @returns {Promise<LocalOptions>}
 */
export async function getLocalOptions() {
  return {
    propertiesWordWrap: await getLocalOption('propertiesWordWrap'),
    notifyOnCompletion: await getLocalOption('notifyOnCompletion'),
  };
}

/**
 * Saves one or more local-only options.
 *
 * @param {Partial<LocalOptions>} [options={}]
 * @returns {Promise<boolean>}
 */
export async function setLocalOptions(options = {}) {
  validateOptions(options, DEFAULT_LOCAL_OPTIONS, 'local');
  await browser.storage.local.set(options);
  return true;
}

/**
 * @param {unknown} options
 * @param {Record<string, unknown>} defaults
 * @param {'synced' | 'local'} storageType
 */
function validateOptions(options, defaults, storageType) {
  if (!isRecord(options)) {
    throw new Error('options must be an object');
  }

  const providedKeys = Object.keys(options);
  const invalid = providedKeys.filter((key) => !Object.hasOwn(defaults, key));
  if (invalid.length) {
    throw new Error(`Invalid ${storageType} option key(s): ${invalid.join(', ')}`);
  }

  const invalidValues = providedKeys.filter(
    (key) => !isValidOptionValue(key, options[key], defaults)
  );
  if (invalidValues.length) {
    throw new TypeError(`Invalid ${storageType} option value(s): ${invalidValues.join(', ')}`);
  }
}

/**
 * @param {string} key
 * @param {unknown} value
 * @param {Record<string, unknown>} defaults
 */
function isValidOptionValue(key, value, defaults) {
  if (key === 'locale') {
    return value === 'auto' || value === 'en' || value === 'sv';
  }

  const defaultValue = defaults[key];
  if (Array.isArray(defaultValue)) {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }

  return typeof value === typeof defaultValue;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
