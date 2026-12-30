import {
  dom,
  i18n,
  sitevisionRest,
  spinner,
  targetPermissions,
  targetTab,
} from '../../../api/index.js';
import { getSearchContext } from './getSearchContext.js';
import { getResultBadge } from './resultBadge.js';
import { initSearchForm } from './searchForm.js';
import { initSearchResults } from './searchResults.js';
import { createSearchScheduler } from './searchScheduler.js';

/** @typedef {import('./searchScheduler.js').SearchSnapshot} SearchSnapshot */
/** @typedef {import('./searchScheduler.js').SearchOutcome} SearchOutcome */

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
    onCommit: () => scheduler.scheduleSearch(),
    onTextCommit: () => scheduler.scheduleTextSearch(),
  });
  const results = initSearchResults();

  function updateControls() {
    controls.updateControls(state);
  }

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

  const scheduler = createSearchScheduler({
    getSnapshot: getSearchSnapshot,
    isTargetLost: () => state.targetLost,
    areIndexesReady: () => state.indexesReady,
    loadIndexes,
    search: executeSearch,
    updateResultStatus,
  });

  function updateResultStatus() {
    results.setBadge(
      getResultBadge(
        { ...scheduler.getResultKeys(), targetLost: state.targetLost },
        getSearchSnapshot()?.key
      )
    );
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
   * @param {SearchSnapshot} snapshot
   * @returns {Promise<SearchOutcome>}
   */
  async function executeSearch(snapshot) {
    const { options, indexId, modelVersion } = snapshot;
    results.showPending();
    updateResultStatus();
    try {
      await targetPermissions.assertTargetTabAccessible(anchorTabId, origin);
      if (state.targetLost) return 'target-lost';
      const startedAt = performance.now();
      const result = await spinner.withDeferredSpinner(
        () =>
          sitevisionRest.searchIndex(anchorTabId, origin, indexId, { ...options, modelVersion }),
        { spinnerEl: results.spinnerElement, delayMs: 250 }
      );
      if (state.targetLost) return 'target-lost';
      if (!Array.isArray(result)) throw new Error(i18n.getMessage('search_invalidResults'));
      if (scheduler.getResultKeys().lastResultKey && scheduler.isSuperseded(snapshot)) {
        results.restoreStatus();
        return 'superseded';
      }
      results.showResults(result, {
        limit: options.limit,
        elapsedMs: performance.now() - startedAt,
      });
      return 'success';
    } catch (error) {
      if (state.targetLost) return 'target-lost';
      if (scheduler.isSuperseded(snapshot)) {
        results.restoreStatus();
        return 'superseded';
      }
      results.showError(error);
      return 'failed';
    }
  }

  controls.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.busy || state.targetLost) return;
    const snapshot = getSearchSnapshot(true);
    if (snapshot) await scheduler.scheduleSearch(true, snapshot);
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
      state.indexesReady = false;
      updateRequestAddress();
      scheduler.queueIndexReload();
      updateControls();
      updateResultStatus();
      await scheduler.processPending();
    });
  }
  controls.indexSelect.addEventListener('change', async () => {
    if (state.busy || state.targetLost) return;
    onOptionsChange();
    updateControls();
    await scheduler.scheduleSearch();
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
      scheduler.cancelTextSearch();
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
