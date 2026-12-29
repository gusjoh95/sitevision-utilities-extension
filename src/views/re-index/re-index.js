import {
  dom,
  errors,
  i18n,
  pageContext,
  sitevisionRest,
  spinner,
  status,
  targetPermissions,
  targetTab,
} from '../../api/index.js';
import { getCurrentState } from './modules/getCurrentState.js'; // Getting params could be done in the API layer instead of the view layer.
import {
  runReindex,
  previewReindex,
  cancelReindex,
  clearReindexLog,
} from './modules/runReindex.js';
import { bindDelaySettings } from './modules/delaySettings.js';
import { toRootNode } from './modules/rootNode.js';
import {
  DEFAULT_API_DELAY_MS,
  DEFAULT_REINDEX_DELAY_MS,
  invalidateCachedPreview,
  updateCachedPreviewSummary,
} from './modules/reindexQueue.js';

await i18n.initialize();
i18n.localizeDocument();

/**
 * Retrieves the CSRF token from PageContext, falling back to edit-mode bootstrap data.
 *
 * @param {number} tabId - ID of the Sitevision tab.
 * @returns {Promise<string | null>} The CSRF token, or null when unavailable.
 */
async function getBootstrapCsrfToken(tabId) {
  const context = await pageContext.getPageContext(tabId);
  if (context?.csrfToken) {
    return context.csrfToken;
  }

  const token = await targetTab.executeScript(
    tabId,
    () => window.bootstrapData?.csrfToken ?? null,
    [],
    {
      world: 'MAIN',
    }
  );

  return token ?? null;
}

/**
 * Initializes controls for the recursive reindex view.
 *
 * @returns {Promise<void>} Resolves after the view event handlers are registered.
 */
