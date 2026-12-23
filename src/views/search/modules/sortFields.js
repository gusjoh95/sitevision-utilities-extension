import { dom, i18n } from '../../../api/index.js';

/**
 * Initializes sortable search-field rows and exposes their validated values.
 * @returns {{
 *   fieldset: HTMLFieldSetElement,
 *   getRules: () => Array<{ name: string, desc: boolean }> | null
 * }}
 */
export function initSortFields() {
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

    for (const element of fragment.querySelectorAll('[data-i18n]')) {
      element.textContent = i18n.getMessage(element.getAttribute('data-i18n') ?? '');
    }
    for (const element of fragment.querySelectorAll('[data-i18n-aria-label]')) {
      element.setAttribute(
        'aria-label',
        i18n.getMessage(element.getAttribute('data-i18n-aria-label') ?? '')
      );
    }

    field.addEventListener('input', () => field.setCustomValidity(''));
    direction.addEventListener('click', () => {
      const descending = direction.getAttribute('aria-pressed') === 'true';
      direction.setAttribute('aria-pressed', String(!descending));
    });
    removeButton.addEventListener('click', () => {
      rows.delete(row);
      row.remove();
      addButton.focus();
    });

    rows.set(row, { field, direction });
    list.append(fragment);
    field.focus();
  });

  function getRules() {
    const rules = [];
    for (const { field, direction } of rows.values()) {
      const name = field.value.trim();
      if (!name) {
        field.setCustomValidity(i18n.getMessage('search_sortFieldRequired'));
        field.reportValidity();
        return null;
      }
      rules.push({ name, desc: direction.getAttribute('aria-pressed') === 'true' });
    }
    return rules;
  }

  return { fieldset, getRules };
}
