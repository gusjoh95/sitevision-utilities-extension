# Sitevision Utilities Extension

A Manifest V3 browser extension for Sitevision developers. It uses native JavaScript modules and supports Chrome-based browsers and Firefox.

[![Get the extension on Chrome Web Store](./assets/docs/chrome_web_store.png)](https://chromewebstore.google.com/detail/sitevision-utilities/mddhjfmdpmfplpmiamdpmebndmhakaia) [![Get the extension on Mozilla Add-ons](./assets/docs/get-the-addon-ff.png)](https://addons.mozilla.org/en-US/firefox/addon/sitevision-utilities/)

**Using the extension?** Start with the [User Guide](src/resources/docs/user-guide.md) for feature behavior, options, and permissions. Release history is maintained as one Markdown file per version in [`src/resources/releases`](src/resources/releases/) and shown in the extension's **What's new** view.

## System overview

- **Runtime:** Native ES modules; no bundling or transpilation.
- **Browser API:** Uses `browser.*`. Chromium support requires Chrome 148 or newer.
- **Manifests:** `src/manifest.chrome.json` and `src/manifest.firefox.json` are source templates. `src/manifest.json` is generated locally and should not be edited.
- **Permissions:** Uses temporary active-tab access for most features. Cookie inspection requires optional cookie and host permissions; completion notifications require optional notification permission. See the [User Guide](src/resources/docs/user-guide.md).

### Source layout

```text
src/
├── api/             Shared browser and Sitevision helpers
├── background/      Extension lifecycle and tab listeners
├── resources/       Styles, icons, user guide, and release notes
└── views/           Popup, options, properties, login, reindex, search, docs, and changelog pages
```

`src/api/index.js` is the shared API facade. Each view is a browser page with its own HTML entry point and JavaScript module.

## Development

For Sitevision API references and platform-specific notes, see the [Sitevision development guide](docs/sitevision-development.md).

Install dependencies and select the manifest for the browser you are developing against:

```bash
npm install
npm run dev:ch   # Chrome, Edge, or Brave
# or
npm run dev:ff   # Firefox
```

Then load `src/` as an unpacked extension. Re-run the matching `dev` command when switching browsers; it copies the selected manifest template to the generated `src/manifest.json`.

## Validation

- `npm test` runs the Node.js regression tests; see [tests/README.md](tests/README.md) for the test helpers and conventions.
- `npm run test:browser` runs the separate Chromium and Firefox tests. Install their Playwright browsers with `npx playwright install chromium firefox`.
- `npm run lint` runs ESLint against the whole repository, including `tests/` and `scripts/`.
- `npm run lint:src` runs ESLint against `src/` only.
- `npm run typecheck` checks JavaScript, JSDoc, and type declarations in `src/` and `types/` without emitting files.
- `npm run check:theme-contrast` checks JSON theme contrast.
- `npm run format:check` checks repository formatting; `npm run format` applies formatting.

CI runs format checking, linting, type checking, theme contrast validation, the Node.js suite, and
the separate browser suite.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

### Store screenshots

The screenshot script runs the real views in Playwright with mock browser APIs and fictional Sitevision data. Page requests are intercepted locally; it does not connect to a real Sitevision site or perform a reindex. It is a visual aid, not a browser-extension integration test.

After installing dependencies, install Playwright's Chromium once and generate screenshots:

```bash
npx playwright install chromium
npm run screenshots
```

By default this captures ten scenarios across eight views, including popup cookie and reindex preview variants, in English, light mode, at 640 × 400 pixels. Files are written to `assets/store/generated/<size>/<locale>/<theme>/`, which is gitignored. Re-running overwrites generated files for the selected scenarios, but does not touch the existing store screenshots.

Options can be combined, for example:

```bash
npm run screenshots -- --locale=sv --theme=dark --size=1280x800 --view=re-index-preview
```

Supported locales are `en` and `sv`; themes are `light` and `dark`; sizes are `640x400` and `1280x800`. View names are `popup`, `popup-cookies`, `properties`, `options`, `find-login`, `re-index`, `re-index-preview`, `search`, `docs`, and `changelog`. The guide and release notes are English regardless of the locale setting.

Each view is rendered at an approximate native viewport size: the popup is 320 pixels wide with a content-dependent height, Properties uses 1000 × 600, and the other views use 800 × 600. The latter is a representative choice for options and documentation, whose actual browser-managed size may vary. Window frame sizes also differ by browser and OS. The result is scaled to fit and centered against a contrasting theme-dependent background; that background is a presentation aid, not an actual browser window.

Long views may be cropped or scrolled to show the relevant content. Review legibility and store compliance before publishing: Chrome requires square corners and full-bleed screenshots without padding, and Firefox store requirements have not been verified by this script.

## Releases

Versions use four numeric components: `MAJOR.MINOR.PATCH.HOTFIX`. Keep browser manifest versions aligned unless a release intentionally targets one browser.

For a release, update the source manifests, add `src/resources/releases/<version>.md`, and add the version to `src/resources/releases/versions.json`. Set `hotfixTarget` to `chrome` or `firefox` only for platform-specific notes. `npm run create-release` validates the notes and catalogue, then creates browser-specific archives under `dist/`, using the default locale's extension name for their filenames. It refuses a manifest version older than the newest version listed for that browser in the catalogue, which catches a forgotten version bump. After validation, it asks for confirmation if the manifests differ in a shared key other than `background`, which must differ between the browsers.

Use `--force` to overwrite existing archives, `--yes` to skip prompts, and `--allow-older` to build an older release line deliberately. The release script may limit output to the higher-version browser when manifest versions differ.

## License

Project code is licensed under GPL-3. Third-party assets retain their own licenses; see [COPYING](COPYING) and the notices in `src/resources/icons/bootstrap/`.
