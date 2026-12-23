/** Default REST endpoint displayed by the properties view. */
export const DEFAULT_API_ENDPOINT = 'properties';

/** Maps supported REST endpoints to their localization message keys. */
export const API_ENDPOINTS = {
  [DEFAULT_API_ENDPOINT]: 'properties_properties',
  nodes: 'properties_endpointNodes',
  contentnodes: 'properties_endpointContentNodes',
};

/** @typedef {keyof typeof API_ENDPOINTS} ApiEndpoint */

/**
 * Checks whether a value is a supported properties API endpoint.
 * @param {unknown} endpoint - Value to validate.
 * @returns {endpoint is ApiEndpoint} True when the value is a supported endpoint key.
 */
export function isApiEndpoint(endpoint) {
  return typeof endpoint === 'string' && Object.hasOwn(API_ENDPOINTS, endpoint);
}
