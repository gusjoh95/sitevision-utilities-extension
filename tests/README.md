# Tests

Run the Node.js suite with `npm test`. A single file can be run with `node --test tests/node/path/to/file.test.js`.

The Node.js tests import the real modules from `src/` and replace the browser, DOM and network with doubles. Documentation view tests register only IDs found in the real HTML, so a missing required element fails the test. Outside `src/api`, import shared API code through `src/api/index.js`, as the source does.

Run the separate browser suite with `npm run test:browser`; install its browsers first with `npx playwright install chromium firefox`. Each command discovers tests only in its own tree. The search view runs in Chromium and Firefox with simulated extension APIs. Installed Chromium extension tests use real extension APIs and a local fixture for search, popup-to-Properties, Properties history, and reindex preview. The popup is opened as an extension page rather than as the browser's action popup. The fixture rejects non-GET requests, honours the requested node types and properties for child-node lists, and the tests do not connect to a real Sitevision installation. An installed Firefox extension is not tested.

## Layout

- `node/`: Node.js regression tests, organized into `api/`, `background/`, `views/<view>/`, `scripts/` (the repository scripts under `scripts/`) and `integration/` (behavior that spans several modules, such as target-tab boundaries, popup initialization and localization). Its `helpers/` directory owns the simulated DOM and extension environment.
- `browser/mocked/`: Playwright tests with simulated extension APIs in Chromium and Firefox.
- `browser/installed/`: Playwright tests with the installed Chromium extension and its local Sitevision fixture.
- `shared/`: test naming and locale assertions used by both suites.

## Test names

Every test file declares a tag once, and the runner output shows it in front of each name, for example `[search] busy search blocks duplicate submissions`.

```js
import { tagged } from '../../helpers/support.js';

const test = tagged('search');
```

Use `test` from `tagged(...)` instead of importing it from `node:test`. Tags name the area under test: `api`, `popup`, `properties`, `search`, `re-index`, `find-login`, `options` (option storage and migration), `status` (shared status UI), `docs`, `lint`, `locales`, `release`, `target` (target-tab and origin boundaries), `screenshots`, and `browser`. Reuse an existing tag when it fits, and add a new one only for a new area.

## Writing a view test

Build a small local harness on `createEnvironment` and drive the view with events. The search view is the reference example: its harness is [`node/helpers/search.js`](node/helpers/search.js), and its tests are split by concern into form, indexes, scheduling and lifecycle files under [`node/views/search/`](node/views/search/).

```js
const env = createEnvironment(t, {
  url: viewUrl('views/search/search.html', { origin, anchorTabId: 42 }),
  respond: ({ url }) => ({ id: '1' }), // answers fetch(); returning undefined fails the test
});
await importFresh('views/search/search.js'); // fresh module instance per test
await env.$('#search-form').emit('submit');
assert.equal(env.$('#error').textContent, env.message('search_queryRequired'));
```

`createEnvironment(t, options)` installs `window`, `document`, `browser`, `fetch` and related globals, and restores them after the test. It returns what the test needs to arrange and assert:

- **Recorded activity:** `requests` (with the tab that performed each one), `executions`, `sentMessages`, `createdWindows`, `createdTabs`, `createdNotifications`, `clipboard.writes`.
- **State:** `permissions`, `cookies`, `setTab`, `closeTab`, `setLocale`.
- **Failure and timing injection:** `hooks` (`beforeTabAccess`, `beforeExecute`, `onSendMessage`) and `failWithRuntimeError(api, method, message)`.
- **Localization:** `message(key, ...substitutions)` and `messagePattern(key, ...substitutions)`.

Options such as `elements`, `missingElements`, `settings`, `browser` (deep-merged over the default), `globals` and `locale` are documented in [`node/helpers/environment.js`](node/helpers/environment.js).

## Conventions

- **Assert on messages, not copy.** Compare against `env.message(key, ...)`, so that wording changes do not break tests. Use `messagePattern` with `ANY` when part of a text is unknown, such as an elapsed time. Literal text is fine when the test serves it itself (for example documentation fixtures) or when it does not come from `_locales`.
- **Do not register every element.** Elements are created on demand per exact selector, so a view can query a new element without breaking existing tests. Register an element only to give it initial state, or list it in `missingElements` to simulate its absence.
- **Drive behavior through events.** Use `element.emit('click')`, `window.emit('pagehide')` and `env.emitRuntimeMessage(...)`. Avoid reaching into handlers or view internals.
- **Hold operations in flight with `deferred()`** and `startedBefore(...)` rather than timers. `installFakeClock` replaces `setTimeout` and `performance.now` for delay behavior. `installImmediateTimers` runs timers on the next event-loop turn while honouring `clearTimeout`, for debounced work that must still be cancellable.
- **Prefer fixtures over stubs of the code under test.** Injected functions run for real against the fake `document` and `window`.
- **Cover rejected input too.** Add the negative cases next to the accepted ones. For example, `view-boundaries.test.js` includes a non-HTTP origin so that removing the protocol check fails the suite.
- **Keep helpers generic.** View-specific setup, such as the reindex node tree in `helpers/reindex.js`, belongs in a helper named after the view. Extend `FakeElement` or `createEnvironment` only when several test files need the change.

## Locale test

`integration/locale-messages.test.js` checks that `en` and `sv` define the same keys and use the same `$1`-style placeholders, and that no message is empty. It does not check wording; review translations by reading them.

## Known limits

- The DOM double implements what the views use: a compound selector with tag, class, id and attribute parts, with no combinators. Extend `FakeElement.matches` if a view needs more.
- `npm run lint:src` does not cover `tests/`; `npm run lint` does.
- Coverage can be checked with `node --test --experimental-test-coverage "tests/node/**/*.test.js"`, but view entrypoints are under-reported: `importFresh` loads a new module instance per test, and the report keeps only one of them per file.
