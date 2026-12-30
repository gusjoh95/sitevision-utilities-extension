import { i18n, targetTab } from '../../../api/index.js';

export class ReindexHttpError extends Error {
  /** @param {number} status */
  constructor(status) {
    super(i18n.getMessage('reindex_reindexHttpFailure', [String(status)]));
    this.name = 'ReindexHttpError';
    this.status = status;
  }
}

/**
 * Triggers reindex on a single node via the Sitevision Edit API.
 *
 * @param {number} tabId - ID of the tab in which the request runs.
 * @param {string} origin - Sitevision origin.
 * @param {string} nodeId - Node to reindex.
 * @param {string} csrfToken - CSRF token required by the Edit API.
 * @returns {Promise<import('../../../api/types.js').FetchResult>} The API response.
 */
export async function reindexSingleNode(tabId, origin, nodeId, csrfToken) {
  const id = encodeURIComponent(nodeId);
  const url = `${origin}/edit-api/1/${id}/${id}/reindexNode/${id}`;

  const res = await targetTab.fetch(tabId, url, {
    reqOptions: {
      method: 'PUT',
      headers: { 'x-csrf-token': csrfToken },
    },
  });
  if (!res.ok) throw new ReindexHttpError(res.status);

  return res;
}
