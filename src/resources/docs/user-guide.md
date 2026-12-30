## Overview

Sitevision Utilities is a browser extension for people who build, administer, and troubleshoot Sitevision sites. It lets you find login pages, reindex a node tree, search the site's indexes through the REST API, inspect node data, toggle session parameters, and inspect the consent cookie, all from the site you are viewing.

You need a browser tab that shows a Sitevision website over HTTP(S). Every tool works on the browser tab from which you opened it. Most tools use your existing session on that site; **Find login page** sends its requests without your session cookies.

### Key terms

- **Popup:** The panel that opens when you select the extension's toolbar button. It shows Node properties, Session parameters, and Consent cookie, and has buttons for the other tools.
- **Target tab:** The browser tab from which you opened the extension's popup. Tools opened from the popup stay bound to this tab and its origin, even if you switch to another tab.
- **Properties window:** A separate window that shows a node's data as JSON.
- **Online/Offline model:** Online is the published data visitors see. Offline is the editor's data, which can include unpublished nodes and draft properties.
- **Options:** The extension's settings page, opened from the popup's gear button.

## Getting started

### Open the extension

1. Open a Sitevision website in a browser tab, either the website itself or edit mode.
2. Select the extension's toolbar button to open the popup.
3. Use the popup's sections directly, or use the buttons at the top: **Find login page**, **Reindex node tree**, **Open REST Search**, **Open user guide**, and **Open extension options**.

Find login page, Reindex node tree, REST Search, and the Properties window open in separate windows bound to the target tab. The user guide opens in a new tab.

### Requirements

