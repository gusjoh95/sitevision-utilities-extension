import {
  dom,
  errors,
  i18n,
  pageContext,
  sitevisionRest,
  spinner,
  status,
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

  if (!targetTab.isValidTargetContext(origin, anchorTabId)) {
    errorElement.textContent = i18n.getMessage('common_errorPrefix', [
      i18n.getMessage('common_invalidViewContext'),
    ]);
    return;
  }
  if (!rootNodeId) {
    errorElement.textContent = i18n.getMessage('common_errorPrefix', [
      i18n.getMessage('reindex_rootIdMissing'),
    ]);
    return;
  }

  /** @type {string | null} */
  let csrfToken = null;
  /** @type {import('./modules/types.js').RootNode | null} */
  let rootNode = null;
  /** @type {'preview' | 'reindex' | null} */
  let lastOperation = null;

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
      startBtn.disabled = !rootNode || !csrfToken;
      previewBtn.disabled = !rootNode || !csrfToken;
      cancelBtn.disabled = true;
      setIndexingOptionDisabled(false);
    }
  }

  try {
    const rootProperties = await sitevisionRest.fetchNodeProperties(
      Number(anchorTabId),
      origin,
      rootNodeId,
      { modelVersion: '0' }
    );
    if (rootProperties.published != null && typeof rootProperties.published !== 'boolean') {
      throw new Error(i18n.getMessage('reindex_invalidPublishedStatus'));
    }
    includeUnpublished.checked = rootProperties.published === false;
    // Strip "_sitePage" suffix from the UUID if present.
    rootNode = {
      id: rootProperties['jcr:uuid'].includes('_')
        ? rootProperties['jcr:uuid'].split('_')[0]
        : rootProperties['jcr:uuid'],
      type: rootProperties['jcr:primaryType'],
      displayName: rootProperties.displayName ?? '',
      robotsIndex: rootProperties.robotsIndex !== false,
      published: rootProperties.published ?? undefined,
    };
    nodeOutput.value = rootNode.id;
    nodeOutput.textContent = rootNode.id;
    csrfToken = await getBootstrapCsrfToken(Number(anchorTabId));
    if (!csrfToken) {
      throw new Error(i18n.getMessage('reindex_csrfTokenMissing'));
    }
    startBtn.disabled = false;
    previewBtn.disabled = false;
    includeUnpublished.disabled = false;
  } catch (err) {
    errorElement.textContent = i18n.getMessage('common_errorPrefix', [errors.messageOf(err)]);
  }

  startBtn?.addEventListener('click', () => {
    void (async () => {
      if (!rootNode) {
        errorElement.textContent = i18n.getMessage('reindex_missingRootProperties');
        return;
      }

      const token = csrfToken;
      if (!token) {
        errorElement.textContent = i18n.getMessage('common_errorPrefix', [
          i18n.getMessage('reindex_missingCsrfToken'),
        ]);
        return;
      }

      lastOperation = 'reindex';
      await runWithQueueControls(() =>
        runReindex(Number(anchorTabId), origin, rootNode, token, getQueueOptions())
      );
    })();
  });

  previewBtn?.addEventListener('click', () => {
    void (async () => {
      if (!rootNode) {
        errorElement.textContent = i18n.getMessage('reindex_missingRootProperties');
        return;
      }

      lastOperation = 'preview';
      await runWithQueueControls(() =>
        previewReindex(Number(anchorTabId), origin, rootNode, getQueueOptions())
      );
    })();
  });

  cancelBtn?.addEventListener('click', () => {
    cancelReindex();
    cancelBtn.disabled = true;
  });
}

await initializeReindexView();
