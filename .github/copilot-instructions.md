# Copilot Instructions

## Project conventions

- This is a Manifest V3 browser extension for Chromium-based browsers and Firefox. It uses native JavaScript ES modules; do not add a bundling or transpilation step.
- Keep changes focused, follow the existing structure and style, and avoid unnecessary dependencies or unrelated refactors.
- Use the standard `browser.*` namespace at runtime. Chromium support relies on the minimum version declared in the manifest templates.
- Outside `src/api`, including tests, import shared API implementations through `src/api/index.js`, not directly from individual implementation modules.
- `src/api/types.js` is the intentional shared type surface for API-defined JSDoc types. Keep each canonical type definition in its owning API module, surface it through `types.js`, and import it from `types.js` rather than directly from API implementation modules.
- Use `dom.getRequiredElement(selector)` from `src/api/index.js` for required DOM elements. For optional elements, use a nullable lookup and handle the missing case explicitly. The helper checks presence, not the element's subtype, so keep the appropriate JSDoc type or runtime `instanceof` check when needed.
- Include the `.js` extension in relative JavaScript imports.
- Treat `src/manifest.chrome.json` and `src/manifest.firefox.json` as the source manifests. `src/manifest.json` is generated locally; select the target with `npm run dev:ch` or `npm run dev:ff` instead of editing the generated file.
- Preserve compatibility across both browser targets unless a change is intentionally browser-specific.

## Architecture and permissions

- Views own their UI and workflows; shared functionality lives in `src/api`, while `src/background` handles browser-level coordination such as target-tab watching and navigation guards.
- Prefer the temporary `activeTab` access granted when the extension is invoked. Do not add or request extra extension or host permissions for convenience when the feature can work through `activeTab`.
- Reading the consent cookie is an exceptional feature that requires optional cookie and host permissions, explicitly requested from the user. It is not a precedent for requesting permissions when an `activeTab` solution is possible.
- Keep each opened view bound to the original tab ID and origin, even if another tab becomes active. Validate the target, handle lost access explicitly, and reuse `targetTab` and `targetPermissions` for target operations and monitoring.
- Treat the browser action popup's invocation tab as its only possible target. A normal tab switch closes the popup, and `activeTab` grants no access to arbitrary other tabs. Therefore, do not reinterpret `getInvocationTab()` inside a popup as target drift or add explicit tab plumbing to guard against a hypothetical active-tab change. When a separate extension view is opened, explicitly capture and retain the original tab ID and origin instead.
- Use `targetTab.fetch` and `sitevisionRest` for Sitevision requests rather than moving them to the background for convenience. They execute requests in the target tab's context, so same-origin requests can use the existing signed-in session subject to browser and site policies; they do not bypass authentication or authorization. Injected functions must be self-contained.
- Account for browser differences in temporary access: Firefox may lose it on reload, while Chromium normally retains it until cross-origin navigation. Preserve the existing loss handling rather than assuming access persists.

## Documentation

- The user-facing feature guide is `src/resources/docs/user-guide.md`. Keep it concise and verify behavioral claims against the implementation.
- Release notes are versioned in `src/resources/releases/<version>.md`; `src/resources/releases/versions.json` is their navigation catalogue. Do not recreate a root changelog.
- `IDEAS.md` in the repository root records potential future features. Update it only when explicitly asked to do so.
- These Markdown files are rendered by `src/api/ui/markdownRenderer.js`, which supports a limited syntax: headings, paragraphs, nested bullet lists, bold, strikethrough, code, and links. Use two spaces for each nested list level; do not rely on unsupported Markdown or embedded HTML.

For Sitevision API references and platform-specific context, consult [sitevision-development.md](../docs/sitevision-development.md).

- For Standard Index search fields, consult [Sitevision's Standard Index reference](https://developer.sitevision.se/docs/search/standard-index). Index fields can differ from node properties, such as `modified` versus `lastModified`; custom indexes can have different fields.

## Edit mode and reindexing

- Edit mode is detected from the tab URL path with `pathname.startsWith('/edit')`; do not infer it from whether a node ID was resolved.
- When resolving Current node, prefer the deepest node ID in the edit URL. A bare `/edit` resolves `window.editor.appContext.lastNode.page`; other view contexts without a URL node ID use the matching `lastNode` entry. If that entry is unavailable, return no node rather than falling back to the base page ID.
- Keep traversable and indexable reindex node types distinct. Containers and repositories may be traversed to reach children without being reindexed. `robotsIndex=false` skips an otherwise eligible node, not its children; the override must not mutate the node property.
- A completed reindex preview is reusable only for the same tab, origin, and root. If preview options change, keep its displayed summary consistent with the option that will be used by Start Reindex.

## Tooltips and accessible controls

- Use the shared `data-tooltip` attribute for in-app hover and focus tooltips; do not use `title` for tooltips. Its styling and behavior are defined in `src/resources/style/base.css`.
- For icon-only controls, use an empty `data-tooltip` together with a descriptive `aria-label`; the shared CSS uses the accessible label as the tooltip text.
- For explanatory tooltips, put the tooltip text in `data-tooltip` and provide matching `.sr-only` text inside the element, or provide an appropriate `aria-label` when there is no matching hidden description.
- For localized explanatory tooltips, use the same message key for `data-i18n-tooltip` and the matching `.sr-only` text.
- For a tooltip question mark on a label, wrap the visible label text in a direct `span` separate from `.sr-only`. The shared CSS hides tooltips and question marks when the tooltip element or a descendant is disabled.
- Keep controls accessible by keyboard and make sure icon-only controls have an accessible name. The HTML lint rules enforce the tooltip/accessibility text conventions.

## Validation and releases

- Run `npm run lint` after code or markup changes; use `npm run lint:src` for a quicker check limited to `src/`.
- Run `npm run typecheck` after changes to JavaScript or type declarations covered by `jsconfig.json`; it checks `src/` and `types/` without emitting files.
- Run `npm test` for the Node.js regression suite; add focused tests for behavior introduced or fixed by a change.
- `npm run format` formats the whole repository. For a focused formatting change, format only the affected files rather than rewriting unrelated files.
- CI (`.github/workflows/ci.yml`) runs `npm run format:check`, lint, typecheck and `npm test`, then the browser suite.
- Versions use four numeric components: major, minor, patch, and platform hotfix. Keep browser manifest versions aligned unless a platform-specific hotfix is intended.
- When changing a release version, update the matching release notes and `src/resources/releases/versions.json`; use `npm run create-release` to validate and package releases.
