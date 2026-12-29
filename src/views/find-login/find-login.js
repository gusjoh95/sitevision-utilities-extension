import {
  dom,
  errors,
  i18n,
  notifications,
  options,
  spinner,
  targetPermissions,
  targetTab,
} from '../../api/index.js';
import { getCurrentState } from './modules/getCurrentState.js';
import { runDiscovery } from './modules/runDiscovery.js';

await i18n.initialize();
i18n.localizeDocument();

async function initFindLoginView() {
  const { origin, anchorTabId } = getCurrentState();

  const spinnerEl = dom.getRequiredElement('#spinner');
  const errorElem = dom.getRequiredElement('#error');
  const summaryLink = dom.getRequiredElement('#summary-link');

  /** @param {unknown} error */
  const showError = (error) => {
    errorElem.textContent = i18n.getMessage('common_errorPrefix', [errors.messageOf(error)]);
  };

  if (!targetTab.isValidTargetContext(origin, anchorTabId)) {
    errorElem.textContent = i18n.getMessage('common_errorPrefix', [
      i18n.getMessage('common_invalidViewContext'),
    ]);
    return;
  }

  const unregisterTargetListener = targetPermissions.registerTargetPermissionListener({
    tabId: Number(anchorTabId),
    origin,
    onLost: ({ message }) => {
      errorElem.textContent = i18n.getMessage('common_warningPrefix', [message]);
    },
  });
  window.addEventListener('pagehide', unregisterTargetListener, { once: true });

  summaryLink.addEventListener('click', async (e) => {
    try {
      e.preventDefault();
      const url = summaryLink.dataset.url;
      if (!url) return;

      await browser.tabs.create({ url });
    } catch (err) {
      showError(err);
    }
  });

  /** @type {'found' | 'notFound' | 'error'} */
  let outcome;
  try {
    outcome = await spinner.withDeferredSpinner(
      async () => {
        await targetPermissions.assertTargetTabAccessible(Number(anchorTabId), origin);
        const customPaths = await options.getSyncedOption('customLoginPaths');
        return runDiscovery(Number(anchorTabId), origin, customPaths);
      },
      { spinnerEl, delayMs: 250 }
    );
  } catch (error) {
    showError(error);
    outcome = 'error';
  }
  const messageKeys = {
    found: 'notification_findLoginFound',
    notFound: 'notification_findLoginNotFound',
    error: 'notification_findLoginError',
  };
  await notifications.notifyCompletion(
    i18n.getMessage('common_findLoginPage'),
    i18n.getMessage(messageKeys[outcome])
  );
}

await initFindLoginView();
