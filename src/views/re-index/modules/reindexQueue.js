import { i18n, sitevisionRest, status } from '../../../api/index.js';
import { REINDEX_DELAY_MESSAGE } from '../../../background/messages.js';
import { ReindexHttpError, reindexSingleNode } from './editApi.js';
import {
  DISCOVERABLE_NODE_TYPES,
  INDEXABLE_NODE_TYPES,
  TRAVERSABLE_NODE_TYPES,
} from './nodeTypes.js';
import { walkNodeTree } from './treeWalker.js';

/** @typedef {import('./types.js').DiscoveredNode} DiscoveredNode */
/** @typedef {import('./types.js').RootNode} RootNode */
/** @typedef {import('./types.js').ReindexQueueOptions} ReindexQueueOptions */

export const DEFAULT_REINDEX_DELAY_MS = 125;
/** Default delay in milliseconds between REST child-list requests. */
export const DEFAULT_API_DELAY_MS = 125;
const NODE_PROPERTIES = ['robotsIndex', 'displayName'];
const MAX_CONSECUTIVE_FAILURES = 5;
let isCancelled = false;

/**
 * Cache of the last completed preview, reused by `runReindexQueue` so a real run can replay the
 * exact list the user was shown instead of re-walking the tree. Invalidated after being consumed
 * once, and whenever a preview is cancelled.
 *
 * @type {{ tabId: number, origin: string, rootNodeId: string, includeUnpublished: boolean, nodes: DiscoveredNode[], logger: import('../../../api/types.js').Logger } | null}
 */
let cachedPreview = null;

/**
 * Creates a wait function that delays every call after the first one.
 *
 * @param {number | (() => number)} delayMs - Delay in milliseconds, or a getter for a live value.
 * @returns {() => Promise<boolean>} Waits between calls, or returns false when cancelled.
 */
function createCallDelay(delayMs) {
  let isFirstCall = true;

  return async () => {
    if (isCancelled) return false;

    if (isFirstCall) {
      isFirstCall = false;
      return true;
    }

    const startedAt = performance.now();
    while (!isCancelled) {
      const currentDelayMs = typeof delayMs === 'function' ? delayMs() : delayMs;
      const delay = Number.isFinite(currentDelayMs) ? Math.max(0, currentDelayMs) : 0;
      const remainingMs = delay - (performance.now() - startedAt);

      if (remainingMs <= 0) return true;

      const result = await browser.runtime.sendMessage({
        type: REINDEX_DELAY_MESSAGE,
        delayMs: Math.min(remainingMs, 50),
      });
      if (result?.waited !== true) throw new Error('Background reindex delay failed.');
    }

    return false;
  };
}

/**
 * Requests cancellation of the active reindex operation.
 *
 * @returns {void}
 */
export function cancelReindex() {
  isCancelled = true;
}

/**
 * Prepares cancellation state for a new reindex operation.
 *
 * @returns {void}
 */
export function resetReindexCancellation() {
  isCancelled = false;
}

/**
 * @typedef {Object} ReindexQueueParams
 * @property {number} tabId - ID of the tab containing the Sitevision page.
 * @property {string} origin - Sitevision origin.
 * @property {RootNode} rootNode - Normalized root node.
 * @property {string} csrfToken - CSRF token required by the Edit API.
 * @property {import('../../../api/types.js').Logger} logger - Logger for diagnostic output.
 * @property {boolean} includeRobotsIndexFalse - Reindex eligible nodes even when robotsIndex is false.
 * @property {boolean} includeUnpublished - Discover nodes using the offline model.
 * @property {number | (() => number)} reindexDelayMs - Delay between Edit API reindex calls.
 * @property {number | (() => number)} apiDelayMs - Delay between REST child-list API calls.
 */

/**
 * @param {Pick<PreviewQueueParams, 'tabId' | 'origin' | 'rootNode' | 'includeUnpublished' | 'apiDelayMs'>} params
 * @param {(node: DiscoveredNode) => Promise<void> | void} onNode
 */
