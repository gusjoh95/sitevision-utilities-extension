import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { tagged } from '../helpers/support.js';

const test = tagged('release');

const script = fileURLToPath(new URL('../../../scripts/create-release.js', import.meta.url));

async function createReleaseFixture(t, { name, messages, chrome = {}, firefox = {}, releases }) {
  const root = await mkdtemp(path.join(tmpdir(), 'sitevision-release-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const src = path.join(root, 'src');
  await mkdir(path.join(src, '_locales', 'en'), { recursive: true });
  await mkdir(path.join(src, 'resources', 'releases'), { recursive: true });
  const manifest = (overrides) =>
    JSON.stringify({ name, default_locale: 'en', version: '1.3.0.0', ...overrides });
  await Promise.all([
    writeFile(path.join(src, 'manifest.chrome.json'), manifest(chrome)),
    writeFile(path.join(src, 'manifest.firefox.json'), manifest(firefox)),
    writeFile(path.join(src, '_locales', 'en', 'messages.json'), JSON.stringify(messages)),
    writeFile(path.join(src, 'resources', 'releases', '1.3.0.0.md'), '# Release'),
    writeFile(
      path.join(src, 'resources', 'releases', 'versions.json'),
      JSON.stringify({ releases: releases ?? [{ version: '1.3.0.0' }] })
    ),
  ]);
  return root;
}

const runRelease = (root, args = ['--yes'], input = '') =>
  spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', input });

const archiveExists = (root, target) =>
  readFile(path.join(root, 'dist', target, 'sitevision-utilities_1.3.0.0.zip')).then(
    () => true,
    () => false
  );

test('release packages use the default locale name and retain the original manifest', async (t) => {
  const root = await createReleaseFixture(t, {
    name: '__MSG_manifest_extensionName__',
    messages: { manifest_extensionName: { message: 'Sitevision Utilities' } },
  });
  const result = spawnSync(process.execPath, [script, '--yes'], { cwd: root, encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  for (const target of ['chrome', 'firefox']) {
    const archive = await readFile(
      path.join(root, 'dist', target, 'sitevision-utilities_1.3.0.0.zip')
    );
    assert.ok(archive.length > 0);
    const manifest = JSON.parse(await readFile(path.join(root, 'src', `manifest.${target}.json`)));
    assert.equal(manifest.name, '__MSG_manifest_extensionName__');
  }
});

test('release packaging fails when the localized manifest name is missing', async (t) => {
  const root = await createReleaseFixture(t, {
    name: '__MSG_manifest_extensionName__',
    messages: {},
  });
  const result = spawnSync(process.execPath, [script, '--yes'], { cwd: root, encoding: 'utf8' });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing localized manifest name manifest_extensionName/);
});

test('release packaging continues to accept a plain manifest name', async (t) => {
  const root = await createReleaseFixture(t, { name: 'Sitevision Utilities', messages: {} });
  const result = spawnSync(process.execPath, [script, '--yes'], { cwd: root, encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  const archive = await readFile(
    path.join(root, 'dist', 'chrome', 'sitevision-utilities_1.3.0.0.zip')
  );
  assert.ok(archive.length > 0);
});

test('release packaging fails instead of silently retaining a stale archive', async (t) => {
  const root = await createReleaseFixture(t, { name: 'Sitevision Utilities', messages: {} });
  const first = spawnSync(process.execPath, [script, '--yes'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(first.status, 0, first.stderr);

  const second = spawnSync(process.execPath, [script, '--yes'], {
    cwd: root,
    encoding: 'utf8',
  });

  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /already exists.*--force/);
});

test('release packaging fails for unfinished release notes', async (t) => {
  const root = await createReleaseFixture(t, { name: 'Sitevision Utilities', messages: {} });
  await writeFile(
    path.join(root, 'src', 'resources', 'releases', '1.3.0.0.md'),
    '# What is new\n\n## Unreleased\n'
  );

  const result = spawnSync(process.execPath, [script, '--yes'], { cwd: root, encoding: 'utf8' });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Release notes.*unfinished.*Unreleased/);
});

test('release packaging refuses a manifest version older than the catalogue', async (t) => {
  const root = await createReleaseFixture(t, {
    name: 'Sitevision Utilities',
    messages: {},
    releases: [
      { version: '1.3.0.0' },
      { version: '1.3.0.1', hotfixTarget: 'firefox' },
      { version: '1.4.0.0' },
    ],
  });

  const refused = runRelease(root);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /chrome manifest version v1\.3\.0\.0 is older than v1\.4\.0\.0/);
  assert.equal(await archiveExists(root, 'chrome'), false);

  const allowed = runRelease(root, ['--yes', '--allow-older']);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(await archiveExists(root, 'chrome'), true);
});

test('release packaging accepts the required background difference without a prompt', async (t) => {
  const root = await createReleaseFixture(t, {
    name: 'Sitevision Utilities',
    messages: {},
    chrome: { background: { service_worker: 'background/index.js' } },
    firefox: { background: { scripts: ['background/index.js'] } },
  });

  const result = runRelease(root, []);

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /Unexpected differences/);
  assert.equal(await archiveExists(root, 'firefox'), true);
});

test('release packaging validates before asking about unexpected manifest differences', async (t) => {
  const root = await createReleaseFixture(t, {
    name: 'Sitevision Utilities',
    messages: {},
    chrome: { permissions: ['activeTab'] },
    firefox: { permissions: ['activeTab', 'tabs'] },
  });
  await writeFile(
    path.join(root, 'src', 'resources', 'releases', '1.3.0.0.md'),
    '# What is new\n\n## Unreleased\n'
  );

  const invalid = runRelease(root, []);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /Release notes.*unfinished/);
  assert.doesNotMatch(invalid.stdout, /\(y\/N\)/);

  await writeFile(path.join(root, 'src', 'resources', 'releases', '1.3.0.0.md'), '# Release');
  const declined = runRelease(root, [], 'n\n');
  assert.equal(declined.status, 0, declined.stderr);
  assert.match(declined.stdout, /Key: "permissions"[\s\S]*Build with these differences/);
  assert.match(declined.stdout, /Build aborted by user/);
  assert.equal(await archiveExists(root, 'chrome'), false);
});
