/** @typedef {import('../../../api/types.js').SearchOptions} SearchOptions */
/** @typedef {import('../../../api/types.js').ModelVersion} ModelVersion */

/**
 * @typedef {object} SearchSnapshot
 * @property {SearchOptions} options
 * @property {string} indexId
 * @property {ModelVersion} modelVersion
 * @property {string} key
 */

/** @typedef {'success' | 'failed' | 'superseded' | 'target-lost'} SearchOutcome */

/**
 * @typedef {object} SearchSchedulerParams
 * @property {() => SearchSnapshot | null} getSnapshot
 * @property {() => boolean} isTargetLost
 * @property {() => boolean} areIndexesReady
 * @property {() => Promise<void>} loadIndexes
 * @property {(snapshot: SearchSnapshot) => Promise<SearchOutcome>} search
 * @property {() => void} updateResultStatus
 */

/**
 * Owns search queueing, text debounce timing, and result keys.
 * @param {SearchSchedulerParams} params
 */
export function createSearchScheduler({
  getSnapshot,
  isTargetLost,
  areIndexesReady,
  loadIndexes,
  search,
  updateResultStatus,
}) {
  const resultKeys = { lastResultKey: '', activeKey: '', failedKey: '' };
  /**
   * A queued search with no snapshot reads the form after the indexes have been reloaded.
   * @type {{ indexes: boolean, processing: boolean, search: { force: boolean, snapshot: SearchSnapshot | null } | null }}
   */
  const pending = { indexes: false, processing: false, search: null };
  /** @type {ReturnType<typeof setTimeout> | null} */
  let textTimer = null;
  /** @type {((value?: void) => void) | null} */
  let resolveTextTimer = null;

  function cancelTextSearch() {
    if (textTimer === null) return;
    clearTimeout(textTimer);
    textTimer = null;
    resolveTextTimer?.();
    resolveTextTimer = null;
  }

  /**
   * Whether queued work will replace the outcome of a search for the snapshot.
   * @param {SearchSnapshot} snapshot
   */
  function isSuperseded(snapshot) {
    return (
      pending.indexes || (pending.search !== null && pending.search.snapshot?.key !== snapshot.key)
    );
  }

  /** @param {SearchSnapshot} snapshot */
  async function runSearch(snapshot) {
    resultKeys.activeKey = snapshot.key;
    try {
      const outcome = await search(snapshot);
      if (outcome === 'success') {
        resultKeys.lastResultKey = snapshot.key;
        resultKeys.failedKey = '';
      } else if (outcome === 'failed') {
        resultKeys.failedKey = snapshot.key;
      }
    } finally {
      resultKeys.activeKey = '';
      updateResultStatus();
    }
  }

  async function processPending() {
    // An active loop will pick up queued work; this call does not wait for that loop.
    if (pending.processing) return;
    pending.processing = true;
    try {
      while (!isTargetLost()) {
        if (pending.indexes) {
          pending.indexes = false;
          await loadIndexes();
          continue;
        }
        if (!pending.search) break;
        const { force, snapshot: committedSnapshot } = pending.search;
        const snapshot = committedSnapshot ?? getSnapshot();
        pending.search = null;
        if (
          !snapshot ||
          (!force && (!resultKeys.lastResultKey || snapshot.key === resultKeys.lastResultKey))
        ) {
          continue;
        }
        await runSearch(snapshot);
      }
    } finally {
      pending.processing = false;
    }
  }

  /**
   * @param {boolean} [force]
   * @param {SearchSnapshot | null} [snapshot] The committed values to search for.
   */
  async function scheduleSearch(force = false, snapshot = getSnapshot()) {
    cancelTextSearch();
    if (isTargetLost() || (!force && !resultKeys.lastResultKey && !resultKeys.activeKey)) return;
    if (!snapshot && !pending.indexes) {
      pending.search = null;
      updateResultStatus();
      return;
    }
    if (
      snapshot &&
      (snapshot.key === resultKeys.activeKey ||
        (!force && !resultKeys.activeKey && snapshot.key === resultKeys.lastResultKey))
    ) {
      pending.search = null;
      return;
    }
    pending.search = { force: force || (pending.search?.force ?? false), snapshot };
    await processPending();
  }

  /** @returns {Promise<void>} */
  function scheduleTextSearch() {
    cancelTextSearch();
    if (
      isTargetLost() ||
      !areIndexesReady() ||
      (!resultKeys.lastResultKey && !resultKeys.activeKey)
    ) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      resolveTextTimer = resolve;
      // Use the committed values, but let an action following the field's blur, which takes a
      // fresh snapshot, replace this search.
      const snapshot = getSnapshot();
      textTimer = setTimeout(() => {
        textTimer = null;
        resolveTextTimer = null;
        resolve(scheduleSearch(false, snapshot));
      }, 150);
    });
  }

  /** Queues an index reload, followed by a refresh of any current or queued search. */
  function queueIndexReload() {
    cancelTextSearch();
    pending.indexes = true;
    if (pending.search || resultKeys.lastResultKey || resultKeys.activeKey) {
      pending.search = { force: pending.search?.force ?? false, snapshot: null };
    }
  }

  return {
    getResultKeys: () => ({ ...resultKeys }),
    isSuperseded,
    cancelTextSearch,
    scheduleTextSearch,
    scheduleSearch,
    queueIndexReload,
    processPending,
  };
}
