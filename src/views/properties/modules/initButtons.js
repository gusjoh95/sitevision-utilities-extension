import { dom, errors, i18n, options } from '../../../api/index.js';
import { API_ENDPOINTS, isApiEndpoint } from './endpointOptions.js';
import { getCurrentState } from './getCurrentState.js';

/** @typedef {import('./endpointOptions.js').ApiEndpoint} ApiEndpoint */
/** @typedef {import('../../../api/types.js').ModelVersion} ModelVersion */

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
  const versionSelector = dom.getRequiredElement('#model-version-selector');
  /** @type {NodeListOf<HTMLInputElement>} */
  const versionRadios = versionSelector.querySelectorAll('input[name="version"]');
  const propertiesTitle = dom.getRequiredElement('#properties-title');
  const endpointSelector = dom.getRequiredElement('#endpoint-selector');
  for (const [value, text] of Object.entries(API_ENDPOINTS)) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'endpoint';
    radio.value = value;
    label.append(radio, document.createTextNode(i18n.getMessage(text)));
    endpointSelector.append(label);
  }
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
    try {
      const text = getPropertiesText();
      await navigator.clipboard.writeText(text);
    } catch (error) {
      const msg = errors.messageOf(error);
      console.error('Failed to copy properties:', msg);
    }
  });

  wrapBtn.addEventListener('click', async () => {
    const isActive = wrapBtn.getAttribute('aria-pressed') !== 'true';
    applyWrapState(isActive);

    try {
      await options.setLocalOptions({ propertiesWordWrap: isActive });
    } catch (error) {
      const msg = errors.messageOf(error);
      console.error('Failed to save propertiesWordWrap option:', msg);
      applyWrapState(!isActive);
    }
  });

  for (const radio of versionRadios) {
    radio.addEventListener('change', async () => {
      if (!radio.checked || (radio.value !== '0' && radio.value !== '1')) {
        return;
      }

      const currentState = getCurrentState();
      try {
        const navigated = await navigateToNode(currentState.node, { version: radio.value });
        if (!navigated) {
          applyVersionState(getCurrentState().version);
        }
      } catch (error) {
        console.error('Failed to switch properties version:', errors.messageOf(error));
        applyVersionState(getCurrentState().version);
      }
    });
  }

  for (const radio of endpointRadios) {
    radio.addEventListener('change', async () => {
      if (!radio.checked || !isApiEndpoint(radio.value)) {
        return;
      }

      const currentState = getCurrentState();
      try {
        const navigated = await navigateToNode(currentState.node, { endpoint: radio.value });
        if (!navigated) {
          applyEndpointState(getCurrentState().endpoint);
        }
      } catch (error) {
        console.error('Failed to switch properties endpoint:', errors.messageOf(error));
        applyEndpointState(getCurrentState().endpoint);
      }
    });
  }

  const propertiesWordWrap = await propertiesWordWrapPromise;
  applyWrapState(Boolean(propertiesWordWrap));
  updateHistoryButtons();
}