function walkReindexTree(
  { tabId, origin, rootNode, includeUnpublished, apiDelayMs },
  onNode,
  isStopped = () => false
) {
  const waitBeforeApiCall = createCallDelay(apiDelayMs);
  return walkNodeTree({
    rootNode,
    async getChildren(nodeId) {
      if (!(await waitBeforeApiCall())) return null;
      const children = await sitevisionRest.fetchNodeNodes(tabId, origin, nodeId, {
        modelVersion: includeUnpublished ? '0' : '1',
        includes: DISCOVERABLE_NODE_TYPES,
        properties: NODE_PROPERTIES,
      });
      return children.map(normalizeNode);
    },
    shouldTraverse: (node) => TRAVERSABLE_NODE_TYPES.includes(node.type),
    isCancelled: () => isCancelled || isStopped(),
    onNode,
  });
}

/**
 * Converts REST node data into the metadata used by the re-index queue.
 *
 * @param {import('../../../api/types.js').NodeNode} node - Raw child node data from the REST API.
 * @returns {DiscoveredNode} Normalized queue node.
 */
function normalizeNode(node) {
  return {
    id: node.id,
    type: node.type,
    displayName: node.properties?.displayName ?? '',
    robotsIndex: node.properties?.robotsIndex !== false,
  };
}

/**
 * Determines why a discovered node will or will not be reindexed.
 * @param {{ type: string, robotsIndex: boolean }} node
 * @param {boolean} includeRobotsIndexFalse
 * @returns {'index' | 'robotsIndex' | 'not-indexable'}
 */
function getIndexingDecision(node, includeRobotsIndexFalse = false) {
  if (!INDEXABLE_NODE_TYPES.includes(node.type)) return 'not-indexable';
  if (!node.robotsIndex && !includeRobotsIndexFalse) return 'robotsIndex';
  return 'index';
}

/**
 * Formats a one-line preview summary using the current robotsIndex option.
 * @param {DiscoveredNode[]} nodes
 * @param {boolean} includeRobotsIndexFalse
 * @returns {string}
 */
function formatPreviewSummary(nodes, includeRobotsIndexFalse) {
  let robotsIndexSkippedCount = 0;
  let notIndexableCount = 0;
  nodes.forEach((node) => {
    const decision = getIndexingDecision(node, includeRobotsIndexFalse);
    if (decision === 'robotsIndex') robotsIndexSkippedCount++;
    else if (decision === 'not-indexable') notIndexableCount++;
  });
  const willReindexCount = nodes.length - robotsIndexSkippedCount - notIndexableCount;
  const robotsIndexMode = includeRobotsIndexFalse
    ? i18n.getMessage('reindex_includingRobotsIndexFalse')
    : i18n.getMessage('reindex_respectingRobotsIndex');

  return i18n.getMessage('reindex_previewSummary', [
    String(nodes.length),
    String(willReindexCount),
    String(robotsIndexSkippedCount),
    String(notIndexableCount),
    robotsIndexMode,
  ]);
}

/**
 * Re-logs the cached preview summary after its robotsIndex option changes.
 * @param {boolean} includeRobotsIndexFalse
 * @returns {boolean} Whether a cached preview was available.
 */
export function updateCachedPreviewSummary(includeRobotsIndexFalse) {
  if (!cachedPreview) return false;

  const summary = formatPreviewSummary(cachedPreview.nodes, includeRobotsIndexFalse);
  cachedPreview.logger.log(
    'success',
    i18n.getMessage('reindex_previewUpdatedFromCache', [summary])
  );
  status.setStatus('idle', i18n.getMessage('reindex_statusPreviewReady'));
  status.setDetails(summary);
  return true;
}

/** @returns {boolean} Whether a cached preview was cleared. */
export function invalidateCachedPreview() {
  if (!cachedPreview) return false;
  cachedPreview = null;
  return true;
}

