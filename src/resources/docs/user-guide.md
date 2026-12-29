## Basic principles

### Sitevision context

Open the extension while browsing a Sitevision site. The available tools depend on the current site and context, such as the page or node you are viewing and whether you are in edit mode. Some features may be unavailable in certain contexts; for example, a folder in edit mode does not have a renderable view.

### Permissions

By default, the extension uses the temporary browser permissions granted when it is opened. Its tools remain tied to the Sitevision tab from which they were opened, even if you switch to another tab. Reading the `sv-cookie-consent` cookie requires additional permissions, which you can grant using the prompt in the popup. Optional completion notifications require notification permission.

#### Browser differences

Temporary access can end earlier if the tab is closed or permission is revoked. Firefox and Chromium also differ in how navigation affects access:

- Chromium: Access normally remains until the tab changes origin (protocol, domain name, or port).
- Firefox: Access may be lost when the tab reloads.

Keep the original Sitevision tab open while using the tools. If access is lost, open the extension and the tool again from the desired Sitevision tab. Some safeguards help prevent accidental navigation during an operation.

## Features

### Find login page

Use **Find login page** to look for login endpoints on the active site's origin. It checks `/edit`, `/webdav/images/`, `/webdav/files/`, and the target paths configured in Options. Target paths are paths on the current site, not full URLs; enter one per line or separate them with commas. A leading slash is added if needed.

The search prefers a Sitevision login form. If none is found, an endpoint protected by HTTP Basic Auth can be reported as a fallback. Select the result link to open its URL in a new tab. A path that redirects to another origin is not treated as a login result.

The search follows up to five same-origin meta-refresh redirects, stopping earlier if it detects a loop. Meta-refresh targets on another origin are not followed.

### REST Search Console

**Experimental:** This feature is still being developed, particularly its presentation of search results.

**REST Search Console** lets you query a searchable index on the current site using Solr syntax. The default query `*:*` is a starting point for matching all documents. You can also add a filter, choose which fields to return, set a limit under **Results**, and sort the results. The first sort field takes priority; later fields break ties.

The model version defaults to Offline in edit mode and Online otherwise. This setting selects the REST API model version, not necessarily an index with the same name. Changing versions reloads the indexes and keeps the selected index if it is still available; otherwise, the index named `Online` is selected when present.

The **Search request URL** below the title updates as you change the index, query, filter, returned fields, limit, or sort order. It is hidden while indexes are loading or unavailable. Open it to inspect the GET request that Search will send.

Use **Search** or press Ctrl/Command+Enter in the search term field to run the first query or refresh it manually. After a successful search, changing the model version, index, limit, or sort direction updates the results automatically. Text changes are applied when you leave the field; removing a sort field also updates the results. An automatic update uses the values from when the change was applied, while **Search** uses the current values of all fields, including the field you are editing. Unchanged values do not trigger another search.

Incomplete or invalid input does not trigger a search. Previous results remain visible; a badge shows whether they are current, out of date, or being refreshed. If the first search is still running, later edits are marked as unsent. Results are shown as raw JSON; use **Copy JSON** to copy them to the clipboard. The summary counts returned hits, not all matches. If the limit is reached, more hits may exist. If a search is denied, check your Sitevision session, access, and REST API settings.

### Reindex node tree

Use **Reindex node tree** to discover and reindex supported content starting at a node and continuing through its descendants. Check the displayed root node ID before starting: it depends on the Sitevision context from which you opened the tool. You must be logged in through the active Sitevision tab; without a valid session token, **Preview** and **Start Reindex** are unavailable.

**Preview** discovers nodes depth-first and shows which will be reindexed, which will be skipped because `robotsIndex=false`, and which are unsupported. It sends no reindex requests. Containers such as folders and repositories are traversed to reach their children, but are not reindexed themselves. The tool does not discover every possible node type. By default, nodes with `robotsIndex=false` are skipped, but their eligible descendants can still be processed; the checkbox includes otherwise eligible nodes without changing that property.

