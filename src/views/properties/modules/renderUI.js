import {
  dom,
  errors,
  i18n,
  jsonRenderer,
  options,
  sitevisionRest,
  spinner,
  targetPermissions,
} from '../../../api/index.js';
import { getCurrentState } from './getCurrentState.js';

/** @typedef {import('./endpointOptions.js').ApiEndpoint} ApiEndpoint */
/** @typedef {import('../../../api/types.js').ModelVersion} ModelVersion */
/** @typedef {import('../../../api/types.js').JsonValue} JsonValue */

/** @type {boolean} */
let useSyntaxHighlighting;
/** @type {HTMLPreElement} */
let preElem;
/** @type {HTMLButtonElement} */
let copyButtonTemplate;
/** @type {HTMLElement} */
let errorElem;
let currentPropertiesText = '';
let activeNavigationId = 0;

/**
 * Identifies an error response returned by the properties view's request handling.
 * @param {JsonValue} value
 * @returns {value is { error: JsonValue, message?: JsonValue }}
 */
function isErrorResponse(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'error' in value &&
    Boolean(value.error)
  );
}

/**
 * Returns the current properties JSON or status text shown in the view.
 * @returns {string}
 */
export function getCurrentPropertiesText() {
  return currentPropertiesText;
}

/**
 * Loads rendering preferences and installs JSON interaction handlers.
 * @returns {Promise<void>}
 */
export async function initRenderUI() {
  useSyntaxHighlighting = await options.getSyncedOption('useSyntaxHighlighting');
  preElem = dom.getRequiredElement('.json-holder pre');
  copyButtonTemplate = dom.getRequiredElement('#json-id-copy-template');
  errorElem = dom.getRequiredElement('#error');

  if (useSyntaxHighlighting) {
    // Event Delegation: Set up click listener once on the parent container
    preElem.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) {
        return;
      }

      if (jsonRenderer.handleCopyClick(event)) {
        return;
      }

      const target = event.target.closest('.json-id');
      if (target) {
        const nextNode = target.textContent.replace(/"/g, '');
        void navigateToNode(nextNode).catch((error) => {
          currentPropertiesText = i18n.getMessage('common_errorPrefix', [errors.messageOf(error)]);
          preElem.textContent = currentPropertiesText;
        });
      }
    });

    preElem.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.target instanceof Element)) {
        return;
      }

      const target = /** @type {HTMLElement | null} */ (
        event.target.closest('.json-id[role="link"]')
      );
      if (target) {
        event.preventDefault();
        target.click();
      }
    });
  }
}

/**
 * Renders a REST response or an error message in the properties view.
 * @param {JsonValue} data - JSON response data returned by the selected REST endpoint.
 * @param {{ origin: string, version: ModelVersion, node: string, anchorTabId: string, endpoint: ApiEndpoint }} state - Current properties view route.
 * @returns {void}
 */
export function renderUI(data, state) {
  document.title = `${state.origin}/rest-api/1/${state.version}/${state.node}/${state.endpoint}`;

  if (!data) {
    currentPropertiesText = i18n.getMessage('properties_noDataToRender');
    preElem.textContent = currentPropertiesText;
    return;
  }

  if (isErrorResponse(data)) {
    const error = String(data.error);
    const errorLabel =
      error === 'API Error'
        ? i18n.getMessage('properties_apiError')
        : error === 'Fetch failed'
          ? i18n.getMessage('properties_fetchFailed')
          : error;
    const message = 'message' in data ? String(data.message) : 'undefined';
    currentPropertiesText = `${errorLabel}: ${message}`;
    preElem.textContent = currentPropertiesText;
    return;
  }

  errorElem.textContent = '';
  currentPropertiesText = JSON.stringify(data, null, 2) ?? '';

  if (!useSyntaxHighlighting) {
    preElem.textContent = currentPropertiesText;
    return;
  }

  preElem.replaceChildren(jsonRenderer.highlight(data));
  const nodeIds = /** @type {NodeListOf<HTMLSpanElement>} */ (preElem.querySelectorAll('.json-id'));
  for (const nodeId of nodeIds) {
    nodeId.setAttribute('role', 'link');
    nodeId.tabIndex = 0;
  }
  jsonRenderer.addCopyButtons(preElem, copyButtonTemplate);
}

