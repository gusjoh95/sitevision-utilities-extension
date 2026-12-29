import {
  dom,
  i18n,
  sitevisionRest,
  spinner,
  targetPermissions,
  targetTab,
} from '../../../api/index.js';
import { getSearchContext } from './getSearchContext.js';
import { initSearchForm } from './searchForm.js';
import { initSearchResults } from './searchResults.js';

/**
 * Initializes index loading, search submission, result rendering, and target-loss handling.
 * @returns {Promise<void>}
 */
export async function initSearchView() {
  const { origin, anchorTabId: rawTabId, siteId, version } = getSearchContext();
  const anchorTabId = Number(rawTabId);
  const requestUrlLink = /** @type {HTMLAnchorElement} */ (
    dom.getRequiredElement('#search-request-url')
  );
  const indexSpinner = dom.getRequiredElement('#search-index-spinner');
  const indexStatus = dom.getRequiredElement('#search-index-status');
  const state = { busy: false, targetLost: false, indexesReady: false };
  const updateRequestAddress = () => {
    const indexId = controls.indexSelect.value;
    const options =
      !state.targetLost && state.indexesReady && indexId
        ? controls.getSearchOptions({ validate: false })
        : null;
    if (!options) {
      requestUrlLink.hidden = true;
      requestUrlLink.removeAttribute('href');
      requestUrlLink.textContent = '';
      return;
    }

    const requestUrl = sitevisionRest.getSearchIndexUrl(origin, indexId, {
      ...options,
      modelVersion: controls.getVersion(),
    });
    requestUrlLink.href = requestUrl.href;
    requestUrlLink.textContent = requestUrl.href;
    requestUrlLink.hidden = false;
  };
  const controls = initSearchForm(version, {
    onDraftChange: onOptionsChange,
    onCommit: () => scheduleSearch(),
    onTextCommit: scheduleTextSearch,
  });
  const results = initSearchResults();
  const searchState = { lastResultKey: '', activeKey: '', failedKey: '' };
  /**
   * Queued work. A queued search uses the snapshot committed when it was scheduled; without one,
   * for example after a version change, the form is read once the indexes have been reloaded.
   * @type {{ indexes: boolean, search: boolean, force: boolean, processing: boolean, snapshot: SearchSnapshot | null }}
   */
  const pending = {
    indexes: false,
    search: false,
    force: false,
    processing: false,
    snapshot: null,
  };
  /** @type {ReturnType<typeof setTimeout> | null} */
  let textTimer = null;
  /** @type {(() => void) | null} */
  let resolveTextTimer = null;

  function updateControls() {
    controls.updateControls(state);
  }

  /**
   * @typedef {object} SearchSnapshot
   * @property {NonNullable<ReturnType<typeof controls.getSearchOptions>>} options
   * @property {string} indexId
   * @property {ReturnType<typeof controls.getVersion>} modelVersion
   * @property {string} key
   */

  /**
   * @param {boolean} [reportValidity]
   * @returns {SearchSnapshot | null}
   */
  function getSearchSnapshot(reportValidity = false) {
    if (!state.indexesReady || !controls.indexSelect.value) return null;
    const options = controls.getSearchOptions({ reportValidity });
    if (!options) return null;
    const indexId = controls.indexSelect.value;
    const modelVersion = controls.getVersion();
    return {
      options,
      indexId,
      modelVersion,
      key: JSON.stringify([modelVersion, indexId, options]),
    };
  }

  function updateResultStatus() {
    const snapshot = getSearchSnapshot();
    if (!state.targetLost && searchState.activeKey && snapshot?.key === searchState.activeKey) {
      results.setBadge('searching');
    } else if (searchState.lastResultKey) {
      const stale =
        state.targetLost ||
        snapshot?.key !== searchState.lastResultKey ||
        snapshot.key === searchState.failedKey;
      results.setBadge(stale ? 'stale' : 'current');
    } else if (!state.targetLost && searchState.activeKey) {
      results.setBadge('unsent');
    } else {
      results.setBadge(null);
    }
  }

  function onOptionsChange() {
    updateRequestAddress();
    updateResultStatus();
  }

  async function loadIndexes() {
    if (state.busy || state.targetLost) return;
    const preferredIndexId = controls.indexSelect.value;
    state.indexesReady = false;
    state.busy = true;
    updateControls();
    updateRequestAddress();
    results.clearError();
    indexStatus.textContent = i18n.getMessage('search_loadingIndexes');
    try {
      await targetPermissions.assertTargetTabAccessible(anchorTabId, origin);
      if (state.targetLost) return;
      const data = await spinner.withDeferredSpinner(
        () =>
          sitevisionRest.fetchNodeResource(anchorTabId, origin, `${siteId}_indexRepository`, {
            modelVersion: controls.getVersion(),
            endpoint: 'nodes',
          }),
        { spinnerEl: indexSpinner, delayMs: 250 }
      );
      if (state.targetLost) return;
      controls.populateIndexes(data, preferredIndexId);
      state.indexesReady = true;
      updateRequestAddress();
    } catch (error) {
      if (!state.targetLost) results.showError(error, { preserveStatus: true });
    } finally {
      indexStatus.textContent = '';
      state.busy = false;
      updateControls();
      updateResultStatus();
    }
  }

  /**
   * Whether queued work will replace the outcome of a search for the snapshot.
   * @param {SearchSnapshot} snapshot
   */
  function isSuperseded(snapshot) {
    return pending.indexes || (pending.search && pending.snapshot?.key !== snapshot.key);
  }

  /** @param {SearchSnapshot} snapshot */
  async function search(snapshot) {
    const { options, indexId, modelVersion } = snapshot;
    searchState.activeKey = snapshot.key;
    results.showPending();
    updateResultStatus();
    try {
      await targetPermissions.assertTargetTabAccessible(anchorTabId, origin);
      if (state.targetLost) return;
      const startedAt = performance.now();
      const result = await spinner.withDeferredSpinner(
        () =>
          sitevisionRest.searchIndex(anchorTabId, origin, indexId, { ...options, modelVersion }),
        { spinnerEl: results.spinnerElement, delayMs: 250 }
      );
      if (state.targetLost) return;
      if (!Array.isArray(result)) throw new Error(i18n.getMessage('search_invalidResults'));
      if (searchState.lastResultKey && isSuperseded(snapshot)) {
        results.restoreStatus();
        return;
      }
      results.showResults(result, {
        limit: options.limit,
        elapsedMs: performance.now() - startedAt,
      });
      searchState.lastResultKey = snapshot.key;
      searchState.failedKey = '';
    } catch (error) {
      if (state.targetLost) return;
      if (isSuperseded(snapshot)) {
        results.restoreStatus();
        return;
      }
      searchState.failedKey = snapshot.key;
      results.showError(error);
    } finally {
      searchState.activeKey = '';
      updateResultStatus();
    }
  }

  async function processPending() {
    // An active loop will pick up queued work; this call does not wait for that loop.
    if (pending.processing) return;
    pending.processing = true;
    try {
      while (!state.targetLost && (pending.indexes || pending.search)) {
        if (pending.indexes) {
          pending.indexes = false;
          await loadIndexes();
          continue;
        }
        const force = pending.force;
        const snapshot = pending.snapshot ?? getSearchSnapshot();
        pending.search = false;
        pending.force = false;
        pending.snapshot = null;
        if (
          !snapshot ||
          (!force && (!searchState.lastResultKey || snapshot.key === searchState.lastResultKey))
        ) {
          continue;
        }
        await search(snapshot);
      }
    } finally {
      pending.processing = false;
    }
  }

  function cancelTextSearch() {
    if (textTimer === null) return;
    clearTimeout(textTimer);
    textTimer = null;
    resolveTextTimer?.();
    resolveTextTimer = null;
  }

  /** @returns {Promise<void>} */
  function scheduleTextSearch() {
    cancelTextSearch();
    if (
      state.targetLost ||
      !state.indexesReady ||
      (!searchState.lastResultKey && !searchState.activeKey)
    ) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      resolveTextTimer = resolve;
      // Use the committed values, but let an action following the field's blur, which takes a
      // fresh snapshot, replace this search.
      const snapshot = getSearchSnapshot();
      textTimer = setTimeout(() => {
        textTimer = null;
        resolveTextTimer = null;
        resolve(scheduleSearch(false, snapshot));
      }, 150);
    });
  }

  /**
   * @param {boolean} [force]
   * @param {SearchSnapshot | null} [snapshot] The committed values to search for.
   */
  async function scheduleSearch(force = false, snapshot = getSearchSnapshot()) {
    cancelTextSearch();
    if (state.targetLost || (!force && !searchState.lastResultKey && !searchState.activeKey))
      return;
    if (!snapshot && !pending.indexes) {
      pending.search = false;
      pending.force = false;
      pending.snapshot = null;
      updateResultStatus();
      return;
    }
    if (
      snapshot &&
      (snapshot.key === searchState.activeKey ||
        (!force && !searchState.activeKey && snapshot.key === searchState.lastResultKey))
    ) {
      pending.search = false;
      pending.force = false;
      pending.snapshot = null;
      return;
    }
    pending.search = true;
    pending.force ||= force;
    pending.snapshot = snapshot;
    await processPending();
  }

  controls.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.busy || state.targetLost || !getSearchSnapshot(true)) return;
    await scheduleSearch(true);
  });

  results.copyButton.addEventListener('click', async () => {
    try {
      await results.copyResults();
      results.clearCopyError();
    } catch (error) {
      results.showCopyError(error);
    }
  });

  for (const input of controls.versionInputs) {
    input.addEventListener('change', async () => {
      if (state.busy || state.targetLost) return;
      cancelTextSearch();
      state.indexesReady = false;
      updateRequestAddress();
      pending.indexes = true;
      pending.snapshot = null;
      if (searchState.lastResultKey || searchState.activeKey) pending.search = true;
      updateControls();
      updateResultStatus();
      await processPending();
    });
  }
  controls.indexSelect.addEventListener('change', async () => {
    if (state.busy || state.targetLost) return;
    onOptionsChange();
    updateControls();
    await scheduleSearch();
  });

  if (!targetTab.isValidTargetContext(origin, rawTabId)) {
    state.targetLost = true;
    results.showError(new Error(i18n.getMessage('common_invalidViewContext')));
    updateControls();
    return;
  }

  if (!siteId) {
    state.targetLost = true;
    results.showError(new Error(i18n.getMessage('search_missingContext')));
    updateControls();
    return;
  }

  const unregisterTargetListener = targetPermissions.registerTargetPermissionListener({
    tabId: anchorTabId,
    origin,
    onLost: ({ message }) => {
      state.targetLost = true;
      cancelTextSearch();
      indexStatus.textContent = '';
      updateRequestAddress();
      results.showTargetLost(message);
      updateResultStatus();
      updateControls();
    },
  });
  window.addEventListener('pagehide', unregisterTargetListener, { once: true });
  await loadIndexes();
}
