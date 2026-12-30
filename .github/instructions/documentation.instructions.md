---
description: Writing rules and supported Markdown for the user guide and release notes.
applyTo: 'src/resources/docs/**,src/resources/releases/**'
---

# Documentation

## Writing

- Lead with purpose and workflow, but keep every technical detail, edge case, state rule, and browser difference.
- Keep the text concise and active. Verify behavioral claims against the implementation; state only what the code or the existing text supports, and do not add advice the extension does not back, such as recommending a test environment.
- Name controls exactly as the English UI labels them: `src/_locales/en/messages.json` and the accessible names in the view HTML.
- The guide and release notes are English-only, including their views; **Language** in Options affects only the extension's interface.

## User guide structure

- Under **Features**, document each tool in the popup's order (`src/views/popup/popup.html`): the header buttons first (**Find login page**, **Reindex node tree**, **REST Search**), then the popup sections (**Node properties**, **Session parameters**, **Consent cookie**). Add new tools at their position in the popup.
- The user guide and Options buttons are not features. Options keeps its own section after Features.
- Order feature-specific entries the same way elsewhere in the guide, such as lists of tools and troubleshooting entries. General entries come first.
- Within a feature, describe controls in the order they appear in its view, top to bottom, using the view's labels. Numbered workflow steps follow the task's order, but controls named within a step keep their view order.

## Release notes structure

- Each version has its own file, starting with `# What's new in v<version>`, then `## <release date>` (`YYYY-MM-DD`, or `Unreleased` before release) and a short, modest one-sentence summary, such as `New features, improved stability.`
- Use these `###` sections in this order, and only those with entries: **Added**, **Changed**, **Deprecated**, **Removed**, **Fixed**, **Security**. **Support**, which lists supported browsers, follows **Added** and is used only for the initial release.
- Within each section, sort entries by relevance to users, most central first. Do not order them by popup order or commit order. Sub-items under an entry follow the same rule.
- Start each entry with the affected tool or area in bold, such as `**Reindex:**`. Group several changes to the same area under one entry.
- Format setting and control labels quoted in an entry as code, such as `` `Include unpublished nodes` ``, so they stay distinct from the bold area labels.

## Supported Markdown

`src/api/ui/markdownRenderer.js` renders these files and supports a limited syntax:

- Headings, paragraphs, and nested bullet and numbered lists. Use two spaces for each nested list level.
- `>` block quotes, for quoted text only. For notes and warnings, put a GitHub alert marker alone on the first line (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, or `[!CAUTION]`); it renders as a titled callout with the `note` role instead of a quote.
- Pipe tables with a delimiter row. Cells cannot contain escaped pipes.
- Inline bold, strikethrough, code, and links. Strikethrough renders as `<s>`: use it for text that no longer applies, not to show edits. Links to other pages open in a new tab, which screen readers announce.
- Section links such as `[Sitevision detection](#sitevision-detection)`. Headings get GitHub's IDs: lowercase, punctuation other than `-` and `_` removed, spaces replaced with hyphens, and `-1`, `-2`, ... added to repeated headings. Such links work both on GitHub and in the extension.

Do not rely on other Markdown or embedded HTML. Prettier's table alignment and list indentation are compatible with the renderer.

## Where to verify

- Option defaults and storage scope: `src/api/extension/options.js`; the color scheme is stored in `localStorage` by `src/views/options/options.js`.
- Target-tab reloads and access loss: `src/api/browser/targetTab.js` and `handleTabReload` in `src/views/popup/popup.js`.
- REST Search input validation: `src/views/search/modules/searchForm.js` and `src/views/search/modules/sortFields.js`.
- Standard Index fields: [Sitevision's Standard Index reference](https://developer.sitevision.se/docs/search/standard-index).
