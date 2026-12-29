import { messageOf } from '../errors.js';
import { executeScript, getInvocationTab } from '../browser/targetTab.js';

/**
 * Requests a page in the target tab. A missing page still applies the session parameter.
 * Injected into the target tab, so it must stay self-contained.
 * @param {string} url
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
async function requestSessionUrl(url) {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'text/plain' },
    });
    if (!response.ok && response.status !== 404) {
      return {
        ok: false,
        error: `HTTP ${response.status} ${response.statusText}`.trim(),
      };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Updates a session state on the active page by making a GET request with a query parameter.
 *
 * @param {string} param - The query parameter name to set.
 * @param {boolean} value - The boolean state value for the parameter.
 * @returns {Promise<boolean>} True if the request succeeds or lands on a valid Sitevision view; otherwise false.
 * @throws {Error} If `param` is empty or `value` is not a boolean.
 */
export async function updateSessionWithParam(param, value) {
  if (!param || typeof value !== 'boolean') {
    throw new Error('Missing param or value when trying to update session');
  }

  const tab = await getInvocationTab();
  if (!tab?.id || !tab?.url) return false;

  const pageUrl = new URL(tab.url);
  pageUrl.searchParams.set(param, String(value));

  let errorMessage;
  try {
    const result = await executeScript(tab.id, requestSessionUrl, [pageUrl.toString()]);
    if (result?.ok) return true;
    errorMessage = result?.error || 'Unknown script execution error';
  } catch (error) {
    errorMessage = messageOf(error);
  }
  console.error(`Error updating session with param "${param}" in tab ${tab.id}: ${errorMessage}`);
  return false;
}