/**
 * Shows the request URL for the route and records it in the browser history.
 * @param {{ origin: string, version: ModelVersion, node: string, anchorTabId: string, endpoint: ApiEndpoint }} state
 * @param {"push" | "replace" | "none"} historyAction
 * @returns {void}
 */
function updateRoute(state, historyAction) {
  const requestUrl = sitevisionRest.getNodeEndpointUrl(state.origin, state.node, {
    modelVersion: state.version,
    endpoint: state.endpoint,
  }).href;
  const requestUrlLink = /** @type {HTMLAnchorElement} */ (dom.getRequiredElement('#request-url'));
  requestUrlLink.href = requestUrl;
  requestUrlLink.textContent = requestUrl;

  const url = `${window.location.pathname}?${new URLSearchParams(state).toString()}`;
  let historyIndex = window.history.state?.index ?? 0;
  if (historyAction === 'push') {
    historyIndex += 1;
    sessionStorage.setItem('maxHistoryIndex', String(historyIndex));
  }
  const historyState = {
    index: historyIndex,
    node: state.node,
    version: state.version,
    endpoint: state.endpoint,
  };
  if (historyAction === 'push') {
    window.history.pushState(historyState, '', url);
  } else {
    window.history.replaceState(historyState, '', url);
  }
  window.dispatchEvent(new CustomEvent('nodeChanged'));
}

/**
 * Shows the loading text while keeping the previous height, so the layout does not jump.
 * @returns {void}
 */
function showLoading() {
  errorElem.textContent = '';
  preElem.style.minHeight = `${preElem.getBoundingClientRect().height}px`;
  preElem.textContent = i18n.getMessage('common_loading');
  currentPropertiesText = i18n.getMessage('common_loading');
}

/**
 * Converts a failed request into the error response rendered by `renderUI`. An error message that
 * is a JSON payload from the API is shown pretty-printed.
 * @param {string} message
 * @returns {{ error: string, message: string }}
 */
function toErrorResponse(message) {
  try {
    return { error: 'API Error', message: JSON.stringify(JSON.parse(message), null, 2) };
  } catch {
    return { error: 'Fetch failed', message };
  }
}

/**
 * Loads a node's properties and updates the current route and browser history.
 * @param {string} nextNode - ID of the node to display.
 * @param {{ version?: ModelVersion, endpoint?: ApiEndpoint, historyAction?: "push" | "replace" | "none" }} [navigationOptions={}] - Optional route overrides and history behavior.
 * @returns {Promise<boolean>} Whether this navigation remained current and completed.
 */
export async function navigateToNode(nextNode, navigationOptions = {}) {
  const navigationId = ++activeNavigationId;
  const { version, endpoint, historyAction = 'push' } = navigationOptions;
  const state = getCurrentState();
  state.node = nextNode;
  state.version = version ?? state.version;
  state.endpoint = endpoint ?? state.endpoint;

  updateRoute(state, historyAction);
  showLoading();

  try {
    await targetPermissions.assertTargetTabAccessible(Number(state.anchorTabId), state.origin);
    if (navigationId !== activeNavigationId) {
      return false;
    }

    const res = await spinner.withDeferredSpinner(
      () =>
        sitevisionRest.fetchNodeResource(Number(state.anchorTabId), state.origin, state.node, {
          modelVersion: state.version,
          endpoint: state.endpoint,
        }),
      {
        spinnerEl: dom.getRequiredElement('#spinner'),
        delayMs: 250,
      }
    );

    if (navigationId !== activeNavigationId) {
      return false;
    }

    renderUI(/** @type {JsonValue} */ (res), state);
  } catch (error) {
    if (navigationId !== activeNavigationId) {
      return false;
    }

    const targetAccessErrorMessage = targetPermissions.getTargetAccessErrorMessage(error);
    if (targetAccessErrorMessage) {
      errorElem.textContent = i18n.getMessage('common_warningPrefix', [targetAccessErrorMessage]);
      renderUI(
        {
          error: i18n.getMessage('common_targetAccessUnavailable'),
          message: targetAccessErrorMessage,
        },
        state
      );
      return true;
    }

    renderUI(toErrorResponse(errors.messageOf(error)), state);
  } finally {
    if (navigationId === activeNavigationId) {
      preElem.style.removeProperty('min-height');
    }
  }

  return navigationId === activeNavigationId;
}
