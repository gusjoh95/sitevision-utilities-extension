import { dom, errors, i18n } from '../../../api/index.js';

/**
 * @param {chrome.tabs.Tab} tab - The active tab.
 * @param {import('../../../api/types.js').PageContext | null} pageContext
 * @param {string|null} [currentNodeId=pageContext?.pageId]
 * @param {boolean} [isEditMode=false]
 */
export async function initProperties(
  tab,
  pageContext,
  currentNodeId = pageContext?.pageId,
  isEditMode = false
) {
  /** @type {HTMLFormElement} */
  const form = dom.getRequiredElement('#properties-form');
  /** @type {HTMLInputElement} */
  const propertiesIdInput = dom.getRequiredElement('#properties-id-input');
  /** @type {HTMLInputElement} */
  const currentPageId = dom.getRequiredElement('#current-page-id');
  /** @type {HTMLInputElement} */
  const currentUserId = dom.getRequiredElement('#current-user-id');
  /** @type {HTMLInputElement} */
  const onlineModeRadioButton = dom.getRequiredElement('#properties-online-mode');
  /** @type {HTMLInputElement} */
  const offlineModeRadioButton = dom.getRequiredElement('#properties-offline-mode');

  propertiesIdInput.disabled = false;
  propertiesIdInput.focus();
  onlineModeRadioButton.disabled = false;
  offlineModeRadioButton.disabled = false;
  onlineModeRadioButton.checked = !isEditMode;
  offlineModeRadioButton.checked = isEditMode;

  /** @type {HTMLButtonElement} */ (
    dom.getRequiredElement("button[type='submit'][value='getProperties']")
  ).disabled = false;

  if (currentNodeId) {
    currentPageId.value = currentNodeId;
    /** @type {HTMLButtonElement} */ (
      dom.getRequiredElement("button[type='submit'][value='getCurrentPage']")
    ).disabled = false;
  }

  if (pageContext?.userIdentityId) {
    currentUserId.value = pageContext.userIdentityId;
    /** @type {HTMLButtonElement} */ (
      dom.getRequiredElement("button[type='submit'][value='getCurrentUser']")
    ).disabled = false;
  }

  /** @param {SubmitEvent} event */
  async function onPropertiesSubmit(event) {
    event.preventDefault();

    /** @type {HTMLInputElement} */
    const checkedRadio = dom.getRequiredElement('input[name="radio"]:checked');
    const version = checkedRadio.value;

    let node;

    const submitter = /** @type {HTMLButtonElement | null} */ (event.submitter);
    const submitAction = submitter?.value;

    switch (submitAction) {
      case 'getProperties':
        node = propertiesIdInput.value.trim();
        break;
      case 'getCurrentPage':
        node = currentPageId.value;
        break;
      case 'getCurrentUser':
        node = currentUserId.value;
        break;
      default:
        console.warn('Unknown submit action', submitAction);
        return;
    }

    try {
      if (!tab?.url) {
        throw new Error(i18n.getMessage('popup_noActiveTabPropertiesUrl'));
      }
      if (!node) {
        propertiesIdInput.focus();
        return;
      }
      const origin = new URL(tab.url).origin;
      const anchorTabId = tab.id;
      await browser.windows.create({
        url:
          '/views/properties/properties.html?origin=' +
          origin +
          '&version=' +
          version +
          '&node=' +
          node +
          '&anchorTabId=' +
          anchorTabId,
        type: 'popup',
        width: 1000,
        height: 600,
      });
    } catch (e) {
      const msg = errors.messageOf(e);
      /** @type {HTMLDivElement} */
      const errEl = dom.getRequiredElement('#error');
      errEl.textContent = i18n.getMessage('common_errorPrefix', [msg]);
    }
  }

  form.addEventListener('submit', onPropertiesSubmit);
}
