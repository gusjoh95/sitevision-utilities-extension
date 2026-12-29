import {
  dom,
  editMode,
  environment,
  errors,
  i18n,
  pageContext,
  siteVerification,
  spinner,
  targetPermissions,
  targetTab,
} from '../../api/index.js';
import { initCookieConsent } from './modules/cookie.js';
import { initFindLogin } from './modules/find-login.js';
import { initOpenDocs } from './modules/open-docs.js';
import { initOpenOptions } from './modules/open-options.js';
import { initParamButtons } from './modules/params.js';
import { initProperties } from './modules/properties.js';
import { initReindex } from './modules/re-index.js';
import { initSearch } from './modules/search.js';

await i18n.initialize();
i18n.localizeDocument();

/** @type {HTMLDivElement} */
const appEl = dom.getRequiredElement('#app');
const initialHTML = appEl.innerHTML;
let tabReloadListenerRegistered = false;

/** @param {string} message */
function appendPopupError(message) {
  const errorElement = dom.getRequiredElement('#error');
  errorElement.textContent = [errorElement.textContent, message].filter(Boolean).join(' ');
}

/**
 * @param {string} sectionKey
 * @param {unknown} error
 */
function reportInitializationError(sectionKey, error) {
  const section = i18n.getMessage(sectionKey);
  const message = i18n.getMessage('popup_sectionInitializationFailed', [
    section,
    errors.messageOf(error),
  ]);
  appendPopupError(message);
  console.error(`Failed to initialize ${section}:`, error);
}

/**
 * Initializes popup sections in parallel and reports each failed section.
 * @param {Array<{ section: string, task: Promise<unknown> }>} uiTasks
 */
async function settleUiTasks(uiTasks) {
  const results = await Promise.allSettled(uiTasks.map(({ task }) => task));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      reportInitializationError(uiTasks[index].section, result.reason);
    }
  });
}

/**
 * Validates that the invocation tab is an HTTP(S) page the popup can access.
 * @param {chrome.tabs.Tab | undefined} invocationTab
 * @returns {{ tab: chrome.tabs.Tab, tabId: number, origin: string }}
 */
function getTargetPage(invocationTab) {
  const activeUrl = invocationTab?.url;
  if (!invocationTab || !activeUrl) {
    throw new Error(i18n.getMessage('popup_unableToAccessActiveTabUrl'));
  }
  const tabId = invocationTab.id;
  if (typeof tabId !== 'number') {
    throw new Error(i18n.getMessage('popup_missingTabId'));
  }

  const { protocol, origin } = new URL(activeUrl);
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error(i18n.getMessage('popup_activeTabHttpRequired'));
  }
  return { tab: invocationTab, tabId, origin };
}

/**
 * Records whether the site runs Sitevision, checking the start page markup only when the page
 * context is missing and the site has not been verified before.
 * @param {chrome.tabs.Tab} invocationTab
 * @param {number} tabId
 * @param {string} origin
 * @param {import('../../api/types.js').PageContext | null} context
 */
async function verifySitevisionSite(invocationTab, tabId, origin, context) {
  if (context) {
    await siteVerification.set(invocationTab, true);
    return;
  }
  if ((await siteVerification.get(invocationTab)) !== siteVerification.Status.UNKNOWN) return;

  const res = await targetTab.fetch(tabId, origin);
  if (!res.ok) {
    throw new Error(
      `Failed to verify Sitevision site (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}).`
    );
  }
  const isSitevision = dom.matchDOM(res.data, {
    selector: 'script',
    pattern: /\bsv\.PageContext\s*=\s*\{/i,
  });
  await siteVerification.set(invocationTab, isSitevision);
}

/**
 * Chooses the reindex root: the viewed file or image, otherwise the current page.
 * @param {import('../../api/types.js').EditInfo} editInfo
 * @param {import('../../api/types.js').PageContext | null} context
 */
function getReindexRootNodeId(editInfo, context) {
  return editInfo.viewType === 'file' || editInfo.viewType === 'image'
    ? editInfo.viewNodeId
    : context?.pageId || editInfo.nodeId;
}

async function init() {
  try {
    const { tab: invocationTab, tabId, origin } = getTargetPage(await targetTab.getInvocationTab());
    await targetPermissions.assertTargetTabAccessible(tabId, origin);

    const context = await pageContext.getPageContext(tabId);
    await verifySitevisionSite(invocationTab, tabId, origin, context);

    const sitevisionMode = await pageContext.getSitevisionMode(invocationTab);
    if (sitevisionMode === null) {
      throw new Error(i18n.getMessage('popup_activeTabNotSitevision'));
    }

    /** @type {import('../../api/types.js').EditInfo | undefined} */
    let editInfo;
    try {
      editInfo = await editMode.getEditInfo(invocationTab);
    } catch (error) {
      reportInitializationError('popup_currentNode', error);
    }
    const isEditMode = editInfo?.isEditMode ?? editMode.isEdit(invocationTab);
    const currentPageNodeId = isEditMode ? (editInfo?.nodes[0] ?? null) : (context?.pageId ?? null);

    const uiTasks = [
      { section: 'common_findLoginPage', task: initFindLogin(invocationTab) },
      {
        section: 'common_nodeProperties',
        task: initProperties(invocationTab, context, currentPageNodeId, isEditMode),
      },
      {
        section: 'common_sessionParameters',
        task: initParamButtons(invocationTab, sitevisionMode),
      },
      { section: 'popup_consentCookie', task: initCookieConsent(invocationTab) },
      {
        section: 'search_open',
        task: initSearch(invocationTab, context?.siteId ?? '', isEditMode),
      },
    ];

    if (editInfo && (sitevisionMode === 'online' || sitevisionMode === 'offline')) {
      const rootNodeId = getReindexRootNodeId(editInfo, context);
      if (rootNodeId) {
        uiTasks.push({
          section: 'popup_reindexNodeTree',
          task: initReindex(invocationTab, rootNodeId),
        });
      }
    }

    await settleUiTasks(uiTasks);

    if (!tabReloadListenerRegistered) {
      targetTab.registerCurrentTabChangeListener(handleTabReload);
      tabReloadListenerRegistered = true;
    }
  } catch (error) {
    const msg = errors.messageOf(error);
    appendPopupError(i18n.getMessage('common_errorPrefix', [msg]));
  } finally {
    await settleUiTasks([
      { section: 'popup_openUserGuide', task: initOpenDocs() },
      { section: 'popup_openExtensionOptions', task: initOpenOptions() },
    ]);
  }
}

async function handleTabReload() {
  const firefox = await environment.isFirefox();

  // Firefox drops the temporary activeTab permission when the popup page itself is reloaded or navigated.
  // Closing the popup is more reliable than resetting the DOM in that browser, while Chrome can still recover
  // by rebuilding the popup state from the active tab.
  if (firefox) {
    window.close();
    return;
  }

  appEl.innerHTML = initialHTML;
  await init();
}

const spinnerEl = dom.getRequiredElement('#spinner');

await spinner.withDeferredSpinner(() => init(), { spinnerEl, delayMs: 250 });
