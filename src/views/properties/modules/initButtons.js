import { dom, errors, i18n, options } from '../../../api/index.js';
import { API_ENDPOINTS, isApiEndpoint } from './endpointOptions.js';
import { getCurrentState } from './getCurrentState.js';

/** @typedef {import('./endpointOptions.js').ApiEndpoint} ApiEndpoint */
/** @typedef {import('../../../api/types.js').ModelVersion} ModelVersion */

/** @returns {HTMLLabelElement[]} A labelled radio button for each REST endpoint. */
function createEndpointRadios() {
  return Object.entries(API_ENDPOINTS).map(([value, text]) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'endpoint';
    radio.value = value;
    label.append(radio, document.createTextNode(i18n.getMessage(text)));
    return label;
  });
}

/**
 * Initializes the properties-page control buttons.
 * @param {() => string} getPropertiesText
 * @param {(node: string, navigationOptions?: { version?: ModelVersion, endpoint?: ApiEndpoint, historyAction?: 'push' | 'replace' | 'none' }) => Promise<boolean>} navigateToNode
 */
export async function initButtons(getPropertiesText, navigateToNode) {
  /** @type {HTMLPreElement} */
  const preElem = dom.getRequiredElement('.json-holder pre');
  /** @type {HTMLButtonElement} */
  const backBtn = dom.getRequiredElement('#back');
  /** @type {HTMLButtonElement} */
  const forwardBtn = dom.getRequiredElement('#forward');
  /** @type {HTMLButtonElement} */
  const copyBtn = dom.getRequiredElement('#copy');
  /** @type {HTMLButtonElement} */
  const wrapBtn = dom.getRequiredElement('#wrap');
  const actionError = dom.getRequiredElement('#properties-action-error');
  const versionSelector = dom.getRequiredElement('#model-version-selector');
  /** @type {NodeListOf<HTMLInputElement>} */
  const versionRadios = versionSelector.querySelectorAll('input[name="version"]');
  const propertiesTitle = dom.getRequiredElement('#properties-title');
  const endpointSelector = dom.getRequiredElement('#endpoint-selector');
  endpointSelector.append(...createEndpointRadios());
  /** @type {NodeListOf<HTMLInputElement>} */
  const endpointRadios = endpointSelector.querySelectorAll('input[name="endpoint"]');

  const propertiesWordWrapPromise = options.getLocalOption('propertiesWordWrap');

  /**
   * Applies the word-wrap state to the rendered JSON area and the wrap button.
   * @param {boolean} isActive
   */
  function applyWrapState(isActive) {
    wrapBtn.setAttribute('aria-pressed', String(isActive));
    preElem.classList.toggle('wrap', isActive);
  }

  /**
   * Applies the selected REST API version to its radio group.
   * @param {ModelVersion} version
   */
  function applyVersionState(version) {
    for (const radio of versionRadios) {
      radio.checked = radio.value === version;
    }
  }

  /**
   * Applies the selected REST endpoint to the radio group.
   * @param {ApiEndpoint} endpoint
   */
  function applyEndpointState(endpoint) {
    for (const radio of endpointRadios) {
      radio.checked = radio.value === endpoint;
    }
    propertiesTitle.textContent = i18n.getMessage(API_ENDPOINTS[endpoint]);
  }

  /**
   * Updates disabled status for back and forward buttons based on history index.
   */
  function updateHistoryButtons() {
    const currentIndex = window.history.state?.index ?? 0;
    const maxIndex = Number(sessionStorage.getItem('maxHistoryIndex') ?? '0');

    backBtn.disabled = currentIndex <= 0;
    forwardBtn.disabled = currentIndex >= maxIndex;
  }

  function syncNavigationControls() {
    const state = getCurrentState();
    applyVersionState(state.version);
    applyEndpointState(state.endpoint);
    updateHistoryButtons();
  }

  backBtn.addEventListener('click', () => {
    window.history.back();
  });

  forwardBtn.addEventListener('click', () => {
    window.history.forward();
  });

  window.addEventListener('popstate', syncNavigationControls);
  window.addEventListener('nodeChanged', syncNavigationControls);
  syncNavigationControls();

  copyBtn.addEventListener('click', async () => {
    actionError.textContent = '';
    try {
      const text = getPropertiesText();
      await navigator.clipboard.writeText(text);
    } catch (error) {
      const msg = errors.messageOf(error);
      console.error('Failed to copy properties:', msg);
      actionError.textContent = i18n.getMessage('common_errorPrefix', [msg]);
    }
  });

  wrapBtn.addEventListener('click', async () => {
    actionError.textContent = '';
    const isActive = wrapBtn.getAttribute('aria-pressed') !== 'true';
    applyWrapState(isActive);

    try {
      await options.setLocalOptions({ propertiesWordWrap: isActive });
    } catch (error) {
      const msg = errors.messageOf(error);
      console.error('Failed to save propertiesWordWrap option:', msg);
      applyWrapState(!isActive);
      actionError.textContent = i18n.getMessage('common_errorPrefix', [msg]);
    }
  });

  /**
   * Navigates when a radio in the group is selected and restores the group if navigation does
   * not happen.
   * @template {string} T
   * @param {NodeListOf<HTMLInputElement>} radios
   * @param {(value: string) => value is T} isValid
   * @param {(value: T) => Parameters<typeof navigateToNode>[1]} toNavigationOptions
   * @param {() => void} restore Reapplies the group's state from the current route.
   * @param {string} failureMessage
   */
  function bindNavigationRadios(radios, isValid, toNavigationOptions, restore, failureMessage) {
    for (const radio of radios) {
      radio.addEventListener('change', async () => {
        const { value } = radio;
        if (!radio.checked || !isValid(value)) {
          return;
        }

        try {
          const navigated = await navigateToNode(
            getCurrentState().node,
            toNavigationOptions(value)
          );
          if (!navigated) restore();
        } catch (error) {
          console.error(failureMessage, errors.messageOf(error));
          restore();
        }
      });
    }
  }

  bindNavigationRadios(
    versionRadios,
    /** @returns {value is ModelVersion} */ (value) => value === '0' || value === '1',
    (version) => ({ version }),
    () => applyVersionState(getCurrentState().version),
    'Failed to switch properties version:'
  );
  bindNavigationRadios(
    endpointRadios,
    isApiEndpoint,
    (endpoint) => ({ endpoint }),
    () => applyEndpointState(getCurrentState().endpoint),
    'Failed to switch properties endpoint:'
  );

  const propertiesWordWrap = await propertiesWordWrapPromise;
  applyWrapState(Boolean(propertiesWordWrap));
  updateHistoryButtons();
}
