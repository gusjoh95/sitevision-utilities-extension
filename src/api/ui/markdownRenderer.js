/** @typedef {{ list: HTMLUListElement, lastItem: HTMLLIElement | null, childList?: HTMLUListElement }} ListLevel */

/**
 * Minimal Markdown-to-DOM renderer for release notes and documentation.
 * @description
 * Supports headings (`#`-`######`), nested bullet lists (`-`/`*`), paragraphs, and inline
 * `**bold**`, `~~strikethrough~~`, `` `code` ``, and `[text](url)` spans. Nodes are built directly via the DOM API.
 * @param {string} markdown
 * @returns {DocumentFragment}
 */
export function renderMarkdown(markdown) {
  const fragment = document.createDocumentFragment();
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  /** @type {ListLevel[]} */
  let listStack = [];
  /** @type {string[]} */
  let paragraphLines = [];

  function flushParagraph() {
    if (paragraphLines.length === 0) return;
    const p = document.createElement('p');
    p.append(...parseInline(paragraphLines.join(' ')));
    fragment.appendChild(p);
    paragraphLines = [];
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    const listMatch = rawLine.match(/^(\s*)[-*]\s+(.*)$/);

    if (line === '' || headingMatch || listMatch) flushParagraph();

    if (listMatch) {
      // Two spaces (or one tab) per level, at most one level deeper than the previous item.
      const depth = Math.min(
        Math.floor(listMatch[1].replace(/\t/g, '  ').length / 2),
        listStack.length
      );
      appendListItem(fragment, listStack, depth, listMatch[2]);
      continue;
    }

    listStack = [];
    if (headingMatch) {
      const heading = document.createElement(`h${headingMatch[1].length}`);
      heading.append(...parseInline(headingMatch[2]));
      fragment.appendChild(heading);
    } else if (line !== '') {
      paragraphLines.push(line);
    }
  }

  flushParagraph();
  return fragment;
}

/**
 * Appends a list item at the given depth, creating the top-level or nested list it belongs to.
 * @param {DocumentFragment} fragment
 * @param {ListLevel[]} listStack - Open lists by depth; truncated to the item's depth.
 * @param {number} depth - Item depth, at most `listStack.length`.
 * @param {string} text
 */
function appendListItem(fragment, listStack, depth, text) {
  /** @type {HTMLUListElement} */
  let list;
  if (depth === 0) {
    list = listStack[0]?.list ?? document.createElement('ul');
    if (!listStack.length) fragment.appendChild(list);
  } else {
    const parent = listStack[depth - 1];
    if (!parent.childList) {
      parent.childList = document.createElement('ul');
      parent.lastItem?.appendChild(parent.childList);
    }
    list = parent.childList;
  }

  const li = document.createElement('li');
  li.append(...parseInline(text));
  list.appendChild(li);

  listStack.length = depth + 1;
  listStack[depth] = { list, lastItem: li };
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
      const del = document.createElement('del');
      del.append(...parseInline(match[2]));
      nodes.push(del);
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
 * Creates a link that opens in a new tab, or plain text when the URL is invalid or neither a web
 * nor a same-origin URL.
 * @param {string} text
 * @param {string} href
 * @returns {Node}
 */
function createLink(text, href) {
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
  anchor.textContent = text;
  return anchor;
}
