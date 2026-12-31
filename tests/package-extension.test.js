import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import {
  buildReleaseZip,
  collectExtensionFiles,
  extractManifestReferences,
} from '../scripts/package-extension.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Minimal ZIP Central Directory reader to verify archive integrity and extract entries in tests.
 */
function readZipEntries(zipBuffer) {
  const eocdOffset = zipBuffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.notEqual(eocdOffset, -1, 'ZIP must contain an End of Central Directory record');

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  const entries = new Map();
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    assert.equal(zipBuffer.readUInt32LE(cursor), 0x02014b50, 'Valid central directory signature');
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    assert.equal(
      zipBuffer.readUInt32LE(localHeaderOffset),
      0x04034b50,
      `Valid local header signature for ${name}`
    );
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = zipBuffer.subarray(dataStart, dataStart + compressedSize);
    const content = method === 8 ? zlib.inflateRawSync(rawPayload) : rawPayload;

    assert.equal(content.length, uncompressedSize, `Uncompressed size matches for ${name}`);
    entries.set(name, content);
  }

  return entries;
}

test('collectExtensionFiles includes manifest, icons, src/** and every manifest-referenced file', () => {
  const files = collectExtensionFiles(REPO_ROOT);
  const fileSet = new Set(files);
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
  const manifestRefs = extractManifestReferences(manifest);

  assert.ok(fileSet.has('manifest.json'), 'manifest.json must be included');
  assert.ok(fileSet.has('icons/icon16.png'), 'icons/icon16.png must be included');
  assert.ok(fileSet.has('icons/icon32.png'), 'icons/icon32.png must be included');
  assert.ok(fileSet.has('icons/icon48.png'), 'icons/icon48.png must be included');
  assert.ok(fileSet.has('icons/icon128.png'), 'icons/icon128.png must be included');
  assert.ok(fileSet.has('src/background/service-worker.js'), 'service worker must be included');
  assert.ok(fileSet.has('src/popup/popup.html'), 'popup HTML must be included');
  assert.ok(fileSet.has('src/onboarding/onboarding.html'), 'onboarding HTML must be included');
  assert.ok(fileSet.has('src/assets/fonts/archivo-latin.woff2'), 'bundled local Archivo font must be included');
  assert.ok(fileSet.has('src/assets/fonts/ibm-plex-sans-latin.woff2'), 'bundled local IBM Plex Sans font must be included');
  assert.ok(fileSet.has('src/assets/fonts/ibm-plex-mono-400.woff2'), 'bundled local IBM Plex Mono font must be included');

  assert.ok(manifestRefs.length > 0, 'manifest.json should have referenced files');
  for (const ref of manifestRefs) {
    assert.ok(fileSet.has(ref), `manifest-referenced file must be in bundle: ${ref}`);
    assert.ok(
      fs.existsSync(path.join(REPO_ROOT, ref)),
      `manifest-referenced file must exist on disk: ${ref}`
    );
  }

  for (const filePath of files) {
    assert.ok(!filePath.includes('\\'), `Bundle path must use POSIX slashes: ${filePath}`);
    assert.ok(
      filePath === 'manifest.json' || filePath.startsWith('icons/') || filePath.startsWith('src/'),
      `Only runtime extension paths may be included: ${filePath}`
    );
  }
});

