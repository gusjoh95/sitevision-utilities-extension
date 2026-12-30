import { dom, errors, markdownRenderer, releaseNotes } from '../../api/index.js';

/**
 * Renders the release notes for a given version into `#content-wrapper`.
 * @param {HTMLElement} contentEl
 * @param {HTMLHeadingElement} pageTitleEl
 * @param {string} version
 * @returns {Promise<void>}
 */
async function renderVersion(contentEl, pageTitleEl, version) {
  document.title = `What's new - v${version}`;

  try {
    const url = browser.runtime.getURL(`resources/releases/${version}.md`);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`No release notes found for v${version}.`);
    }

    const markdown = await response.text();
    const renderedMarkdown = markdownRenderer.renderMarkdown(markdown);
    const firstHeading = renderedMarkdown.firstElementChild;
    if (firstHeading instanceof HTMLHeadingElement && firstHeading.tagName === 'H1') {
      pageTitleEl.replaceChildren(...firstHeading.childNodes);
      firstHeading.remove();
    } else {
      pageTitleEl.textContent = `What's new - v${version}`;
    }
    contentEl.replaceChildren(renderedMarkdown);
  } catch (error) {
    const heading = document.createElement('h1');
    heading.textContent = `Sitevision Utilities has been updated to v${version}`;
    const paragraph = document.createElement('p');
    paragraph.textContent = errors.messageOf(error);
    pageTitleEl.replaceChildren(...heading.childNodes);
    contentEl.replaceChildren(paragraph);
  }
}

async function initChangelogView() {
  /** @type {HTMLDivElement} */
  const contentEl = dom.getRequiredElement('#content-wrapper');
  /** @type {HTMLHeadingElement} */
  const pageTitleEl = dom.getRequiredElement('#page-title');
  const searchParams = new URLSearchParams(window.location.search);
  /** @type {HTMLAnchorElement} */
  const userGuideLink = dom.getRequiredElement('#user-guide-link');
  const userGuideUrl = browser.runtime.getURL('views/docs/docs.html');
  userGuideLink.href = userGuideUrl;

  const { version: currentVersion } = browser.runtime.getManifest();
  const initialVersion = searchParams.get('version') || currentVersion;

  await renderVersion(contentEl, pageTitleEl, initialVersion);
  dom.scrollToHash(window.location.hash);

  const versions = await releaseNotes.getAvailableVersions();
  // Oldest first; the initially requested version may not be in the catalogue (e.g. no notes yet).
  let index = versions.indexOf(initialVersion);
  if (index === -1) return;

  const navEl = dom.getRequiredElement('#version-nav');
  /** @type {HTMLButtonElement} */
  const prevButton = dom.getRequiredElement('#prev-version');
  /** @type {HTMLButtonElement} */
  const nextButton = dom.getRequiredElement('#next-version');
  /** @type {HTMLSpanElement} */
  const labelEl = dom.getRequiredElement('#version-label');

  function updateNav() {
    labelEl.textContent = versions[index];
    prevButton.disabled = index <= 0;
    nextButton.disabled = index >= versions.length - 1;
  }

  /** @param {number} step */
  async function moveBy(step) {
    const nextIndex = index + step;
    if (nextIndex < 0 || nextIndex >= versions.length) return;
    index = nextIndex;
    updateNav();
    // A section hash belongs to the previous version's notes; keep the URL reloadable instead.
    const url = new URL(window.location.href);
    url.searchParams.set('version', versions[index]);
    url.hash = '';
    window.history.replaceState(null, '', url);
    await renderVersion(contentEl, pageTitleEl, versions[index]);
    window.scrollTo(0, 0);
  }

  prevButton.addEventListener('click', () => moveBy(-1));
  nextButton.addEventListener('click', () => moveBy(1));

  navEl.classList.remove('hidden');
  updateNav();
}

initChangelogView();
