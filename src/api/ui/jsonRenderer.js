import { messageOf } from '../errors.js';
import { getMessage } from '../extension/i18n.js';

/** @typedef {null | boolean | number | string | object} JsonValue */

/**
 * Parses JSON and returns a syntax-highlighted fragment for insertion into a view.
 *
 * @param {JsonValue} input - JSON text when passed as a string, or a JSON-compatible value.
 * @returns {DocumentFragment} Highlighted JSON with the view's JSON classes applied.
 */
export function highlight(input) {
  const json = typeof input === 'string' ? input : JSON.stringify(input, null, 2);

  const svIdPattern = /^\d{1,3}\.[0-9a-z]+(?:_.+)?$/;
  const tokenRe =
    /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*")(:)?|\b(?:true|false|null)\b|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/gu;
  const fragment = document.createDocumentFragment();

  /**
   * @param {string} className
   * @param {string} text
   * @returns {HTMLSpanElement}
   */
  const createSpan = (className, text) => {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    return element;
  };

  let lastIndex = 0;
  let match;

  while ((match = tokenRe.exec(json)) !== null) {
    const index = match.index;
    if (index > lastIndex) {
      fragment.appendChild(document.createTextNode(json.slice(lastIndex, index)));
    }

    const token = match[0];
    let endIndex = tokenRe.lastIndex;
    if (match[1] !== undefined) {
      const stringLiteral = match[1];
      const hasColon = match[2] !== undefined;

      if (hasColon) {
        fragment.appendChild(createSpan('json-key', token));
      } else {
        const inner = stringLiteral.slice(1, -1);
        const className = svIdPattern.test(inner) ? 'json-id' : 'json-string';
        fragment.appendChild(createSpan(className, stringLiteral));
      }
    } else if (token === 'true' || token === 'false') {
      fragment.appendChild(createSpan('json-boolean', token));
    } else if (token === 'null') {
      fragment.appendChild(createSpan('json-null', token));
    } else {
      fragment.appendChild(createSpan('json-number', token));
      const timestamp = parseTimestamp(token);
      if (timestamp) {
        const trailingComma = /^[ \t\r\n]*,/.exec(json.slice(endIndex));
        if (trailingComma) {
          fragment.appendChild(document.createTextNode(trailingComma[0]));
          endIndex += trailingComma[0].length;
        }
        fragment.appendChild(createDateElement(timestamp));
      }
    }

    lastIndex = endIndex;
  }

  if (lastIndex < json.length) {
    fragment.appendChild(document.createTextNode(json.slice(lastIndex)));
  }

  return fragment;
}

/**
 * @param {string} token
 * @returns {Date | null}
 */
function parseTimestamp(token) {
  if (!/^-?(?:\d{10}|\d{13})$/.test(token)) return null;
  const milliseconds = Number(token) * (token.replace('-', '').length === 10 ? 1000 : 1);
  return new Date(milliseconds);
}

/**
 * @param {Date} timestamp
 * @returns {HTMLTimeElement}
 */
function createDateElement(timestamp) {
  const formatted = timestamp.toISOString();
  const date = document.createElement('time');
  date.className = 'json-date';
  date.dateTime = formatted;
  date.dataset.date = formatted;
  date.textContent = ` (${formatLocalDateTime(timestamp)})`;
  return date;
}

/**
 * @param {Date} date
 * @returns {string}
 */
function formatLocalDateTime(date) {
  /** @type {(value: number) => string} */
  const pad = (value) => String(value).padStart(2, '0');
  const year = String(date.getFullYear()).padStart(4, '0');

  return `${year}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Adds copy buttons for node IDs and formatted dates in highlighted JSON.
 * @param {HTMLPreElement} preElement
 * @param {HTMLButtonElement} buttonTemplate
 */
export function addCopyButtons(preElement, buttonTemplate) {
  for (const idElement of preElement.querySelectorAll('.json-id')) {
    const button = /** @type {HTMLButtonElement} */ (buttonTemplate.cloneNode(true));
    button.removeAttribute('id');
    button.dataset.copyId = JSON.parse(idElement.textContent ?? '""');
    button.setAttribute('aria-label', getMessage('common_copyNodeId'));
    insertCopyButton(idElement, button);
  }

  const dates = /** @type {NodeListOf<HTMLElement>} */ (
    preElement.querySelectorAll('.json-date[data-date]')
  );
  for (const dateElement of dates) {
    const button = /** @type {HTMLButtonElement} */ (buttonTemplate.cloneNode(true));
    button.removeAttribute('id');
    button.removeAttribute('data-i18n-aria-label');
    button.dataset.copyDate = dateElement.dataset.date;
    button.setAttribute('aria-label', getMessage('common_copyDateTime'));
    insertCopyButton(dateElement, button);
  }
}

/**
 * Copies a JSON annotation when its button is clicked.
 * @param {MouseEvent} event
 * @returns {boolean} Whether the click was on a copy button.
 */
export function handleCopyClick(event) {
  if (!(event.target instanceof Element)) return false;

  const dateButton = event.target.closest('.json-id-copy[data-copy-date]');
  const idButton = event.target.closest('.json-id-copy[data-copy-id]');
  const button = dateButton ?? idButton;
  if (!(button instanceof HTMLButtonElement)) return false;

  const isDate = button === dateButton;
  const value = isDate ? button.dataset.copyDate : button.dataset.copyId;
  if (value) {
    void navigator.clipboard.writeText(value).catch((error) => {
      const label = isDate ? 'date and time' : 'node ID';
      console.error(`Failed to copy ${label}:`, messageOf(error));
    });
  }
  return true;
}

/**
 * @param {Element} element
 * @param {HTMLButtonElement} button
 */
function insertCopyButton(element, button) {
  const nextNode = element.nextSibling;
  if (nextNode instanceof Text && nextNode.data.startsWith(',')) {
    const textAfterComma = nextNode.splitText(1);
    nextNode.parentNode?.insertBefore(button, textAfterComma);
  } else {
    element.after(button);
  }
}
