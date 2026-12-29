import { dom, errors, i18n, targetPermissions, targetTab, theme } from '../../../api/index.js';
import { isApiEndpoint } from './endpointOptions.js';
import { initButtons } from './initButtons.js';
import { getCurrentState } from './getCurrentState.js';
import { getCurrentPropertiesText, initRenderUI, navigateToNode } from './renderUI.js';

/**
 * Resolves the navigation target for a history entry, preferring valid fields from the entry's
 * state and falling back to the restored URL.
 * @param {any} historyState
 */
function getHistoryTarget(historyState) {
  const urlState = getCurrentState();
  return {
    node: typeof historyState?.node === 'string' ? historyState.node : urlState.node,
    version:
      historyState?.version === '0' || historyState?.version === '1'
        ? historyState.version
        : urlState.version,
    endpoint: isApiEndpoint(historyState?.endpoint) ? historyState.endpoint : urlState.endpoint,
  };
}

/** Re-fetches the state represented by the restored URL on browser Back / Forward. */
function listenForHistoryNavigation() {
  window.addEventListener('popstate', (event) => {
    const { node, version, endpoint } = getHistoryTarget(event.state);
    void navigateToNode(node, { version, endpoint, historyAction: 'none' }).catch((error) => {
      dom.getRequiredElement('.json-holder pre').textContent = i18n.getMessage(
        'common_errorPrefix',
        [errors.messageOf(error)]
      );
    });
  });
}

/**
 * Returns the message explaining why the view cannot load, if its target is unusable.
 * @param {ReturnType<typeof getCurrentState>} state
 * @returns {string | undefined}
 */
function getTargetProblem(state) {
  if (!state.origin || !state.node || !state.anchorTabId) {
    return i18n.getMessage('properties_missingPropertiesParameters');
  }
  if (!targetTab.isValidTargetContext(state.origin, state.anchorTabId)) {
    return i18n.getMessage('common_errorPrefix', [i18n.getMessage('common_invalidViewContext')]);
  }
}

/**
 * Keeps route state in history, but never stores cached response data.
 * @param {ReturnType<typeof getCurrentState>} state
 */
function recordInitialHistoryEntry({ node, version, endpoint }) {
  const currentHistoryState = window.history.state;
  const hasHistoryIndex = typeof currentHistoryState?.index === 'number';
  window.history.replaceState(
    { index: hasHistoryIndex ? currentHistoryState.index : 0, node, version, endpoint },
    ''
  );
  if (!hasHistoryIndex) {
    sessionStorage.setItem('maxHistoryIndex', '0');
  }
}

// Entrypoint
/**
 * Initializes the properties view, restores navigation state, and loads the selected node.
 * @returns {Promise<void>}
 */
export async function initPropertiesView() {
  await initRenderUI();
  listenForHistoryNavigation();

  const state = getCurrentState();
  /** @type {HTMLLinkElement} */
  const jsonLinkElement = dom.getRequiredElement('#json-theme');
  theme.assignJsonTheme(jsonLinkElement);

  const targetProblem = getTargetProblem(state);
  if (targetProblem) {
    dom.getRequiredElement('.json-holder pre').textContent = targetProblem;
    return;
  }

  const errorElement = dom.getRequiredElement('#error');
  const unregisterTargetListener = targetPermissions.registerTargetPermissionListener({
    tabId: Number(state.anchorTabId),
    origin: state.origin,
    onLost: ({ message }) => {
      errorElement.textContent = i18n.getMessage('common_warningPrefix', [message]);
    },
  });
  window.addEventListener('pagehide', unregisterTargetListener, { once: true });

  recordInitialHistoryEntry(state);
  await initButtons(getCurrentPropertiesText, navigateToNode);
  await navigateToNode(state.node, { version: state.version, historyAction: 'replace' });
}
