import { i18n } from '../../../api/index.js';

/** @typedef {import('../../../api/types.js').NodeProperties} NodeProperties */

/**
 * Converts the reindex root's REST properties into the node used by the reindex queue.
 *
 * @param {NodeProperties} properties - Properties of the root node.
 * @returns {import('./types.js').RootNode}
 * @throws {Error} When the published status is neither a boolean nor missing.
 */
export function toRootNode(properties) {
  if (properties.published != null && typeof properties.published !== 'boolean') {
    throw new Error(i18n.getMessage('reindex_invalidPublishedStatus'));
  }
  return {
    // Strip a suffix such as "_sitePage" from the UUID.
    id: properties['jcr:uuid'].split('_')[0],
    type: properties['jcr:primaryType'],
    displayName: properties.displayName ?? '',
    robotsIndex: properties.robotsIndex !== false,
    published: properties.published ?? undefined,
  };
}
