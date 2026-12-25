## Basic principles

### Sitevision context

Open the extension while browsing a Sitevision site. The extension uses the originating tab's URL and available Sitevision contexts to determine the current site, node, user, whether you are in edit mode, etc. Some parts of the extension may be unavailable depending on which contexts exist. One example of a limited context is browsing a folder in edit mode: a folder does not have a renderable view.

### Permissions

By default, the extension uses the permissions granted when it is opened (invoked). These permissions, and the extension's ability to perform network requests, are closely tied to the browser tab from which the extension was opened (the active tab). Currently, these permissions support all functionality except reading cookies. This is why `sv-cookie-consent` has a prompt button that opens a dialog for granting additional permissions.

#### Browser differences

Firefox and Chromium differ in how long the active tab remains accessible.

- Chromium: Until the active tab changes origin (protocol, domain name, port).
- Firefox: Until the active tab reloads.

Some safeguards exist within the extension to help prevent loss of information within extension windows (e.g. `Node properties`) or the loss of temporary permissions which would result in an aborted action queue (`Reindex node tree`).

## Features

### Find login page

Use **Find login page** to look for login endpoints on the active site's origin. It checks `/edit`, `/webdav/images/`, `/webdav/files/`, and the target paths configured in Options. Target paths are paths on the current site, not full URLs; enter one per line or separate them with commas. A leading slash is added if needed.

The search prefers a Sitevision login form. If none is found, a WebDAV endpoint protected by HTTP Basic Auth can be reported as a fallback. Select the result link to open its URL in a new tab. A path that redirects to another origin is not treated as a login result.

The search follows up to five same-origin meta-refresh redirects, stopping earlier if it detects a loop. Meta-refresh targets on another origin are not followed.

### REST Search Console

**Experimental:** This feature is still being developed, particularly its presentation of search results.

**REST Search Console** is available when the extension can identify the current site. It discovers searchable indexes through `/rest-api/1/{version}/{siteId}_indexRepository/nodes` and sends Solr queries to `/rest-api/1/{version}/{indexId}/search` on the same site. Search options are sent as JSON in the request's `json` parameter.

The model version is Offline (`0`) in edit mode and Online (`1`) otherwise. This setting selects the REST API model version, not necessarily an index with the same name. Changing versions reloads the indexes and keeps the selected index if it is still available; otherwise, the index named `Online` is selected when present.

Use **Search** or Ctrl/Command+Enter to run the query. Results are shown as raw JSON; the summary counts returned hits, not all matches. If the limit is reached, more hits may exist.

### Reindex node tree

Use **Reindex node tree** to discover and reindex the tree starting at the current node. You must be logged in through the active Sitevision tab; without a valid session token, **Preview** and **Start Reindex** are unavailable.

**Preview** discovers nodes depth-first and shows which will be reindexed, which will be skipped because `robotsIndex=false`, and which are unsupported. It sends no reindex requests. Containers such as `sv:folder` and repositories are traversed to reach their children, but are not reindexed themselves. By default, nodes with `robotsIndex=false` are skipped; the checkbox includes otherwise eligible nodes without changing that property. A completed preview is reused by **Start Reindex** for the same tab, site, and root; the current checkbox setting still determines which eligible nodes are sent.

Both delay settings default to 125 ms: one paces reindex requests and the other tree-discovery REST calls. Delays below 100 ms require confirmation and are more likely to cause rate limiting or an unresponsive session. **Cancel** stops further requests; one already in progress may finish. Leaving or reloading the Sitevision tab during Preview or reindexing may show a browser confirmation.

An invalid child-list response stops the operation and reports an error. Nodes already reindexed are not rolled back.

### Node properties

Choose **Online** (published data) or **Offline** (editor data). The popup defaults to Offline in edit mode and Online otherwise. Use **Current node**, **Current user**, or enter a node ID. Outside edit mode, **Current node** uses the ID exposed as `window.sv.PageContext.pageId`. In edit mode, it prefers the most specific node ID in the URL; when the current view has no URL ID, it reads the matching entry in `window.editor.appContext.lastNode` (for example, `page`, `file`, or `template`). If no node can be resolved, **Current node** is unavailable. **Current user** uses the identity in the page context and is unavailable if that identity cannot be read.

If the editor state cannot be read, the popup reports the error and disables **Current node** and **Reindex node tree**. Other available features, including entering a node ID, remain usable.

The Properties window shows node data as JSON. Its toolbar provides back/forward navigation, copy, word wrap, an Online/Offline switch, and a choice of REST endpoint: Properties, Nodes, or Content nodes. The selected version follows node navigation and browser history; the word-wrap preference is stored locally in the browser and is not synced between devices. **Rich JSON view** in Options adds syntax highlighting and clickable, individually copyable node IDs. It also interprets 10- and 13-digit integers as Unix times in seconds and milliseconds, displaying individually copyable ISO 8601 dates in UTC. Other numbers of those lengths may also be interpreted as dates. The original JSON remains unchanged when copied. The JSON theme changes colors only; with Rich JSON view off, node IDs are not clickable and dates are not displayed.

### Session parameters

The popup's `profiling`, `jsdebug`, and `slimRender` controls are available on online pages, not in edit mode. Hover over or focus a control for a short description. The page reloads after an update if **Reload on parameter update** is enabled in Options; otherwise, reload it when needed.

The displayed `jsdebug` state is inferred from page assets and may be inaccurate.

### Consent cookie

The popup shows accepted and denied entries in the active site's `sv-cookie-consent` cookie, or reports when it is missing. Reading it requires optional cookie and host permissions for that site; grant them via the prompt button when permissions are missing. **Delete consent cookie** removes the cookie and reloads the page.

## Options

Open Options from the popup's gear button. Changes apply when you select **Save**:

- **Language** follows the browser language with **Auto**, or can be set to **English** or **Swedish**. The user guide and release-note content are in English.
- **Extension color scheme** follows your system setting with **Auto**, or can be set to **Light** or **Dark**.
- **Target paths** lets you add site-relative paths for Find login page to check. Separate paths with newlines or commas; a leading slash is added if missing.
- **Rich JSON view** enables syntax highlighting and clickable node IDs in Properties. **JSON theme** changes the colors; its preview uses sample data.
- **Reload on parameter update** controls whether session-parameter changes reload the active page. Pages in edit mode are not reloaded.
- The version link at the bottom opens the release notes in a new tab.