async function initializeReindexView() {
  const { origin, anchorTabId, rootNodeId } = getCurrentState();

  const startBtn = /** @type {HTMLButtonElement} */ (dom.getRequiredElement('#start-reindex-btn'));
  const previewBtn = /** @type {HTMLButtonElement} */ (
    dom.getRequiredElement('#preview-reindex-btn')
  );
  const cancelBtn = /** @type {HTMLButtonElement} */ (
    dom.getRequiredElement('#cancel-reindex-btn')
  );
  const spinnerEl = dom.getRequiredElement('#spinner');
  const includeRobotsIndexFalse = /** @type {HTMLInputElement} */ (
    dom.getRequiredElement('#include-robots-index-false')
  );
  const includeUnpublished = /** @type {HTMLInputElement} */ (
    dom.getRequiredElement('#include-unpublished')
  );
  const reindexDelayInput = /** @type {HTMLInputElement} */ (
    dom.getRequiredElement('#reindex-delay-ms')
  );
  const apiDelayInput = /** @type {HTMLInputElement} */ (dom.getRequiredElement('#api-delay-ms'));
  const lowDelayWarning = /** @type {HTMLDialogElement} */ (
    dom.getRequiredElement('#low-delay-warning')
  );
  const nodeOutput = /** @type {HTMLOutputElement} */ (dom.getRequiredElement('#current-node-id'));
  const errorElement = dom.getRequiredElement('#error');

  /** @param {string} message */
  function showError(message) {
    errorElement.textContent = i18n.getMessage('common_errorPrefix', [message]);
  }

  if (!targetTab.isValidTargetContext(origin, anchorTabId)) {
    showError(i18n.getMessage('common_invalidViewContext'));
    return;
  }
  if (!rootNodeId) {
    showError(i18n.getMessage('reindex_rootIdMissing'));
    return;
  }
  const tabId = Number(anchorTabId);

  /** @type {string | null} */
  let csrfToken = null;
  /** @type {import('./modules/types.js').RootNode | null} */
  let rootNode = null;
  /** @type {'preview' | 'reindex' | null} */
  let lastOperation = null;
  let targetLost = false;

  const { getReindexDelayMs, getApiDelayMs } = bindDelaySettings({
    reindexDelayInput,
    apiDelayInput,
    lowDelayWarning,
    defaultReindexDelayMs: DEFAULT_REINDEX_DELAY_MS,
    defaultApiDelayMs: DEFAULT_API_DELAY_MS,
  });

  function getQueueOptions() {
    return {
      includeRobotsIndexFalse: includeRobotsIndexFalse.checked,
      includeUnpublished: includeUnpublished.checked,
      reindexDelayMs: getReindexDelayMs,
      apiDelayMs: getApiDelayMs,
    };
  }

  /**
   * @param {boolean} disabled
   */
  function setIndexingOptionDisabled(disabled) {
    includeRobotsIndexFalse.disabled = disabled;
    includeUnpublished.disabled = disabled;
  }

  const unregisterTargetListener = targetPermissions.registerTargetPermissionListener({
    tabId,
    origin,
    onLost: ({ message }) => {
      targetLost = true;
      cancelReindex();
      startBtn.disabled = true;
      previewBtn.disabled = true;
      cancelBtn.disabled = true;
      setIndexingOptionDisabled(true);
      errorElement.textContent = i18n.getMessage('common_warningPrefix', [message]);
    },
  });
  window.addEventListener('pagehide', unregisterTargetListener, { once: true });

  includeRobotsIndexFalse.addEventListener('change', () => {
    updateCachedPreviewSummary(includeRobotsIndexFalse.checked);
  });

  includeUnpublished.addEventListener('change', () => {
    invalidateCachedPreview();
    if (lastOperation === 'preview') {
      clearReindexLog();
      lastOperation = null;
      status.setStatus('idle', i18n.getMessage('reindex_previewModelChanged'));
    }
  });

  /** @param {() => Promise<void>} operation */
  async function runWithQueueControls(operation) {
    startBtn.disabled = true;
    previewBtn.disabled = true;
    cancelBtn.disabled = false;
    setIndexingOptionDisabled(true);

    try {
      await spinner.withDeferredSpinner(operation, { spinnerEl, delayMs: 250 });
    } finally {
      startBtn.disabled = targetLost || !rootNode || !csrfToken;
      previewBtn.disabled = targetLost || !rootNode || !csrfToken;
      cancelBtn.disabled = true;
      setIndexingOptionDisabled(targetLost);
    }
  }

  try {
    const rootProperties = await sitevisionRest.fetchNodeProperties(tabId, origin, rootNodeId, {
      modelVersion: '0',
    });
    rootNode = toRootNode(rootProperties);
    includeUnpublished.checked = rootProperties.published === false;
    nodeOutput.value = rootNode.id;
    nodeOutput.textContent = rootNode.id;
    csrfToken = await getBootstrapCsrfToken(tabId);
    if (!csrfToken) {
      throw new Error(i18n.getMessage('reindex_csrfTokenMissing'));
    }
    startBtn.disabled = targetLost;
    previewBtn.disabled = targetLost;
    includeUnpublished.disabled = targetLost;
  } catch (err) {
    if (!targetLost) showError(errors.messageOf(err));
  }

  /** @returns {import('./modules/types.js').RootNode | null} */
  function requireRootNode() {
    if (!rootNode) {
      errorElement.textContent = i18n.getMessage('reindex_missingRootProperties');
    }
    return rootNode;
  }

  startBtn.addEventListener('click', () => {
    void (async () => {
      if (targetLost) return;
      const node = requireRootNode();
      if (!node) return;

      const token = csrfToken;
      if (!token) {
        showError(i18n.getMessage('reindex_missingCsrfToken'));
        return;
      }

      lastOperation = 'reindex';
      await runWithQueueControls(() => runReindex(tabId, origin, node, token, getQueueOptions()));
    })();
  });

  previewBtn.addEventListener('click', () => {
    void (async () => {
      if (targetLost) return;
      const node = requireRootNode();
      if (!node) return;

      lastOperation = 'preview';
      await runWithQueueControls(() => previewReindex(tabId, origin, node, getQueueOptions()));
    })();
  });

  cancelBtn.addEventListener('click', () => {
    cancelReindex();
    cancelBtn.disabled = true;
  });
}

await initializeReindexView();