The root node and its properties are read from the offline model. If it is unpublished, **Include unpublished nodes** is selected automatically. You can change this option: when selected, discovery uses the offline model, which can include unpublished nodes and draft properties. If the root is unpublished and the option is not selected, no nodes are processed and its children are not traversed. Changing this option clears any cached preview; if the last operation was a preview, it also clears the log. Otherwise, **Start Reindex** reuses a completed preview for the same tab, site, root, and model; the current `robotsIndex` checkbox setting still determines which eligible nodes are sent.

Both delay settings default to 125 ms: one paces reindex requests and the other tree-discovery REST calls. Delays below 100 ms require confirmation and are more likely to cause rate limiting or an unresponsive session. **Cancel** stops further requests; one already in progress may finish. Leaving or reloading the Sitevision tab during Preview or reindexing may show a browser confirmation.

An invalid child-list response stops the operation and reports an error. Nodes already reindexed are not rolled back.

### Node properties

Choose **Online** (published data) or **Offline** (editor data). The popup defaults to Offline in edit mode and Online otherwise. Use **Current node**, **Current user**, or enter a node ID. The current node and user depend on the information available in the Sitevision context; when either is unavailable, you can enter a node ID instead.

If the editor state cannot be read, the popup reports the error and disables **Current node** and **Reindex node tree**. Other available features, including entering a node ID, remain usable.

The Properties window shows node data as JSON and links to the current REST request. Its toolbar provides back/forward navigation, copy, a word wrap switch, an Online/Offline switch, and a choice of REST endpoint: `.../properties`, `.../nodes`, or `.../contentnodes`. The selected version and endpoint follow node navigation and browser history; word wrap is remembered locally. **Rich JSON view** in Options adds syntax highlighting and clickable, individually copyable node IDs. It also interprets 10- and 13-digit integers as Unix times in seconds and milliseconds, displays dates in the local time zone, and allows them to be copied individually as ISO 8601 dates in UTC. Other numbers of those lengths may also be interpreted as dates. The original JSON remains unchanged when copied. The JSON theme changes colors only; with Rich JSON view off, node IDs are not clickable and dates are not displayed.

### Session parameters

The popup's `profiling`, `jsdebug`, and `slimRender` controls are available on online pages, not in edit mode. Use them to display profiling results, load unminified and unbundled CSS and JavaScript, or enable lightweight rendering, respectively. Hover over or focus a control for a short description. The page reloads after an update if **Reload on parameter update** is enabled in Options; otherwise, reload it when needed.

The displayed `jsdebug` state is inferred from page assets and may be inaccurate.

### Consent cookie

The popup shows accepted and denied entries in the active site's `sv-cookie-consent` cookie, which can be useful when testing consent choices, or reports when it is missing. Reading it requires optional cookie and host permissions for that site; grant them via the prompt button when permissions are missing. **Delete consent cookie** removes the cookie so you can test consent again; the page may reload after deletion.

## Options

Open Options from the popup's gear button. Changes apply when you select **Save**:

- **Language** follows the browser language with **Auto**, or can be set to **English** or **Swedish**. The user guide and release-note content are in English.
- **Extension color scheme** follows your system setting with **Auto**, or can be set to **Light** or **Dark**.
- **Target paths** lets you add site-relative paths for Find login page to check. Separate paths with newlines or commas; a leading slash is added if missing.
- **Rich JSON view** enables syntax highlighting and clickable node IDs in Properties. **JSON theme** changes the colors; its preview uses sample data.
- **Reload on parameter update** controls whether session-parameter changes reload the active page. Pages in edit mode are not reloaded.
- **Notify when operations finish** requests notification permission when checked and shows a system notification when Find login page, Preview, or Reindex finishes while its window is not focused, including when an operation is cancelled or fails. Select the notification to return to the tool, if its window is still open. Save to enable it or to turn it off and remove the permission. If permission was granted without saving, opening Options again removes it when no other Options view is open. The setting is local to this browser profile. System notification and sound settings can affect delivery.

The version link at the bottom opens the release notes in a new tab.