/**
 * Shows a short status message with the processed and indexed node counts as details.
 * @param {import('../../../api/types.js').StatusState} state
 * @param {string} messageKey - Locale key of the short status message.
 * @param {number} processedCount
 * @param {number} indexedCount
 */
function setProgressStatus(state, messageKey, processedCount, indexedCount) {
  status.setStatus(state, i18n.getMessage(messageKey));
  status.setDetails(
    i18n.getMessage('reindex_processedIndexedCounts', [
      String(processedCount),
      String(indexedCount),
    ])
  );
}

/**
 * Reindexes a node if it's indexable, otherwise just logs that it's being skipped.
 *
 * @param {number} tabId - ID of the tab in which the request runs.
 * @param {string} origin - Sitevision origin.
 * @param {DiscoveredNode} node - Node to conditionally reindex.
 * @param {string} csrfToken - CSRF token required by the Edit API.
 * @param {import('../../../api/types.js').Logger} logger - Logger for diagnostic output.
 * @param {boolean} includeRobotsIndexFalse - Whether to override a false robotsIndex value.
 * @param {() => Promise<boolean>} waitBeforeReindexCall - Paces Edit API calls and reports cancellation.
 * @returns {Promise<boolean>} True if the node was actually reindexed.
 */
async function maybeReindexNode(
  tabId,
  origin,
  node,
  csrfToken,
  logger,
  includeRobotsIndexFalse,
  waitBeforeReindexCall
) {
  const decision = getIndexingDecision(node, includeRobotsIndexFalse);
  if (decision !== 'index') {
    const reason =
      decision === 'not-indexable'
        ? i18n.getMessage('reindex_notIndexableReason')
        : i18n.getMessage('reindex_robotsIndexFalseReason');
    const traversal = TRAVERSABLE_NODE_TYPES.includes(node.type)
      ? i18n.getMessage('reindex_traversingChildren')
      : i18n.getMessage('reindex_notTraversingChildren');
    logger.log(
      'info',
      i18n.getMessage('reindex_notReindexingNode', [
        node.displayName,
        node.id,
        node.type,
        reason,
        traversal,
      ])
    );
    return false;
  }

  if (!(await waitBeforeReindexCall())) return false;
  logger.log(
    'info',
    i18n.getMessage('reindex_reindexingNode', [node.displayName, node.id, node.type])
  );
  await reindexSingleNode(tabId, origin, node.id, csrfToken);
  logger.append(i18n.getMessage('reindex_okArrow'));
  return true;
}

/**
 * Runs a depth-first reindex of a Sitevision node tree.
 *
 * If a completed preview for the same tab/origin/root/model is cached, that discovered node list is
 * replayed directly instead of re-walking the tree, so a user can trust that what they previewed
 * is exactly what gets reindexed. Sub nodes are otherwise listed via the selected REST API model;
 * reindexing itself still goes through the internal Edit API. Traversable node types
 * that are not indexable are visited to reach their children. Indexable nodes with
 * `robotsIndex: false` are skipped unless the caller enables the override.
 *
 * @param {ReindexQueueParams} params - Traversal parameters.
 * @returns {Promise<'completed' | 'completed-with-failures' | 'cancelled' | 'stopped'>} How the
 *   operation finished; `completed-with-failures` means it reached the end but some reindex
 *   requests failed, and `stopped` means repeated reindex request failures ended it early.
 */
