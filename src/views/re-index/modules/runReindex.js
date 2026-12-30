import { dom, errors, i18n, logger, notifications, status } from '../../../api/index.js';
import { BEFORE_UNLOAD_GUARD_MESSAGE } from '../../../background/messages.js';
import {
  runReindexQueue,
  previewReindexQueue,
  cancelReindex,
  resetReindexCancellation,
} from './reindexQueue.js';

export { cancelReindex };

/** @type {import('../../../api/types.js').Logger | null} */
let viewLogger = null;

export function clearReindexLog() {
  viewLogger?.clear();
}

/**
 * Keeps the user from accidentally leaving the target tab while a re-index operation is active.
 *
 * @template T
 * @param {number} tabId - ID of the Sitevision tab.
 * @param {import('../../../api/types.js').Logger} logger - View logger for guard lifecycle messages.
 * @param {() => Promise<T>} operation - The operation protected by the guard.
 * @returns {Promise<T>}
 */
async function withBeforeUnloadGuard(tabId, logger, operation) {
  const guardId = crypto.randomUUID();
  const installResult = await browser.runtime.sendMessage({
    type: BEFORE_UNLOAD_GUARD_MESSAGE,
    action: 'install',
    tabId,
    guardId,
  });
  if (!installResult?.installed) {
    throw new Error(i18n.getMessage('reindex_navigationGuardInstallFailed'));
  }

  logger.log('info', i18n.getMessage('reindex_navigationGuardActive'));

  let isViewExiting = false;
  const handleViewExit = () => {
    isViewExiting = true;
    logger.log('info', i18n.getMessage('reindex_reindexViewClosing'));
    void browser.runtime
      .sendMessage({ type: BEFORE_UNLOAD_GUARD_MESSAGE, action: 'remove', tabId, guardId })
      .catch(() => {});
  };
  window.addEventListener('pagehide', handleViewExit, { once: true });

  try {
    return await operation();
  } finally {
    window.removeEventListener('pagehide', handleViewExit);
    if (!isViewExiting) {
      try {
        const result = await browser.runtime.sendMessage({
          type: BEFORE_UNLOAD_GUARD_MESSAGE,
          action: 'remove',
          tabId,
          guardId,
        });
        if (result?.removed) {
          logger.log('info', i18n.getMessage('reindex_navigationGuardRemoved'));
        } else {
          logger.log('warn', i18n.getMessage('reindex_navigationGuardNotFound'));
        }
      } catch (err) {
        logger.log(
          'error',
          i18n.getMessage('reindex_navigationGuardCleanupFailed', [errors.messageOf(err)])
        );
      }
    }
  }
}

/**
 * Creates the view logger, announces an operation, and shares its error handling.
 *
 * @template {string} R
 * @param {number} tabId - ID of the Sitevision tab.
 * @param {string} origin - Sitevision origin.
 * @param {string} startingMessage - Operation-specific starting status.
 * @param {string} errorPrefix - Operation-specific error message prefix.
 * @param {(logger: import('../../../api/types.js').Logger) => Promise<R>} operation
 * @returns {Promise<R | 'error'>}
 */
async function runLoggedOperation(tabId, origin, startingMessage, errorPrefix, operation) {
  const logContainer = dom.getRequiredElement('#log-container');

  resetReindexCancellation();
  viewLogger?.destroy();
  const loggerInstance = logger.create(logContainer);
  viewLogger = loggerInstance;
  loggerInstance.clear();
  status.setStatus('running', startingMessage);
  loggerInstance.log('info', i18n.getMessage('reindex_targetOrigin', [origin]));

  try {
    return await operation(loggerInstance);
  } catch (err) {
    const message = i18n.getMessage(errorPrefix, [errors.messageOf(err)]);
    loggerInstance.log('error', message);
    status.setStatus('error', message);
    return 'error';
  }
}

/**
 * Runs a recursive reindex of a Sitevision node tree, reporting progress via the
 * view's log and status badge.
 *
 * @param {number} tabId - ID of the tab containing the Sitevision page.
 * @param {string} origin - Sitevision origin.
 * @param {import('./types.js').RootNode} rootNode - Normalized root node.
 * @param {string} csrfToken - CSRF token from window.bootstrapData.
 * @param {import('./types.js').ReindexQueueOptions} options - Queue settings.
 * @returns {Promise<void>} Resolves when the operation finishes or is cancelled.
 */
export async function runReindex(tabId, origin, rootNode, csrfToken, options) {
  const result = await runLoggedOperation(
    tabId,
    origin,
    i18n.getMessage('reindex_startingTreeReindex', [rootNode.id]),
    'reindex_reindexFailed',
    (logger) =>
      withBeforeUnloadGuard(tabId, logger, () =>
        runReindexQueue({ tabId, origin, rootNode, csrfToken, logger, ...options })
      )
  );
  const keys = {
    completed: 'reindex_statusReindexCompleted',
    'completed-with-failures': 'reindex_statusReindexCompletedWithFailures',
    cancelled: 'reindex_statusReindexCancelled',
    stopped: 'reindex_statusReindexStopped',
    error: 'notification_reindexError',
  };
  await notifications.notifyCompletion(
    i18n.getMessage('popup_reindexNodeTree'),
    i18n.getMessage(keys[result])
  );
}

/**
 * Walks a Sitevision node tree without reindexing anything, reporting which nodes would be
 * reindexed. Uses the same REST listing calls as `runReindex`, just skips the Edit API step.
 *
 * @param {number} tabId - ID of the tab containing the Sitevision page.
 * @param {string} origin - Sitevision origin.
 * @param {import('./types.js').RootNode} rootNode - Normalized root node.
 * @param {import('./types.js').ReindexQueueOptions} options - Queue settings.
 * @returns {Promise<void>} Resolves when the preview finishes or is cancelled.
 */
export async function previewReindex(tabId, origin, rootNode, options) {
  const result = await runLoggedOperation(
    tabId,
    origin,
    i18n.getMessage('reindex_previewingTree', [rootNode.id]),
    'reindex_previewFailed',
    (logger) =>
      withBeforeUnloadGuard(tabId, logger, async () => {
        const preview = await previewReindexQueue({ tabId, origin, rootNode, logger, ...options });
        return preview.reason;
      })
  );
  const keys = {
    completed: 'reindex_statusPreviewReady',
    cancelled: 'reindex_statusPreviewCancelled',
    error: 'notification_previewError',
  };
  await notifications.notifyCompletion(
    i18n.getMessage('popup_reindexNodeTree'),
    i18n.getMessage(keys[result])
  );
}
