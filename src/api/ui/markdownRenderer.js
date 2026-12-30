/** @typedef {HTMLUListElement | HTMLOListElement} ListElement */
/** @typedef {{ list: ListElement, lastItem: HTMLLIElement | null, childList?: ListElement }} ListLevel */

// Matches a GitHub alert marker such as `[!NOTE]`, which must be alone on the quote's first line.
const ALERT_PATTERN = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i;
/** @type {Record<string, string>} */
const ALERT_TITLES = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};
// Matches a table delimiter row such as `| --- | :---: |`; alignment colons are accepted but ignored.
const TABLE_DELIMITER_PATTERN = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;

/**
 * Minimal Markdown-to-DOM renderer for release notes and documentation.
 * @description
 * Supports headings (`#`-`######`) with GitHub-style IDs, paragraphs, nested bullet (`-`/`*`) and numbered (`1.`/`1)`)
 * lists, `>` block quotes (rendered as callouts when they start with a GitHub alert marker such as `[!NOTE]`),
 * pipe tables with a delimiter row, and inline `**bold**`, `~~strikethrough~~`, `` `code` ``, and
 * `[text](url)` spans. Links to `#section` stay on the page. Table cells cannot contain escaped pipes.
 * Nodes are built directly via the DOM API.
 * @param {string} markdown
 * @returns {DocumentFragment}
 */
export function renderMarkdown(markdown) {
  const fragment = document.createDocumentFragment();
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  /** @type {Set<string>} */
  const headingIds = new Set();

  /** @type {ListLevel[]} */
  let listStack = [];
  /** @type {string[]} */
  let paragraphLines = [];

  function flushParagraph() {
    if (paragraphLines.length === 0) return;
    fragment.appendChild(createParagraph(paragraphLines));
    paragraphLines = [];
  }

  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index];
    const line = rawLine.trim();
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    const listMatch = rawLine.match(/^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)$/);
    const isQuote = line.startsWith('>');
    const isTable =
      line.includes('|') && TABLE_DELIMITER_PATTERN.test(lines[index + 1]?.trim() ?? '');

    if (line === '' || headingMatch || listMatch || isQuote || isTable) flushParagraph();

    if (listMatch) {
      // Two spaces (or one tab) per level, at most one level deeper than the previous item.
      const depth = Math.min(
        Math.floor(listMatch[1].replace(/\t/g, '  ').length / 2),
        listStack.length
      );
      const start = listMatch[2] === undefined ? null : Number(listMatch[2]);
      appendListItem(fragment, listStack, depth, listMatch[3], start);
      continue;
    }

    listStack = [];
    if (isQuote) {
      const quoteLines = [];
      while (index < lines.length && lines[index].trim().startsWith('>')) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ''));
        index++;
      }
      index--;
      fragment.appendChild(createQuote(quoteLines));
    } else if (isTable) {
      const rows = [line];
      index += 2;
      while (index < lines.length && lines[index].trim().includes('|')) {
        rows.push(lines[index].trim());
        index++;
      }
      index--;
      fragment.appendChild(createTable(rows));
    } else if (headingMatch) {
      const heading = document.createElement(`h${headingMatch[1].length}`);
      heading.append(...parseInline(headingMatch[2]));
      // GitHub derives the ID from the visible text, so a link contributes only its text.
      const headingText = headingMatch[2].replace(/\[(.+?)\]\((.+?)\)/g, '$1');
      heading.id = createHeadingId(headingText, headingIds);
      fragment.appendChild(heading);
    } else if (line !== '') {
      paragraphLines.push(line);
    }
  }

  flushParagraph();
  return fragment;
}

/**
 * @param {string[]} lines - Consecutive lines joined into one paragraph.
 * @returns {HTMLParagraphElement}
 */
function createParagraph(lines) {
  const p = document.createElement('p');
  p.append(...parseInline(lines.join(' ')));
  return p;
}

/**
 * Creates a block quote from lines without their `>` markers; blank lines separate paragraphs.
 * A leading GitHub alert marker instead creates a titled callout with the `note` role, since a
 * callout is not quoted content.
 * @param {string[]} lines
 * @returns {HTMLElement}
 */
function createQuote(lines) {
  const alertMatch = lines[0]?.trim().match(ALERT_PATTERN);
  const quote = document.createElement(alertMatch ? 'div' : 'blockquote');
  if (alertMatch) {
    const type = alertMatch[1].toLowerCase();
    quote.setAttribute('role', 'note');
    quote.className = `callout callout--${type}`;
    const title = document.createElement('p');
    title.className = 'callout-title';
    title.textContent = ALERT_TITLES[type];
    quote.appendChild(title);
    lines = lines.slice(1);
  }

  /** @type {string[]} */
  let paragraphLines = [];
  for (const line of [...lines, '']) {
    if (line.trim() !== '') {
      paragraphLines.push(line.trim());
    } else if (paragraphLines.length > 0) {
      quote.appendChild(createParagraph(paragraphLines));
      paragraphLines = [];
    }
  }
  return quote;
}

/**
 * Creates a table from its header row followed by body rows; the delimiter row is excluded.
 * Body rows are padded or truncated to the header's column count.
 * @param {string[]} rows
 * @returns {HTMLTableElement}
 */
