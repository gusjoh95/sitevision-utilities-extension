import fs from 'fs';
import path from 'path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { ZipArchive } from 'archiver';

const ARGV = new Set(process.argv);
const FORCE_OVERWRITE = ARGV.has('--force') || ARGV.has('-f');
const FORCE_YES = ARGV.has('--yes') || ARGV.has('-y');
const ALLOW_OLDER = ARGV.has('--allow-older');

// Chromium requires `service_worker`, while Firefox requires `scripts`.
const EXPECTED_DIFF_KEYS = new Set(['background']);

const TARGETS = {
  chrome: { path: path.resolve('src/manifest.chrome.json') },
  firefox: { path: path.resolve('src/manifest.firefox.json') },
};

// Load manifests
for (const config of Object.values(TARGETS)) {
  if (!fs.existsSync(config.path)) {
    console.error(`\x1b[31mError: Missing ${config.path}\x1b[0m`);
    process.exit(1);
  }
  config.manifest = JSON.parse(fs.readFileSync(config.path, 'utf8'));
}

/** Compare shared keys between two objects, ignoring intentional platform differences. */
function findDiffs(objA, objB) {
  return Object.keys(objA)
    .filter(
      (key) =>
        !EXPECTED_DIFF_KEYS.has(key) &&
        key in objB &&
        JSON.stringify(objA[key]) !== JSON.stringify(objB[key])
    )
    .map((key) => ({ key, chromeVal: objA[key], firefoxVal: objB[key] }));
}

/** Compare dotted numeric versions; returns -1, 0, or 1. */
function compareVersions(a, b) {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

/** Prompt user for confirmation in CLI. */
async function askConfirmation(query) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(query);
  rl.close();
  return ['y', 'ja'].includes(answer.trim().toLowerCase());
}

// 1. Version check & target filtering
let activeTargets = Object.keys(TARGETS);
const vChrome = TARGETS.chrome.manifest.version;
const vFirefox = TARGETS.firefox.manifest.version;
const vDiff = compareVersions(vChrome, vFirefox);

if (vDiff !== 0) {
  const highest = vDiff > 0 ? 'chrome' : 'firefox';
  const lowest = vDiff > 0 ? 'firefox' : 'chrome';
  console.log(
    `\x1b[33m\n[VERSION MISMATCH] ${highest.toUpperCase()} (${TARGETS[highest].manifest.version}) > ${lowest.toUpperCase()} (${TARGETS[lowest].manifest.version}).\x1b[0m`
  );

  if (!FORCE_YES) {
    if (
      await askConfirmation(
        `\x1b[35mBuild ONLY higher version target (${highest.toUpperCase()})? (y/N): \x1b[0m`
      )
    ) {
      activeTargets = [highest];
      console.log(`\x1b[36mTarget filtered: Building only for ${highest.toUpperCase()}.\x1b[0m`);
    } else {
      console.log('\x1b[36mProceeding to build BOTH targets despite version mismatch.\x1b[0m');
    }
  } else {
    activeTargets = [highest];
  }
}

// 2. Validate the release notes and catalogue for every version being built
const RELEASES_DIR = path.resolve('src/resources/releases');
const VERSIONS_FILE = path.join(RELEASES_DIR, 'versions.json');

if (!fs.existsSync(VERSIONS_FILE)) {
  console.error(`\x1b[31mError: Missing ${VERSIONS_FILE}\x1b[0m`);
  process.exit(1);
}

const catalogue = JSON.parse(fs.readFileSync(VERSIONS_FILE, 'utf8'));
const releasedVersions = Array.isArray(catalogue?.releases) ? catalogue.releases : [];

