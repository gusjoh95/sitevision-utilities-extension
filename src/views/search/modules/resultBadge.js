/** @typedef {'current' | 'stale' | 'searching' | 'unsent' | null} ResultBadge */

/**
 * Chooses the result badge from the search state and the form's current search key.
 *
 * @param {object} state
 * @param {boolean} state.targetLost - Whether access to the target tab was lost.
 * @param {string} state.activeKey - Key of the running search, or an empty string.
 * @param {string} state.lastResultKey - Key of the displayed results, or an empty string.
 * @param {string} state.failedKey - Key of the last failed search, or an empty string.
 * @param {string | undefined} currentKey - Key of the form's current values, if they are valid.
 * @returns {ResultBadge}
 */
export function getResultBadge({ targetLost, activeKey, lastResultKey, failedKey }, currentKey) {
  if (!targetLost && activeKey && currentKey === activeKey) return 'searching';
  if (lastResultKey) {
    const stale = targetLost || currentKey !== lastResultKey || currentKey === failedKey;
    return stale ? 'stale' : 'current';
  }
  if (!targetLost && activeKey) return 'unsent';
  return null;
}