export async function runReindexQueue({
  tabId,
  origin,
  rootNode,
  csrfToken,
  logger,
  includeRobotsIndexFalse = false,
  includeUnpublished = false,
  reindexDelayMs = DEFAULT_REINDEX_DELAY_MS,
  apiDelayMs = DEFAULT_API_DELAY_MS,
}) {
  if (typeof rootNode.id !== 'string') {
    throw new Error(i18n.getMessage('reindex_rootIdMissing'));
  }

  const rootNodeId = rootNode.id;
  const rootExcluded = rootNode.published === false && !includeUnpublished;

  const preview =
    cachedPreview?.tabId === tabId &&
    cachedPreview?.origin === origin &&
    cachedPreview?.rootNodeId === rootNodeId &&
    cachedPreview?.includeUnpublished === includeUnpublished
      ? cachedPreview
      : null;
  cachedPreview = null;

  let processedCount = 0;
  let indexedCount = 0;
  let failedCount = 0;
  let consecutiveFailures = 0;
  let stopAfterFailures = false;
  /** @type {string[]} */
  const failedNodes = [];
  const waitBeforeReindexCall = createCallDelay(reindexDelayMs);

  /** @param {DiscoveredNode} node */
  const indexNode = async (node) => {
    try {
      const wasIndexed = await maybeReindexNode(
        tabId,
        origin,
        node,
        csrfToken,
        logger,
        includeRobotsIndexFalse,
        waitBeforeReindexCall
      );
      if (wasIndexed) consecutiveFailures = 0;
      return wasIndexed;
    } catch (error) {
      if (!(error instanceof ReindexHttpError)) throw error;
      if ([401, 403, 429].includes(error.status)) throw error;

      failedCount++;
      consecutiveFailures++;
      failedNodes.push(node.id);
      logger.log(
        'error',
        i18n.getMessage('reindex_nodeFailed', [node.displayName, node.id, error.message])
      );
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) stopAfterFailures = true;
      return false;
    }
  };

  /** @param {boolean} wasIndexed */
  function recordProgress(wasIndexed) {
    if (wasIndexed) indexedCount++;
    processedCount++;
    setProgressStatus('running', 'reindex_statusReindexing', processedCount, indexedCount);
  }

  /** @type {'completed' | 'cancelled'} */
  let reason;

  try {
    if (rootExcluded) {
      logger.log('warn', i18n.getMessage('reindex_unpublishedRootSkipped'));
      reason = isCancelled ? 'cancelled' : 'completed';
    } else if (preview) {
      logger.log('info', i18n.getMessage('reindex_reusingPreview', [String(preview.nodes.length)]));
      reason = 'completed';

      for (const node of preview.nodes) {
        if (isCancelled || stopAfterFailures) {
          reason = 'cancelled';
          break;
        }

        const wasIndexed = await indexNode(node);
        if (isCancelled) {
          reason = 'cancelled';
          break;
        }
        recordProgress(wasIndexed);
      }
    } else {
      logger.log('info', i18n.getMessage('reindex_fetchingRootChildren', [rootNodeId]));

      ({ reason } = await walkReindexTree(
        { tabId, origin, rootNode, includeUnpublished, apiDelayMs },
        async (node) => {
          if (stopAfterFailures) return;
          const wasIndexed = await indexNode(node);
          if (!isCancelled) recordProgress(wasIndexed);
        },
        () => stopAfterFailures
      ));
    }
  } finally {
    if (failedCount > 0) {
      logger.log('warn', i18n.getMessage('reindex_failedNodes', [failedNodes.join(', ')]));
    }
  }

  if (stopAfterFailures) {
    logger.log(
      'error',
      i18n.getMessage('reindex_reindexStoppedAfterFailures', [String(MAX_CONSECUTIVE_FAILURES)])
    );
    setProgressStatus('error', 'reindex_statusReindexStopped', processedCount, indexedCount);
    return 'stopped';
  }
  if (reason === 'cancelled') {
    logger.log('warn', i18n.getMessage('reindex_reindexCancelled'));
    setProgressStatus('warn', 'reindex_statusReindexCancelled', processedCount, indexedCount);
    return 'cancelled';
  }
  if (failedCount > 0) {
    logger.log(
      'warn',
      i18n.getMessage('reindex_reindexFinishedWithFailures', [
        String(processedCount),
        String(indexedCount),
        String(failedCount),
      ])
    );
    setProgressStatus(
      'warn',
      'reindex_statusReindexCompletedWithFailures',
      processedCount,
      indexedCount
    );
    return 'completed-with-failures';
  }
  logger.log(
    'success',
    i18n.getMessage('reindex_reindexFinished', [String(processedCount), String(indexedCount)])
  );
  setProgressStatus('success', 'reindex_statusReindexCompleted', processedCount, indexedCount);
  return 'completed';
}

