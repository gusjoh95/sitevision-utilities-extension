import { dom, i18n } from '../../../api/index.js';

/**
 * Initializes sortable search-field rows and exposes their validated values.
 * @param {{ onDraftChange: () => void, onCommit: () => Promise<void>, onTextCommit: () => Promise<void> }} callbacks
 * @returns {{
 *   fieldset: HTMLFieldSetElement,
 *   getRules: (options?: { validate?: boolean, reportValidity?: boolean }) => Array<{ name: string, desc: boolean }> | null
 * }}
 */
export function initSortFields({ onDraftChange, onCommit, onTextCommit }) {
  /** @type {HTMLFieldSetElement} */
  const fieldset = dom.getRequiredElement('#search-sort');
  const list = dom.getRequiredElement('#search-sort-rows');
  /** @type {HTMLButtonElement} */
  const addButton = dom.getRequiredElement('#search-add-sort');
  /** @type {HTMLTemplateElement} */
  const template = dom.getRequiredElement('#search-sort-row');
  /** @type {Map<HTMLLIElement, { field: HTMLInputElement, direction: HTMLButtonElement }>} */
  const rows = new Map();

  addButton.addEventListener('click', () => {
    const fragment = document.importNode(template.content, true);
    const row = fragment.querySelector('li');
    const field = fragment.querySelector('input');
    /** @type {HTMLButtonElement | null} */
    const direction = fragment.querySelector('.search-sort-direction');
    const removeButton = fragment.querySelector('.search-sort-remove');
    if (!row || !field || !direction || !removeButton) {
      throw new Error('Invalid search sort row template.');
    }

    i18n.localizeElements(fragment);

    field.addEventListener('input', () => field.setCustomValidity(''));
    field.addEventListener('input', onDraftChange);
    field.addEventListener('change', onTextCommit);
    direction.addEventListener('click', async () => {
      const descending = direction.getAttribute('aria-pressed') === 'true';
      direction.setAttribute('aria-pressed', String(!descending));
      onDraftChange();
      await onCommit();
    });
    removeButton.addEventListener('click', async () => {
      rows.delete(row);
      row.remove();
      addButton.focus();
      onDraftChange();
      await onCommit();
    });

    rows.set(row, { field, direction });
    list.append(fragment);
    field.focus();
    onDraftChange();
  });

  /** @param {{ validate?: boolean, reportValidity?: boolean }} [options] */
  function getRules({ validate = true, reportValidity = true } = {}) {
    const rules = [];
    for (const { field, direction } of rows.values()) {
      const name = field.value.trim();
      if (!name && validate) {
        if (reportValidity) {
          field.setCustomValidity(i18n.getMessage('search_sortFieldRequired'));
          field.reportValidity();
        }
        return null;
      }
      if (!name) continue;
      rules.push({ name, desc: direction.getAttribute('aria-pressed') === 'true' });
    }
    return rules;
  }

  return { fieldset, getRules };
}
