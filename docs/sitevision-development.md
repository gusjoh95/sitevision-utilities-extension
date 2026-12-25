# Sitevision development notes

This guide collects Sitevision references and project-specific context for extension development.
It is not a complete API reference. The official sources below were checked on 2026-12-25;
Sitevision versions and individual installations may differ.

## Where to look

| Question                                      | Reference                                                                                                                                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What does this site's Model REST API support? | The site's `/rest-api/doc`. It describes the installed version and requires the REST API to be activated and the user to have the DEVELOPER permission. See [Model REST API](https://developer.sitevision.se/docs/rest-api/model-rest-api). |
| What does the latest Model REST API support?  | [REST API endpoints](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints). Sitevision notes that this documentation can differ from an installation's version.                                                           |
| Which nodes and properties exist?             | [Node types](https://developer.sitevision.se/docs/public-api/node-types) and the linked documentation for each type.                                                                                                                        |
| How does the data model work?                 | [JCR Model API](https://developer.sitevision.se/docs/public-api/jcr-model-api).                                                                                                                                                             |
| What does a server-side utility do?           | [Utilities API](https://developer.sitevision.se/docs/public-api/utilities-api) and [Public API Javadoc](https://developer.sitevision.se/webdav/files/apidocs/overview-summary.html).                                                        |
| What do common debugging parameters do?       | [Soleil's Sitevision tips](https://docs.soleil.se/sitevision/tips/), a third-party reference.                                                                                                                                               |

When checking API compatibility, consult the target site's version and the Javadoc's `@since`
and `@deprecated` markers. An example in the latest documentation is not proof that the same
behavior exists in every installation.

## API boundaries

### Public API and JCR

According to the [Public API documentation](https://developer.sitevision.se/docs/public-api),
the Public API consists of the JCR Model API and the Utilities API. The Javadoc covers both.
Sitevision describes its JCR implementation as level 1, so the JCR model itself is read-only;
some JCR operations are unsupported. This does **not** make every other Sitevision API read-only:
the Model REST API, for example, has endpoints for modifying data.

The JCR tree consists of nodes with identifiers, types, children and properties. Sitevision's
[JCR documentation](https://developer.sitevision.se/docs/public-api/jcr-model-api) notes that
parent and path operations are not supported for every node, especially `sv:portlet`.
JCR does not allow null properties: a missing property can cause an exception when accessed
through raw JCR. Do not infer the shape of a REST response from that rule alone.

Sitevision recommends utility interfaces such as `PropertyUtil` or `Properties` for server-side
property access. These utilities and their `require` examples are for Sitevision server-side
contexts; they are not browser APIs or REST endpoints. Metadata can also appear as a node
property under its metadata identifier. See [node types](https://developer.sitevision.se/docs/public-api/node-types)
and verify property availability for the relevant type and installation.

#### Node structure and discovery

- An [`sv:archive`](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svarchive)
  contains articles; an [`sv:folder`](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svfolder)
  is a general container that can occur in several parts of the model.
- [`sv:pageContent`](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svpagecontent)
  contains local image and file repositories for a page or article. For example, the
  [`sv:localFileRepository`](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svlocalfilerepository)
  contains files uploaded to that page or article. Traversing only site-wide asset repositories
  does not discover those local assets.
- **Repository behavior:** the extension's current reindex traversal does not include
  `sv:pageContent` or the local repository types in its discoverable set. Do not interpret its
  preview as an exhaustive list of every asset in the model. See
  [nodeTypes.js](../src/views/re-index/modules/nodeTypes.js).

Sitevision describes a page's `robotsIndex` property as controlling whether it may be indexed by
web robots. The extension's decision to skip a node during reindexing when this property is false
is a project behavior; that property description alone does not establish how Sitevision's
search indexes handle the node. See the [page node documentation](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svpage).

### Model REST API

The [Model REST API](https://developer.sitevision.se/docs/rest-api/model-rest-api) exposes the
same underlying model. External access must be enabled on the site and remains subject to the
user's Sitevision authentication and permissions.

Sitevision's server-side [`RestApi` utility](https://developer.sitevision.se/webdav/files/apidocs/senselogic/sitevision/api/script/RestApi.html)
is different from the extension's HTTP requests: it invokes the local REST API without an outgoing
HTTP connection and can do so even when external REST access is disabled. It uses the current
model version; the separate [`VersionedRestApi`](https://developer.sitevision.se/webdav/files/apidocs/senselogic/sitevision/api/script/VersionedRestApi.html)
selects a specific version. Neither is available as a browser-side API.

The documented URL pattern is `/rest-api/1/{model-version}/{node-id}/{method}` when using an
identifier. Model version `0` is offline/editor data and `1` is online/published data.
Sitevision recommends identifier-based URLs over paths and generally recommends the online model
for external visitor-facing use. The extension also deliberately supports offline data for
editor workflows; do not assume that a model version selects a search index with the same name.

In this repository, [sitevisionRest.js](../src/api/sitevision/sitevisionRest.js) constructs
identifier-based requests for node properties, children and search results. Requests run through
the original target tab; see [targetTab.js](../src/api/browser/targetTab.js). A working browser
permission does not itself grant Sitevision access or enable the REST API.

#### Endpoints used by the extension

The following details come from Sitevision's latest endpoint documentation; check the target
site's documentation for its version and authorization requirements.

- [`properties`](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints/properties)
  returns an object for a JCR node. Its documented `PUT` is limited to `sv:simpleUser` in the
  external principal repository, not a general-purpose property update.
- [`nodes`](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints/nodes)
  returns subnodes and can filter their types and request properties. The documented default
  limit is 100,000; `skip` and `limit` are available since 4.5. The extension's current child
  discovery does not request additional pages, so it should not be assumed to enumerate more
  than the endpoint returns in one response.
- [`contentnodes`](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints/contentnodes)
  returns headless content for supported page, article and template types, not arbitrary JCR
  children. Legacy text modules may be excluded; the `MARKDOWN` text format is documented since
  2025.07.1.
- [`search`](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints/search)
  queries a node or application index using Solr syntax and returns only hits the caller can
  read. Since 2022.10.2, the documented limit is clamped to 1-500; a requested limit therefore
  does not necessarily equal the effective limit. Application indexes can have extra access
  restrictions.

The `nodes` and `properties` references also list additional permissions for principal-related
types. A successful request for one node does not imply access to every node type.

#### Search fields versus node properties

The [Standard Index](https://developer.sitevision.se/docs/search/standard-index) documents its
own fields and indexed types. It includes page-like nodes, files and images, but its documented
type list does not include folders or archives. Searching it is not equivalent to traversing
the JCR tree.

An index field and a JCR property with the same name need not have the same meaning or type:
the Standard Index's `published` is a date, while the
[page node's](https://developer.sitevision.se/docs/public-api/node-types/node-types/2024-09-19-svpage)
`published` property is a boolean. The index's `lastpublished` field represents the last update
for non-publishable files and images. Custom indexes can have different fields or external data; see
[Custom Index](https://developer.sitevision.se/docs/search/custom-index).

### Edit API and reindexing

**Repository behavior, not a verified public API contract:** the reindex workflow discovers nodes
with Model REST API calls in [reindexQueue.js](../src/views/re-index/modules/reindexQueue.js),
then sends a `PUT` request to an Edit API endpoint with a CSRF token in
[editApi.js](../src/views/re-index/modules/editApi.js). The Public API and JCR references above
do not establish the Edit API's compatibility, supported versions or response contract.
Verify changes against an appropriate Sitevision installation rather than extrapolating from JCR.

[nodeTypes.js](../src/views/re-index/modules/nodeTypes.js) distinguishes types the extension
traverses from types it attempts to reindex. This is the extension's supported subset, not an
exhaustive list of Sitevision node types. A skipped `robotsIndex=false` node can still have
eligible descendants; the override does not change the property. See the
[user guide](../src/resources/docs/user-guide.md) for the exposed workflow.

#### Observed editor context

The following observations were made while navigating between edit and published views on one
authenticated site on 2026-12-25. The Sitevision version is unknown; other installations, views
and loading states may differ. These are not a public API contract or a test of the extension.
A fuller inventory is maintained privately for use by maintainers. Do not publish
installation-specific values or credentials.

- In the inspected edit views, the path was `/edit/<node-id>` and the top window exposed
  `editor.appContext`. `sv.PageContext` was present in the same-origin `#content-frame`, not on
  the top window. The frame's `pageId` and `editor.appContext.nodeId` matched the URL node ID.
- After selecting **Klar**, the same page had `sv.PageContext` on the top window, no
  `editor.appContext` and no `#content-frame`. Its `pageId` matched the ID in the editor toolbar's
  edit link. That toolbar itself used an iframe, so the mere existence of an iframe did not
  identify edit mode. No IDs or other values were recorded.
- `editor.appContext.lastNode` was absent in the first edit view. In a later edit state,
  `lastNode.page` existed but differed from that view's URL node ID. After leaving and returning
  to the same page, `lastNode` was absent again. This does not establish its update rules or
  behavior for a bare `/edit` URL.
- In the inspected edit frame, `userIdentityReadTimeout`, `userLocale`, `useServerSideEvents`
  and `nodeIsReadOnly` were absent from `sv.PageContext`; all four were present on the top window
  in the published view of the same page. They are declared as required in the extension's
  [PageContext type](../src/api/sitevision/pageContext.js), but should not be assumed present
  in every context.

## Debugging parameters

[Soleil's tips](https://docs.soleil.se/sitevision/tips/) describe `jsdebug`, `profiling`,
`slimRender` and preview URL parameters. The extension provides controls for the first three;
see [sessionParams.js](../src/api/sitevision/sessionParams.js) and the
[user guide](../src/resources/docs/user-guide.md). Sitevision introduced its optional lightweight
rendering mode in 2024.08.1 and notes compatibility considerations for existing sites and custom
solutions in its [rendering announcement](https://developer.sitevision.se/archives/developer-news/developer-news/2024-09-11-optimized-loading-of-resources).
Soleil also documents a preview URL for unpublished pages; this does not establish that preview
works without authorization or that its behavior is identical across versions.

Sitevision supports a [content security policy without `unsafe-inline`](https://developer.sitevision.se/archives/developer-news/developer-news/2022-08-09-content-security-policy-and-inline-javascript)
for scripts since 2022.08.1. The article describes nonces for page scripts; do not assume those
rules describe every browser extension injection mechanism. Test the actual mechanism and target
site policy when changing injected code.

## Offline Javadoc

The [official Javadoc overview](https://developer.sitevision.se/webdav/files/apidocs/overview-summary.html)
links to a downloadable archive. The third-party
[sitevision-dash-docs](https://github.com/hampusn/sitevision-dash-docs) project generates a
docset from that archive and documents installation with Dash or Zeal. Check its
[build metadata](https://hampusn.github.io/sitevision-dash-docs/build.json) against the official
version before relying on it.

A local Javadoc or docset is optional: it does not replace node-type documentation or the target
site's version-specific REST documentation, and it is not automatically available to coding
assistants. Check the applicable rights before copying or distributing third-party documentation
in this repository.

## Further practical references

These [Soleil](https://docs.soleil.se/) pages are third-party examples, not Sitevision API
contracts. Their script examples run inside Sitevision, not in this browser extension.

- [Internal IDs](https://docs.soleil.se/sitevision/internal-ids/) lists observed ID prefixes and
  their internal names. Use it as a diagnostic aid, not an exhaustive or version-independent
  type contract; use the actual node type when determining behavior.
- [Finding add-ons](https://docs.soleil.se/sitevision/hitta-tillagg/) demonstrates an inventory
  based on search results and explicitly limits it to indexed pages and articles. It does not
  establish coverage of unpublished or other unindexed content. Its server-side `SearchUtil`
  example is not the REST `search` endpoint and should not be assumed to have identical limits.
- [Menu examples](https://docs.soleil.se/sitevision/hamta-menyalternativ/) use the server-side
  `NodeIteratorUtil.getMenuItems`. The [official Javadoc](https://developer.sitevision.se/webdav/files/apidocs/senselogic/sitevision/api/node/NodeIteratorUtil.html)
  describes default menu items as non-hidden items readable by the current user, so this is not
  a general-purpose iterator for every child node.
- [Related metadata](https://docs.soleil.se/sitevision/hamta-relaterad-information/) illustrates
  values with different types. Sitevision's [MetadataUtil Javadoc](https://developer.sitevision.se/webdav/files/apidocs/senselogic/sitevision/api/metadata/MetadataUtil.html)
  also documents inherited metadata. Neither example establishes a single REST response shape for
  all metadata types. Soleil's [metadata guidelines](https://docs.soleil.se/guidelines/sitevision/05metadata/)
  give a practical inheritance example; their naming conventions are not Sitevision requirements.
- [Mediaflow content](https://docs.soleil.se/sitevision/mfp-image/) illustrates reading a
  particular app's headless `contentnodes` data. Its app-specific structure is an example, not
  a generic shape guaranteed for other apps or versions; consult the
  [contentnodes endpoint](https://developer.sitevision.se/docs/rest-api/model-rest-api/endpoints/contentnodes)
  and the relevant app's documentation.

## Adding findings

For new findings, distinguish official documentation from observed behavior and assumptions.
Include a source or a reproducible, sanitized scenario, the affected Sitevision version when
known, and any relevant limitations. Do not add site credentials, session tokens, cookies,
personal data or other sensitive information. Mock tests do not establish behavior on a real
Sitevision installation.
