import { dom, errors, i18n } from '../../api/index.js';
import { initPropertiesView } from './modules/initPropertiesView.js';

await i18n.initialize();
i18n.localizeDocument();

async function init() {
  /** @type {HTMLPreElement} */
  const jsonHolder = dom.getRequiredElement('.json-holder pre');
  void jsonHolder;

  await initPropertiesView();
}

init().catch((error) => {
  dom.getRequiredElement('.json-holder pre').textContent = i18n.getMessage('common_errorPrefix', [
    errors.messageOf(error),
  ]);
});
