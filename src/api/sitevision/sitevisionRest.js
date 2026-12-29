import * as targetTab from '../browser/targetTab.js';
import { getMessage } from '../extension/i18n.js';

/**
 * @typedef {Object} NodeNode
 * @property {string} id
 * @property {string} type
 * @property {{ robotsIndex?: boolean | null, displayName?: string | null } | null} [properties]
 */
/** @typedef {{ 'jcr:uuid': string, 'jcr:primaryType': string, displayName?: string, robotsIndex?: boolean, published?: boolean | null }} NodeProperties */
/** @typedef {'0' | '1'} ModelVersion */
/**
 * @typedef {Object} SearchOptions
 * @property {string} query
 * @property {string} [filterQuery]
 * @property {number} limit
 * @property {string[]} [fields]
 * @property {{ name: string, desc: boolean }[]} [sortFields]
 */

/** @type {readonly ['properties', 'nodes', 'contentnodes']} */
export const NODE_ENDPOINTS = Object.freeze(['properties', 'nodes', 'contentnodes']);

/** @typedef {typeof NODE_ENDPOINTS[number]} NodeEndpoint */

/**
 * @param {unknown} endpoint
 * @returns {endpoint is NodeEndpoint}
 */
function isNodeEndpoint(endpoint) {
  return (
    typeof endpoint === 'string' &&
    NODE_ENDPOINTS.some((supportedEndpoint) => supportedEndpoint === endpoint)
  );
}

/**
 * @param {unknown} endpoint
 * @returns {asserts endpoint is NodeEndpoint}
 */
function assertNodeEndpoint(endpoint) {
  if (!isNodeEndpoint(endpoint)) {
    throw new Error(
      `Unsupported node endpoint "${endpoint}". Supported endpoints: ${NODE_ENDPOINTS.join(', ')}.`
    );
  }
}

/**
 * Error returned for an unsuccessful Sitevision Model REST API response.
 * @property {number} status - HTTP status code from the response.
 */
export class RestApiError extends Error {
  /** @param {number} status - HTTP status code from the response. */
  constructor(status) {
    const messageKey = status === 401 || status === 403 ? 'rest_accessDenied' : 'rest_apiError';
    super(getMessage(messageKey, [String(status)]));
    this.name = 'RestApiError';
    this.status = status;
  }
}

/**
 * Throws a concise error for an unsuccessful REST API response.
 * @param {{ ok: boolean, status: number }} response
 */
function assertOk(response) {
  if (response.ok) return;
  throw new RestApiError(response.status);
}

/**
 * @param {number} tabId
 * @param {URL} url
 * @returns {Promise<unknown>}
 */
async function fetchJson(tabId, url) {
  const response = await targetTab.fetch(tabId, url.toString(), { responseType: 'json' });
  assertOk(response);
  return response.data;
}

/**
 * Fetches a node resource from the selected REST endpoint.
 * @param {number} tabId
 * @param {string} origin
 * @param {string} nodeId
 * @param {{ modelVersion: ModelVersion, endpoint: NodeEndpoint }} options
 * @returns {Promise<unknown>}
 */
export async function fetchNodeResource(tabId, origin, nodeId, { modelVersion, endpoint }) {
  return fetchJson(tabId, getNodeEndpointUrl(origin, nodeId, { modelVersion, endpoint }));
}

/**
 * Fetches a node's properties through the Sitevision Model REST API.
 * @param {number} tabId
 * @param {string} origin
 * @param {string} nodeId
 * @param {{ modelVersion: ModelVersion }} options
 * @returns {Promise<NodeProperties>}
 */
export async function fetchNodeProperties(tabId, origin, nodeId, { modelVersion }) {
  const data = await fetchNodeResource(tabId, origin, nodeId, {
    modelVersion,
    endpoint: 'properties',
  });
  return /** @type {NodeProperties} */ (data);
}

/**
 * Builds the URL for the selected REST endpoint on a node.
 * @param {string} origin
 * @param {string} nodeId
 * @param {{ modelVersion: ModelVersion, endpoint: NodeEndpoint }} options
 * @returns {URL}
 */
export function getNodeEndpointUrl(origin, nodeId, { modelVersion, endpoint }) {
  assertNodeEndpoint(endpoint);
  return new URL(`/rest-api/1/${modelVersion}/${encodeURIComponent(nodeId)}/${endpoint}`, origin);
}

/**
 * @param {unknown} value
 * @returns {value is NodeNode}
 */
function isNodeNode(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    !('type' in value) ||
    typeof value.type !== 'string' ||
    !value.type.trim()
  ) {
    return false;
  }

  if (!('properties' in value) || value.properties == null) return true;
  const properties = value.properties;
  if (typeof properties !== 'object' || Array.isArray(properties)) return false;
  if (
    'robotsIndex' in properties &&
    properties.robotsIndex != null &&
    typeof properties.robotsIndex !== 'boolean'
  ) {
    return false;
  }
  return (
    !('displayName' in properties) ||
    properties.displayName == null ||
    typeof properties.displayName === 'string'
  );
}

/**
 * Fetches a node's direct children through the Sitevision Model REST API.
 * @param {number} tabId
 * @param {string} origin
 * @param {string} nodeId
 * @param {{ modelVersion: ModelVersion, includes: string[], properties: string[] }} options
 * @returns {Promise<NodeNode[]>}
 */
export async function fetchNodeNodes(
  tabId,
  origin,
  nodeId,
  { modelVersion, includes, properties }
) {
  const url = getNodeEndpointUrl(origin, nodeId, { modelVersion, endpoint: 'nodes' });
  url.searchParams.set('format', 'json');
  url.searchParams.set('json', JSON.stringify({ includes, properties }));

  const data = await fetchJson(tabId, url);
  if (!Array.isArray(data)) {
    throw new Error(getMessage('rest_invalidChildResponse', [nodeId]));
  }
  const index = data.findIndex((node) => !isNodeNode(node));
  if (index !== -1) {
    throw new Error(getMessage('rest_invalidChildNode', [String(index), nodeId]));
  }
  return /** @type {NodeNode[]} */ (data);
}

/**
 * Fetches a search index's results using a Solr query.
 * @param {number} tabId
 * @param {string} origin
 * @param {string} indexId
 * @param {SearchOptions & { modelVersion: ModelVersion }} options
 * @returns {Promise<unknown>}
 */
export async function searchIndex(tabId, origin, indexId, options) {
  return fetchJson(tabId, getSearchIndexUrl(origin, indexId, options));
}

/**
 * Builds the URL for a search index query.
 * @param {string} origin
 * @param {string} indexId
 * @param {SearchOptions & { modelVersion: ModelVersion }} options
 * @returns {URL}
 */
export function getSearchIndexUrl(
  origin,
  indexId,
  { modelVersion, query, filterQuery, limit, fields, sortFields }
) {
  const url = new URL(`/rest-api/1/${modelVersion}/${encodeURIComponent(indexId)}/search`, origin);
  url.searchParams.set('format', 'json');
  url.searchParams.set('json', JSON.stringify({ query, filterQuery, limit, fields, sortFields }));
  return url;
}
