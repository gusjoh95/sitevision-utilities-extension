/**
 * @returns {{ origin: string, anchorTabId: string, siteId: string, version: import('../../../api/types.js').ModelVersion }}
 */
export function getSearchContext() {
  const params = new URLSearchParams(window.location.search);
  return {
    origin: params.get('origin') ?? '',
    anchorTabId: params.get('anchorTabId') ?? '',
    siteId: params.get('siteId') ?? '',
    version: params.get('version') === '0' ? '0' : '1',
  };
}
