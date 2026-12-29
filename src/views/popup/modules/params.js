import { dom, errors, i18n, sessionParams, targetTab } from '../../../api/index.js';

/** @typedef {{ profiling: boolean, jsdebug: boolean, slimrender: boolean }} SessionParamStates */

/**
 * Detects the active session parameters from the rendered page. Runs in the target tab, so it
 * must be self-contained.
 * @returns {SessionParamStates}
 */
function detectSessionParams() {
  const isProfiling = [...document.querySelectorAll('body table th')].some(
    (th) => th.textContent?.trim() === 'Profiling results'
  );
  // Jsdebug serves unminified assets, so it is on when no minified assets are present.
  const minifiedAssetsSelector = [
    'script[src$="/sv-template-asset.js"]',
    'link[href$="/sv-template-asset.css"]',
    'script[src$="/webapp-assets.js"]',
  ].join(', ');
  const isJsdebug = document.querySelectorAll(minifiedAssetsSelector).length === 0;
  const isSlimrender =
    document.querySelectorAll('head link[as="script"][href$="slim.js"]').length > 0;

  return { profiling: isProfiling, jsdebug: isJsdebug, slimrender: isSlimrender };
}

/**
 * @param {chrome.tabs.Tab} tab - The active tab.
 * @param {import('../../../api/types.js').SitevisionMode} sitevisionMode
 */
export async function initParamButtons(tab, sitevisionMode) {
  if (sitevisionMode !== 'online') {
    console.info('Skipping initalization of parameters in popup');
    return;
  }

  /** @type {Array<{ element: HTMLInputElement, param: string, key: keyof SessionParamStates }>} */
  const toggles = [
    { element: dom.getRequiredElement('#toggle-profiling'), param: 'profiling', key: 'profiling' },
    { element: dom.getRequiredElement('#toggle-jsdebug'), param: 'jsdebug', key: 'jsdebug' },
    {
      element: dom.getRequiredElement('#toggle-slimrender'),
      param: 'slimRender',
      key: 'slimrender',
    },
  ];

  const tabId = tab?.id;
  if (typeof tabId !== 'number') {
    throw new Error(i18n.getMessage('popup_noActiveTabSessionParameters'));
  }
  /** @type {number} */
  const targetTabId = tabId;

  /** @returns {Promise<SessionParamStates>} */
  async function getSessionParamStates() {
    const result = await targetTab.executeScript(targetTabId, detectSessionParams);
    if (!result) {
      throw new Error(i18n.getMessage('popup_sessionParameterNoResult'));
    }
    return result;
  }

  /**
   * Binds a session parameter checkbox with UI loading states,
   * error rollback, and tab reloading.
   *
   * @param {HTMLInputElement} checkbox
   * @param {string} paramKey
   */
  function bindSessionToggle(checkbox, paramKey) {
    checkbox.addEventListener('click', async () => {
      checkbox.disabled = true;
      checkbox.indeterminate = true; // Note: This is purely a visual change.

      const targetState = checkbox.checked;
      try {
        const success = await sessionParams.updateSessionWithParam(paramKey, targetState);

        if (success) {
          await targetTab.reloadInvocationTab(tab);
        } else {
          // Revert GUI state if the network request failed
          checkbox.checked = !targetState;
        }
      } catch (error) {
        checkbox.checked = !targetState;
        dom.getRequiredElement('#error').textContent = i18n.getMessage('common_errorPrefix', [
          errors.messageOf(error),
        ]);
      } finally {
        checkbox.indeterminate = false; // Note: This is purely a visual change.
        checkbox.disabled = false;
      }
    });
  }

  const sessionStates = await getSessionParamStates();
  for (const { element, param, key } of toggles) {
    element.checked = Boolean(sessionStates[key]);
    element.disabled = false;
    bindSessionToggle(element, param);
  }
}