function createTable([headerRow, ...bodyRows]) {
  const table = document.createElement('table');
  const headerCells = splitTableRow(headerRow);
  const thead = document.createElement('thead');
  thead.appendChild(createTableRow(headerCells, 'th'));
  const tbody = document.createElement('tbody');
  for (const row of bodyRows) {
    const cells = splitTableRow(row).slice(0, headerCells.length);
    while (cells.length < headerCells.length) cells.push('');
    tbody.appendChild(createTableRow(cells, 'td'));
  }
  table.append(thead, tbody);
  return table;
}

/**
 * @param {string} row
 * @returns {string[]}
 */
function splitTableRow(row) {
  return row
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * @param {string[]} cells
 * @param {'th' | 'td'} cellTag
 * @returns {HTMLTableRowElement}
 */
function createTableRow(cells, cellTag) {
  const tr = document.createElement('tr');
  for (const text of cells) {
    const cell = document.createElement(cellTag);
    if (cellTag === 'th') cell.setAttribute('scope', 'col');
    cell.append(...parseInline(text));
    tr.appendChild(cell);
  }
  return tr;
}

/**
 * Appends a list item at the given depth, creating the top-level or nested list it belongs to.
 * A marker of another type than the open list at that depth starts a new list.
 * @param {DocumentFragment} fragment
 * @param {ListLevel[]} listStack - Open lists by depth; truncated to the item's depth.
 * @param {number} depth - Item depth, at most `listStack.length`.
 * @param {string} text
 * @param {number | null} start - The item's number, or `null` for a bullet item.
 */
function appendListItem(fragment, listStack, depth, text, start) {
  const tag = start === null ? 'ul' : 'ol';
  const isSameType = (/** @type {ListElement | undefined} */ list) =>
    list?.tagName.toLowerCase() === tag;

  /** @type {ListElement} */
  let list;
  if (depth === 0) {
    const current = listStack[0]?.list;
    list = isSameType(current) && current ? current : createList(tag, start);
    if (list !== current) fragment.appendChild(list);
  } else {
    const parent = listStack[depth - 1];
    if (!isSameType(parent.childList)) {
      parent.childList = createList(tag, start);
      parent.lastItem?.appendChild(parent.childList);
    }
    list = /** @type {ListElement} */ (parent.childList);
  }

  const li = document.createElement('li');
  li.append(...parseInline(text));
  list.appendChild(li);

  listStack.length = depth + 1;
  listStack[depth] = { list, lastItem: li };
}

/**
 * @param {'ul' | 'ol'} tag
 * @param {number | null} start
 * @returns {ListElement}
 */
function createList(tag, start) {
  const list = document.createElement(tag);
  if (start !== null && start !== 1) list.setAttribute('start', String(start));
  return list;
}

/**
 * Creates a heading ID the way GitHub does, so `#section` links work on GitHub and in the extension.
 * Repeated IDs get a `-1`, `-2`, ... suffix.
 * @param {string} text - The heading's Markdown source with links replaced by their text. Markup
 *   characters such as `*` and `` ` `` are removed like other punctuation.
 * @param {Set<string>} usedIds - IDs already used in the document; updated with the new ID.
 * @returns {string}
 */
function createHeadingId(text, usedIds) {
  // Keep letters, marks, numbers, connector punctuation such as `_`, spaces, and hyphens.
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
  let id = base;
  for (let suffix = 1; usedIds.has(id); suffix++) id = `${base}-${suffix}`;
  usedIds.add(id);
  return id;
}

/**
 * Parses inline Markdown spans (`**bold**`, `~~strikethrough~~`, `` `code` ``, `[text](url)`) into DOM nodes.
 * @param {string} text
 * @returns {Node[]}
 */
function parseInline(text) {
  /** @type {Node[]} */
  const nodes = [];
  const pattern = /\*\*(.+?)\*\*|~~(.+?)~~|`(.+?)`|\[(.+?)\]\((.+?)\)/g;
  let lastIndex = 0;
  /** @type {RegExpExecArray | null} */
  let match;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(document.createTextNode(text.slice(lastIndex, match.index)));
    }

    if (match[1] !== undefined) {
      const strong = document.createElement('strong');
      strong.append(...parseInline(match[1]));
      nodes.push(strong);
    } else if (match[2] !== undefined) {
      // `<s>` marks text that no longer applies; `<del>` would claim an edit to the document.
      const struck = document.createElement('s');
      struck.append(...parseInline(match[2]));
      nodes.push(struck);
    } else if (match[3] !== undefined) {
      const code = document.createElement('code');
      code.textContent = match[3];
      nodes.push(code);
    } else if (match[4] !== undefined) {
      nodes.push(createLink(match[4], match[5]));
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(document.createTextNode(text.slice(lastIndex)));
  }

  return nodes;
}

/**
 * Creates a link to a section on the page, a link that opens in a new tab, or plain text when the
 * URL is invalid or neither a web nor a same-origin URL.
 * @param {string} text
 * @param {string} href
 * @returns {Node}
 */
function createLink(text, href) {
  if (href.startsWith('#')) {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.textContent = text;
    return anchor;
  }

  let url;
  try {
    url = new URL(href, document.baseURI);
  } catch {
    return document.createTextNode(text);
  }

  const isWebUrl = url.protocol === 'http:' || url.protocol === 'https:';
  if (!isWebUrl && url.origin !== window.location.origin) {
    return document.createTextNode(text);
  }

  const anchor = document.createElement('a');
  anchor.href = url.href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  const newTabNotice = document.createElement('span');
  newTabNotice.className = 'sr-only';
  newTabNotice.textContent = ' (opens in a new tab)';
  anchor.append(text, newTabNotice);
  return anchor;
}
