import { dom, i18n } from '../../../api/index.js';
import { initSortFields } from './sortFields.js';

const DEFAULT_QUERY = '*:*';
// Standard Index field names are case-sensitive and differ from similarly named node properties.
const DEFAULT_FIELDS = 'id, name, title, url, svtype, modified';

/**
 * Selects the node and application indexes from an index repository listing.
 * @param {unknown} data
 * @returns {{ id: string, name: string }[]}
 */
function getSearchableIndexes(data) {
  if (!Array.isArray(data)) throw new Error(i18n.getMessage('search_invalidIndexes'));
  const indexes = data
    .filter(
      (node) =>
        node &&
        typeof node.id === 'string' &&
        typeof node.name === 'string' &&
        (node.type === 'sv:nodeIndex' || node.type === 'sv:applicationIndex')
    )
    .map(({ id, name }) => ({ id, name }));
  if (indexes.length === 0) throw new Error(i18n.getMessage('search_noIndexes'));
  return indexes;
}

/**
 * Keeps the preferred index when it is still available, otherwise falls back to the last index
 * named Online, or to no selection.
 * @param {{ id: string, name: string }[]} indexes
 * @param {string} preferredIndexId
 * @returns {string}
 */
function chooseIndexId(indexes, preferredIndexId) {
  if (preferredIndexId && indexes.some(({ id }) => id === preferredIndexId)) {
    return preferredIndexId;
  }
  let onlineIndexId = '';
  for (const { id, name } of indexes) {
    if (name === 'Online') onlineIndexId = id;
  }
  return onlineIndexId;
}

/**
 * @param {import('../../../api/types.js').ModelVersion} initialVersion
 * @param {{ onDraftChange: () => void, onCommit: () => Promise<void>, onTextCommit: () => Promise<void> }} callbacks
 */
export function initSearchForm(initialVersion, callbacks) {
  const { onDraftChange, onCommit, onTextCommit } = callbacks;
  /** @type {HTMLFormElement} */
  const form = dom.getRequiredElement('#search-form');
  /** @type {HTMLSelectElement} */
  const indexSelect = dom.getRequiredElement('#search-index');
  /** @type {HTMLTextAreaElement} */
  const queryInput = dom.getRequiredElement('#search-query');
  /** @type {HTMLTextAreaElement} */
  const filterInput = dom.getRequiredElement('#search-filter');
  /** @type {HTMLTextAreaElement} */
  const fieldsInput = dom.getRequiredElement('#search-fields');
  /** @type {HTMLSelectElement} */
  const limitSelect = dom.getRequiredElement('#search-limit');
  /** @type {HTMLButtonElement} */
  const submitButton = dom.getRequiredElement('#search-submit');
  /** @type {HTMLInputElement} */
  const onlineInput = dom.getRequiredElement('input[name="version"][value="1"]');
  /** @type {HTMLInputElement} */
  const offlineInput = dom.getRequiredElement('input[name="version"][value="0"]');
  const versionInputs = [onlineInput, offlineInput];
  const sorting = initSortFields(callbacks);

  queryInput.value = DEFAULT_QUERY;
  fieldsInput.value = DEFAULT_FIELDS;
  onlineInput.checked = initialVersion === '1';
  offlineInput.checked = initialVersion === '0';
  queryInput.addEventListener('input', () => {
    queryInput.setCustomValidity('');
    onDraftChange();
  });
  filterInput.addEventListener('input', onDraftChange);
  fieldsInput.addEventListener('input', onDraftChange);
  for (const input of [queryInput, filterInput, fieldsInput]) {
    input.addEventListener('change', onTextCommit);
  }
  limitSelect.addEventListener('change', async () => {
    limitSelect.setCustomValidity('');
    onDraftChange();
    await onCommit();
  });
  queryInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  /** @returns {import('../../../api/types.js').ModelVersion} */
  function getVersion() {
    return offlineInput.checked ? '0' : '1';
  }

  /** @param {{ busy: boolean, targetLost: boolean, indexesReady: boolean }} state */
  function updateControls({ busy, targetLost, indexesReady }) {
    for (const input of [...versionInputs, queryInput, filterInput, fieldsInput, limitSelect]) {
      input.disabled = busy || targetLost;
    }
    sorting.fieldset.disabled = busy || targetLost;
    indexSelect.disabled = busy || targetLost || !indexesReady || indexSelect.options.length <= 1;
    submitButton.disabled = busy || targetLost || !indexesReady || !indexSelect.value;
  }

  /**
   * @param {unknown} data
   * @param {string} preferredIndexId
   */
  function populateIndexes(data, preferredIndexId) {
    const indexes = getSearchableIndexes(data);
    const options = indexes.map(({ id, name }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = `${name} (${id})`;
      return option;
    });
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = i18n.getMessage('search_selectIndex');
    placeholder.disabled = true;
    placeholder.selected = true;
    indexSelect.replaceChildren(placeholder, ...options);
    indexSelect.value = chooseIndexId(indexes, preferredIndexId);
  }

  /**
   * @param {{ validate?: boolean, reportValidity?: boolean }} [options]
   * @returns {import('../../../api/types.js').SearchOptions | null}
   */
  function getSearchOptions({ validate = true, reportValidity = true } = {}) {
    const query = queryInput.value.trim();
    if (validate && !query) {
      if (reportValidity) {
        queryInput.setCustomValidity(i18n.getMessage('search_queryRequired'));
        queryInput.reportValidity();
      }
      return null;
    }
    const limitValue = limitSelect.value;
    const limit = Number(limitValue);
    const allowedLimit =
      !validate ||
      Array.from(limitSelect.options).some(
        (option) => !option.disabled && option.value === limitValue
      );
    if (validate && (!allowedLimit || !Number.isInteger(limit) || limit < 1 || limit > 500)) {
      if (reportValidity) {
        limitSelect.setCustomValidity(i18n.getMessage('search_invalidLimit'));
        limitSelect.reportValidity();
      }
      return null;
    }
    const filterQuery = filterInput.value.trim();
    const fields = fieldsInput.value
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean);
    const sortFields = sorting.getRules({ validate, reportValidity });
    if (!sortFields) return null;
    return {
      query,
      limit,
      ...(filterQuery ? { filterQuery } : {}),
      ...(fields.length ? { fields } : {}),
      ...(sortFields.length ? { sortFields } : {}),
    };
  }

  return {
    form,
    indexSelect,
    versionInputs,
    getVersion,
    getSearchOptions,
    updateControls,
    populateIndexes,
  };
}