- The browser tab must show a Sitevision website over HTTP(S). The popup reports an error otherwise; see [Sitevision detection](#sitevision-detection).
- The available tools depend on the current site and context, such as the page or node you are viewing and whether you are in edit mode. Some features may be unavailable in certain contexts; for example, a folder in edit mode does not have a renderable view.
- **Reindex node tree** requires you to be logged in through the target tab.
- **Reindex node tree** and the **Properties** window need REST API access.
- **REST Search** needs the site context of the page, and your account needs access to the REST API.

### Sitevision detection

When you open the popup, it checks that the target tab shows a Sitevision website:

1. It reads Sitevision's page context from the page, or from the editor's content frame in edit mode.
2. If the page has no page context, it uses an earlier result for the same site from the current browser session.
3. Without an earlier result, it requests the site's start page through the target tab and looks for Sitevision's page context in its markup.

The result is cached per site (origin) in the extension's session storage:

- A page with a page context records the site as Sitevision.
- A start page check records whether the site runs Sitevision. If the start page responds with an error, the popup reports it and caches nothing, so the next time you open the popup, it checks again.
- The browser clears the cache when the browser session ends, and when the extension is reloaded or updated. Until then, a site rejected by the start page check stays rejected unless you open the popup from a page that has a page context.

> [!NOTE]
> The start page check can reject a Sitevision website, for example if you cannot view its start page or it is served without Sitevision's page context.

### Before you send requests

Some tools send requests to the site on your behalf. Know what each one does before you run it on a site:

- **Opening the popup** can request the site's start page, using your session on the site, to detect Sitevision.
- **Find login page** sends requests to several paths on the site's origin, without your session cookies.
- **Preview** in Reindex node tree only reads node data. **Start Reindex** sends reindex requests that update the site's search index, and nodes already reindexed are not rolled back. Reindexing unpublished nodes may remove them from the index.
- **REST Search** and the Properties window only read data, using your session on the site.

### Permissions

By default, the extension uses the temporary browser permissions granted when it is opened. Its tools remain tied to the target tab, even if you switch to another tab. Reading the `sv-cookie-consent` cookie requires additional permissions, which you can grant using the prompt in the popup. Optional completion notifications require notification permission.

#### Browser differences

Temporary access can end earlier if the tab is closed or permission is revoked. Firefox and Chromium also differ in how navigation affects access:

- Chromium: Access normally remains until the tab changes origin (protocol, domain name, or port).
- Firefox: Access may be lost when the tab reloads or loads another page, even on the same site.

Keep the target tab open while using the tools. If access is lost, open the extension and the tool again from the desired Sitevision tab. Some safeguards help prevent accidental navigation during an operation.

## Features

### Find login page

Find login endpoints on the target tab's origin.

1. Optionally, add extra paths under **Target paths** in Options.
2. In the popup, select **Find login page**.
3. Select the result link to open its URL in a new tab.

The search checks `/edit`, `/webdav/images/`, `/webdav/files/`, and the target paths configured in Options. Target paths are paths on the current site, not full URLs; enter one per line or separate them with commas. A leading slash is added if needed, and a path that points to another origin, such as `//example.com/login`, is skipped.

The search prefers a Sitevision login form. If none is found, an endpoint protected by HTTP Basic Auth can be reported as a fallback. A path that redirects to another origin is not treated as a login result.

The search follows up to five same-origin meta-refresh redirects, stopping earlier if it detects a loop. Meta-refresh targets on another origin are not followed.

### Reindex node tree

Discover and reindex supported content, starting at a node and continuing through its descendants.

1. Open the popup from the page, file, or image whose tree you want to reindex, and select **Reindex node tree**.
2. Check the displayed root node ID. It depends on the Sitevision context from which you opened the tool.
3. Choose whether to select **Reindex nodes with robotsIndex=false** and **Include unpublished nodes**, and adjust the delays if needed.
4. Select **Preview** to see which nodes will be processed.
5. Select **Start Reindex**.
6. Follow the log. Select **Cancel** to stop further requests.

> [!WARNING]
> Reindexing updates the site's search index. Nodes already reindexed are not rolled back if the operation stops or is cancelled.

You must be logged in through the target tab; without a valid session token, **Preview** and **Start Reindex** are unavailable.

#### Preview and node selection

**Preview** discovers nodes depth-first and shows which will be reindexed, which will be skipped because `robotsIndex=false`, and which are unsupported. It sends no reindex requests.

- Containers such as folders and repositories are traversed to reach their children, but are not reindexed themselves.
- The tool does not discover every possible node type.
- By default, nodes with `robotsIndex=false` are skipped, but their eligible descendants can still be processed. Select **Reindex nodes with robotsIndex=false** to include otherwise eligible nodes without changing that property.

#### Unpublished nodes

The root node and its properties are read from the offline model. If it is unpublished, **Include unpublished nodes** is selected automatically. You can change this option: when selected, discovery uses the offline model, which can include unpublished nodes and draft properties.

> [!WARNING]
> If the root is unpublished and **Include unpublished nodes** is not selected, no nodes are processed and its children are not traversed.

#### Reusing a preview

**Start Reindex** reuses a completed preview for the same tab, site, root, and model. The current **Reindex nodes with robotsIndex=false** setting still determines which eligible nodes are sent.

Changing **Include unpublished nodes** clears any cached preview; if the last operation was a preview, it also clears the log.

#### Delays and interruptions

Both delay settings default to 125 ms: one paces reindex requests and the other tree-discovery REST calls.
Entered delays are rounded up to the nearest 25 ms, with a maximum of 60000 ms.

> [!WARNING]
> Delays below 100 ms require confirmation and are more likely to cause rate limiting or an unresponsive session.

**Cancel** stops further requests; one already in progress may finish. Leaving or reloading the Sitevision tab during Preview or reindexing may show a browser confirmation. An invalid child-list response stops the operation and reports an error.

### REST Search

Query a searchable index on the current site using Solr syntax.

> [!NOTE]
> A search returns at most 500 hits; paging through further results is not supported yet. Results are shown as raw JSON.

1. In the popup, select **Open REST Search**.
2. Under **Search target**, choose the model version and an index.
3. Under **Search query**, enter a search term. The default query `*:*` is a starting point for matching all documents.
4. Optionally, add a **Filter query**, choose which **Fields** to return, and add sort fields under **Sorting**.
5. Select **Search** or press Ctrl/Command+Enter in the search term field.
6. Under **Results**, review the raw JSON. Change **Limit** to set the maximum number of returned hits, or use **Copy JSON** to copy the results to the clipboard.

The first sort field takes priority; later fields break ties.

#### Examples

These examples use fields from Sitevision's [Standard Index](https://developer.sitevision.se/docs/search/standard-index). Custom indexes can have different fields.

| Goal                                | Search term             | Filter query                                  | Sort                   |
| ----------------------------------- | ----------------------- | --------------------------------------------- | ---------------------- |
| Articles with "budget" in the title | `title.analyzed:budget` | `svtype:article`                              | `modified`, descending |
| Pages modified in the last 7 days   | `*:*`                   | `svtype:page AND modified:[NOW-7DAYS TO NOW]` | `modified`, descending |

#### Model version and index

The model version defaults to Offline in edit mode and Online otherwise. This setting selects the REST API model version, not necessarily an index with the same name. Changing versions reloads the indexes and keeps the selected index if it is still available; otherwise, the index named `Online` is selected when present.

The **Search request URL** below the title updates as you change the index, query, filter, returned fields, limit, or sort order. It is hidden while indexes are loading or unavailable. Open it to inspect the GET request that Search will send.

#### Running and updating searches

Use **Search** to run the first query or refresh it manually. After a successful search:

- Changing the model version, index, limit, or sort direction updates the results automatically.
- Text changes are applied when you leave the field.
- Removing a sort field also updates the results.
- Unchanged values do not trigger another search.

An automatic update uses the values from when the change was applied, while **Search** uses the current values of all fields, including the field you are editing.

Incomplete or invalid input does not trigger a search. This includes an empty search term and an added sort field without a field name. **Search** is also unavailable until an index is selected.

Previous results remain visible; a badge shows whether they are current, out of date, or being refreshed. If the first search is still running, later edits are marked as unsent.

> [!NOTE]
> The summary counts returned hits, not all matches. If the limit is reached, more hits may exist.

### Node properties

View a node's data as JSON in the Properties window.

1. In the popup, choose **Online** (published data) or **Offline** (editor data). The popup defaults to Offline in edit mode and Online otherwise.
2. Enter a node ID and select **Get node properties**, or select **Current node** or **Current user**.
3. In the Properties window, inspect the JSON or follow the link to the current REST request.

The current node and user depend on the information available in the Sitevision context. When either is unavailable, enter a node ID instead.

> [!NOTE]
> If the editor state cannot be read, the popup reports the error and disables **Current node** and **Reindex node tree**. Other available features, including entering a node ID, remain usable.

The Properties window shows, from the top:

- A link to the current REST request.
- **Version:** Online or Offline.
- **REST endpoint:** Properties (`.../properties`), Nodes (`.../nodes`), or Content nodes (`.../contentnodes`).
- Buttons for the previous and next node, copying the properties, and toggling word wrap. Word wrap is remembered locally.

The selected version and endpoint follow node navigation and browser history.

**Rich JSON view** in Options adds syntax highlighting and clickable, individually copyable node IDs. It also interprets 10- and 13-digit integers as Unix times in seconds and milliseconds, displays dates in the local time zone, and allows them to be copied individually as ISO 8601 dates in UTC. The original JSON remains unchanged when copied. The JSON theme changes colors only; with Rich JSON view off, node IDs are not clickable and dates are not displayed.

> [!NOTE]
> Rich JSON view may also show other 10- or 13-digit numbers as dates.

### Session parameters

Toggle the `profiling`, `jsdebug`, and `slimRender` session parameters for the current page:

- `profiling` displays profiling results.
- `jsdebug` loads unminified and unbundled CSS and JavaScript.
- `slimRender` enables lightweight rendering.

The controls are available on online pages, not in edit mode. Hover over or focus a control for a short description. The page reloads after an update if **Reload on parameter update** is enabled in Options; otherwise, reload it when needed.

> [!NOTE]
> The displayed `jsdebug` state is inferred from page assets and may be inaccurate.

### Consent cookie

The popup shows the accepted and denied entries in the site's `sv-cookie-consent` cookie, or reports that the cookie is missing. Use it when testing consent choices.

1. If the popup shows a permission prompt, select **Grant permissions** and accept the browser's request. Reading the cookie requires optional cookie and host permissions for that site.
2. Review the accepted and denied entries.
3. To test consent again, select **Delete consent cookie**.

> [!NOTE]
> Deleting the cookie reloads the page so the site can ask for consent again. This happens regardless of **Reload on parameter update**. Pages in edit mode are not reloaded.

## Options

Open Options from the popup's gear button. Changes apply when you select **Save**.

| Setting                           | Default | Scope  | Effect                                                                                                                          |
| --------------------------------- | ------- | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Language**                      | Auto    | Synced | Sets the extension's interface language. **Auto** follows the browser language; you can also choose **English** or **Swedish**. |
| **Extension color scheme**        | Auto    | Local  | **Auto** follows your system setting; you can also choose **Light** or **Dark**.                                                |
| **Target paths**                  | None    | Synced | Adds site-relative paths for Find login page to check.                                                                          |
| **Rich JSON view**                | On      | Synced | Enables syntax highlighting, clickable node IDs, and dates in Properties.                                                       |
| **JSON theme**                    | Default | Synced | Changes the Properties JSON colors; the preview uses sample data.                                                               |
| **Reload on parameter update**    | On      | Synced | Reloads the target page after a session-parameter change. Pages in edit mode are not reloaded.                                  |
| **Notify when operations finish** | Off     | Local  | Shows a system notification when Find login page, Preview, or Reindex finishes while its window is not focused.                 |

The **Scope** column shows where a setting is stored. **Synced** settings are stored in the browser's sync storage, which the browser can share between your devices when sync is enabled. **Local** settings are stored only in the current browser profile.

> [!NOTE]
> **Language** applies to the extension's controls and messages. This user guide and the release notes are written in English only, so they do not change with this setting.

Details:

- **Target paths:** Separate paths with newlines or commas; a leading slash is added if missing.
- **Notify when operations finish:**
  - Checking the option requests notification permission. Save to enable it, or save with it cleared to turn it off and remove the permission.
  - If permission was granted without saving, opening Options again removes it when no other Options view is open.
  - Notifications also appear when an operation is cancelled or fails. Select the notification to return to the tool, if its window is still open.
  - System notification and sound settings can affect delivery.

> [!NOTE]
> In Chromium, turning the option off may not revoke a notification permission you have granted. The browser may then not ask for permission again when you turn the option back on.

The version link at the bottom opens the release notes in a new tab.

## Troubleshooting

### The popup reports an error instead of showing the tools

- Make sure the browser tab shows a Sitevision website over HTTP(S).
- If the popup reports that the tab is not a Sitevision site although it is, the start page check rejected it; see [Sitevision detection](#sitevision-detection). Open the popup from a page that has a page context, or restart the browser to clear the cached result and check the start page again.
- If one section fails to load, the popup reports that section's error; other available features remain usable.

### A tool reports that the target tab is unavailable

The original tab was closed, navigated away, or lost its temporary permissions.

- Firefox: Reloading the tab or loading another page in it can end access. An open popup closes when the tab loads a page.
- Chromium: Access normally ends when the tab changes origin.

Open the extension and the tool again from the desired Sitevision tab.

### No notification appears

- Check that **Notify when operations finish** is saved as enabled and that notification permission was granted.
- Notifications appear only when the tool's window is not focused.
- Check the system notification and sound settings.

### Preview and Start Reindex are unavailable

- You are not logged in through the target tab, so no valid session token was found. Log in on the site, then open the popup and the tool again.
- The root node's properties cannot be read because of a REST API or access problem. Read the error shown in the Reindex window, verify REST API access, and try again.

### A reindex stopped, was cancelled, or completed with failures

- Nodes already reindexed are not rolled back. Run the operation again if needed.
- A failed reindex request for a single node is logged, and the operation continues with the next node. The failed node IDs are listed when the operation ends, and the status reads **Reindex completed with failures**.
- The operation stops after five consecutive failed reindex requests, or at the first request that is denied (HTTP 401 or 403) or rate limited (HTTP 429).
- An invalid child-list response stops the operation and reports an error.
- If the site starts rate limiting or the session becomes unresponsive, increase the delays.

### A REST search is denied or does not run

- **Access denied:** Check your Sitevision session, access, and REST API settings.
- **Open REST Search is disabled:** The page does not provide a Sitevision site ID. Open the popup from a Sitevision page that provides its site context.
- **Nothing happens:** Check for an empty search term, an empty sort field, or a missing index selection.

### Current node is disabled or unavailable

- The editor state could not be read, or the Sitevision context does not provide a current node.
- Enter the node ID manually instead.

### The consent cookie is not shown

- Grant the cookie permissions using the prompt in the popup.
- If the popup reports that the cookie is missing, the site has not set it yet, or it was deleted.