/**
 * @typedef {Object} PreviewQueueParams
 * @property {number} tabId - ID of the tab containing the Sitevision page.
 * @property {string} origin - Sitevision origin.
 * @property {RootNode} rootNode - Normalized root node.
 * @property {import('../../../api/types.js').Logger} logger - Logger for diagnostic output.
 * @property {boolean} includeRobotsIndexFalse - Include eligible nodes with robotsIndex false.
 * @property {boolean} includeUnpublished - Discover nodes using the offline model.
 * @property {number | (() => number)} apiDelayMs - Delay between REST child-list API calls.
 */

/**
 * Walks the node tree without reindexing anything, reporting every node that `runReindexQueue`
 * would visit and whether it would actually be reindexed. Costs the same number of REST list
 * calls as a real run - only the Edit API reindex calls are skipped.
 *
 * When the walk completes fully, the discovered node list is cached so a subsequent
 * `runReindexQueue` call for the same tab/origin/root/model replays it instead of re-walking.
 *
 * @param {PreviewQueueParams} params - Traversal parameters.
 * @returns {Promise<{ nodes: DiscoveredNode[], reason: 'completed' | 'cancelled' }>} Discovered nodes and why the walk stopped.
 */
export async function previewReindexQueue({
  tabId,
  origin,
  rootNode,
  logger,
  includeRobotsIndexFalse = false,
  includeUnpublished = false,
  apiDelayMs = DEFAULT_API_DELAY_MS,
}) {
  if (typeof rootNode.id !== 'string') {
    throw new Error(i18n.getMessage('reindex_rootIdMissing'));
  }

  const rootNodeId = rootNode.id;
  const rootExcluded = rootNode.published === false && !includeUnpublished;
  cachedPreview = null;
  logger.log('info', i18n.getMessage('reindex_previewingReindexTree', [rootNodeId]));

  /** @type {DiscoveredNode[]} */
  const nodes = [];

  /** @type {'completed' | 'cancelled'} */
  let reason;
  if (rootExcluded) {
    logger.log('warn', i18n.getMessage('reindex_unpublishedRootSkipped'));
    reason = isCancelled ? 'cancelled' : 'completed';
  } else {
    ({ reason } = await walkReindexTree(
      { tabId, origin, rootNode, includeUnpublished, apiDelayMs },
      (node) => {
        const decision = getIndexingDecision(node, includeRobotsIndexFalse);
        const label =
          decision === 'index'
            ? i18n.getMessage('reindex_previewIndexLabel')
            : decision === 'robotsIndex'
              ? i18n.getMessage('reindex_previewRobotsLabel')
              : i18n.getMessage('reindex_previewNotIndexableLabel');
        nodes.push(node);
        logger.log('info', `${label} ${node.displayName} (${node.id}, ${node.type})`);
      }
    ));
  }

  if (reason === 'cancelled') {
    logger.log('warn', i18n.getMessage('reindex_previewCancelled'));
    status.setStatus('warn', i18n.getMessage('reindex_statusPreviewCancelled'));
    status.setDetails(i18n.getMessage('reindex_discoveredNodes', [String(nodes.length)]));
  } else if (reason === 'completed') {
    cachedPreview = { tabId, origin, rootNodeId, includeUnpublished, nodes, logger };
    const summary = formatPreviewSummary(nodes, includeRobotsIndexFalse);
    logger.log('success', i18n.getMessage('reindex_discoveryComplete', [summary]));
    status.setStatus('idle', i18n.getMessage('reindex_statusPreviewReady'));
    status.setDetails(summary);
  }

  return { nodes, reason };
}