for (const target of activeTargets) {
  const version = TARGETS[target].manifest.version;

  const newestListed = releasedVersions
    .filter((release) => !release.hotfixTarget || release.hotfixTarget === target)
    .map((release) => release.version)
    .reduce(
      (newest, candidate) => (compareVersions(candidate, newest) > 0 ? candidate : newest),
      version
    );
  if (newestListed !== version && !ALLOW_OLDER) {
    console.error(
      `\x1b[31mError: The ${target} manifest version v${version} is older than v${newestListed} in ${VERSIONS_FILE}. Update the manifest version, or pass --allow-older to build an older release.\x1b[0m`
    );
    process.exit(1);
  }

  const notesPath = path.join(RELEASES_DIR, `${version}.md`);
  if (!fs.existsSync(notesPath)) {
    console.error(
      `\x1b[31mError: Missing release notes for v${version} (expected ${notesPath}).\x1b[0m`
    );
    process.exit(1);
  }
  const notes = fs.readFileSync(notesPath, 'utf8');
  if (/^## Unreleased\s*$/m.test(notes)) {
    console.error(
      `\x1b[31mError: Release notes for v${version} are unfinished (## Unreleased).\x1b[0m`
    );
    process.exit(1);
  }

  const entry = releasedVersions.find((release) => release.version === version);
  if (!entry) {
    console.error(
      `\x1b[31mError: v${version} is not listed in ${VERSIONS_FILE}. Add it to the catalogue before releasing.\x1b[0m`
    );
    process.exit(1);
  }

  if (entry.hotfixTarget && entry.hotfixTarget !== target) {
    console.error(
      `\x1b[31mError: v${version} is marked as a '${entry.hotfixTarget}'-only hotfix in ${VERSIONS_FILE}, but is being built for ${target}.\x1b[0m`
    );
    process.exit(1);
  }
}

// 3. Confirm unexpected differences between the manifests
const diffs = findDiffs(TARGETS.chrome.manifest, TARGETS.firefox.manifest);
if (diffs.length > 0) {
  console.log('\x1b[33m\n[WARN] Unexpected differences between shared manifest keys:\x1b[0m');
  for (const { key, chromeVal, firefoxVal } of diffs) {
    console.log(
      `\x1b[36m Key: "${key}"\x1b[0m\n   Chrome : ${JSON.stringify(chromeVal)}\n   Firefox: ${JSON.stringify(firefoxVal)}`
    );
  }
  console.log('');

  if (
    !FORCE_YES &&
    !(await askConfirmation('\x1b[35mBuild with these differences? (y/N): \x1b[0m'))
  ) {
    console.log('\x1b[31mBuild aborted by user.\x1b[0m');
    process.exit(0);
  }
}

/** Helper to build a target-specific zip package using its own manifest. */
async function buildPackage(target) {
  const { manifest, path: manifestPath } = TARGETS[target];
  let name = manifest.name;
  const localizedName = /^__MSG_(\w+)__$/.exec(name);
  if (localizedName) {
    const messagesPath = path.resolve('src', '_locales', manifest.default_locale, 'messages.json');
    const messages = JSON.parse(fs.readFileSync(messagesPath, 'utf8'));
    name = messages[localizedName[1]]?.message;
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error(`Missing localized manifest name ${localizedName[1]} in ${messagesPath}`);
    }
  }
  name = name.toLowerCase().replace(/\s+/g, '-');
  const version = manifest.version.toLowerCase().replace(/\s+/g, '-');
  const zipName = `${name}_${version}.zip`;

  const targetDir = path.resolve('dist', target);
  const outputPath = path.join(targetDir, zipName);

  fs.mkdirSync(targetDir, { recursive: true });

  if (fs.existsSync(outputPath)) {
    if (FORCE_OVERWRITE) {
      console.log(`\x1b[36m[${target}] --force detected: Overwriting "${zipName}"...\x1b[0m`);
      fs.unlinkSync(outputPath);
    } else {
      throw new Error(
        `[${target}] "${zipName}" already exists in /dist/${target}/. Use --force (-f) to overwrite.`
      );
    }
  }

  const output = fs.createWriteStream(outputPath);
  const archive = new ZipArchive({ zlib: { level: 9 } });

  const completed = new Promise((resolve, reject) => {
    output.on('close', () => {
      console.log(
        `\x1b[32m[${target}] Zip created: ${outputPath} (${archive.pointer()} total bytes)\x1b[0m`
      );
      resolve();
    });
    output.on('error', reject);
    archive.on('warning', (err) => {
      if (err.code !== 'ENOENT') reject(err);
    });
    archive.on('error', reject);
  });

  archive.pipe(output);

  const IGNORED_MANIFESTS = new Set([
    'manifest.chrome.json',
    'manifest.firefox.json',
    'manifest.json',
  ]);
  archive.directory('src/', false, (entry) => (IGNORED_MANIFESTS.has(entry.name) ? false : entry));
  archive.file(manifestPath, { name: 'manifest.json' });

  await Promise.all([archive.finalize(), completed]);
}

// 4. Execute builds
try {
  for (const target of activeTargets) {
    await buildPackage(target);
  }
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`\x1b[31mRelease failed: ${msg}\x1b[0m`);
  process.exitCode = 1;
}