test('collectExtensionFiles strictly excludes dev, test, doc, build, and dotfile paths', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codesync-collect-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const writeFixture = (relPath, content = 'x') => {
    const absPath = path.join(tempRoot, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content);
  };

  // Runtime files that must be included
  writeFixture('manifest.json', JSON.stringify({ manifest_version: 3, name: 'CodeSync', version: '1.1.0' }));
  writeFixture('icons/icon16.png', 'png');
  writeFixture('src/background/service-worker.js', 'console.log(1);');

  // Excluded files and directories
  writeFixture('tests/sample.test.js');
  writeFixture('.cache/temp.json');
  writeFixture('.agents/agent.md');
  writeFixture('scripts/package-extension.mjs');
  writeFixture('.git/HEAD');
  writeFixture('dist/codesync-v1.1.0.zip');
  writeFixture('node_modules/pkg/index.js');
  writeFixture('palette-preview.html');
  writeFixture('PLAN.md');
  writeFixture('PROGRESS.md');
  writeFixture('README.md');
  writeFixture('PRIVACY.md');
  writeFixture('package.json');
  writeFixture('.gitignore');
  writeFixture('src/.DS_Store');
  writeFixture('src/Thumbs.db');
  writeFixture('icons/.hidden.png');

  const files = collectExtensionFiles(tempRoot);
  assert.deepEqual(files, [
    'icons/icon16.png',
    'manifest.json',
    'src/background/service-worker.js',
  ]);
});

test('buildReleaseZip creates a valid ZIP archive with PK\\x03\\x04 header and intact contents', (t) => {
  const tempOut = fs.mkdtempSync(path.join(os.tmpdir(), 'codesync-zip-'));
  t.after(() => fs.rmSync(tempOut, { recursive: true, force: true }));

  const manifestRaw = fs.readFileSync(path.join(REPO_ROOT, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8'));

  const result = buildReleaseZip({ rootDir: REPO_ROOT, outDir: tempOut });

  assert.equal(result.version, manifest.version);
  assert.equal(result.fileName, `codesync-v${manifest.version}.zip`);
  assert.equal(result.zipPath, path.join(tempOut, result.fileName));
  assert.ok(fs.existsSync(result.zipPath), 'Output ZIP file must exist');

  const zipBuffer = fs.readFileSync(result.zipPath);
  assert.ok(zipBuffer.length > 0, 'ZIP file must have non-zero size');
  assert.equal(result.sizeBytes, zipBuffer.length);

  // Verify ZIP local file header magic bytes PK\x03\x04
  assert.deepEqual(
    [zipBuffer[0], zipBuffer[1], zipBuffer[2], zipBuffer[3]],
    [0x50, 0x4b, 0x03, 0x04],
    'ZIP must start with PK\\x03\\x04 magic header'
  );

  // Verify central directory entries match collected files and manifest.json round-trips byte-for-byte
  const zipEntries = readZipEntries(zipBuffer);
  assert.equal(zipEntries.size, result.files.length);
  assert.deepEqual(zipEntries.get('manifest.json'), manifestRaw);

  for (const name of zipEntries.keys()) {
    assert.ok(!name.startsWith('tests/'), 'ZIP must not contain tests/');
    assert.ok(!name.startsWith('.'), 'ZIP must not contain hidden dotfiles or directories');
    assert.ok(!name.startsWith('scripts/'), 'ZIP must not contain scripts/');
  }
});

test('buildReleaseZip throws when a file referenced in manifest.json is missing', (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codesync-missing-'));
  const tempOut = fs.mkdtempSync(path.join(os.tmpdir(), 'codesync-missing-out-'));
  t.after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    fs.rmSync(tempOut, { recursive: true, force: true });
  });

  fs.writeFileSync(
    path.join(tempRoot, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'CodeSync',
      version: '1.1.0',
      background: { service_worker: 'src/background/does-not-exist.js' },
    })
  );

  assert.throws(
    () => buildReleaseZip({ rootDir: tempRoot, outDir: tempOut }),
    /Manifest verification failed.*src\/background\/does-not-exist\.js/
  );
});

test('manifest.json web_accessible_resources matches use valid origin-only MV3 match patterns', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
  const originPattern = /^(<all_urls>|(https?|\*):\/\/(\*|\*\.[^/*]+|[^/*]+)\/\*)$/;

  for (const [index, entry] of (manifest.web_accessible_resources || []).entries()) {
    for (const pattern of entry.matches || []) {
      assert.match(
        pattern,
        originPattern,
        `web_accessible_resources[${index}].matches contains invalid non-origin match pattern: ${pattern}`
      );
    }
  }
});
