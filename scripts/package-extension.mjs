/**
 * Zero-dependency Chrome Web Store release packager for CodeSync.
 * Collects strictly runtime extension files, validates all manifest.json references,
 * and builds a spec-compliant ZIP archive using Node.js built-in zlib.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Top-level files and directories included in the Chrome extension bundle.
 * Everything else (tests, scripts, docs, dotfiles, build artifacts) is excluded by default.
 */
const RUNTIME_FILES = ['manifest.json'];
const RUNTIME_DIRS = ['icons', 'src'];

const EXCLUDED_DIR_NAMES = new Set([
  'tests',
  '.tastemaker',
  '.agents',
  'scripts',
  '.git',
  'dist',
  'node_modules',
  '.vscode',
  '.idea',
]);

const EXCLUDED_FILE_NAMES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  'palette-preview.html',
  'PLAN.md',
  'PROGRESS.md',
  'README.md',
  'PRIVACY.md',
  'package.json',
  'package-lock.json',
  'skills-lock.json',
]);

// Precomputed IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/').replace(/^\.\/+/, '').replace(/^\/+/, '');
}

function isExcludedSegment(name, isDirectory) {
  if (!name || name.startsWith('.')) return true;
  if (isDirectory && EXCLUDED_DIR_NAMES.has(name)) return true;
  if (!isDirectory) {
    if (EXCLUDED_FILE_NAMES.has(name)) return true;
    if (name.endsWith('.swp') || name.endsWith('.swo') || name.endsWith('~')) return true;
  }
  return false;
}

function walkRuntimeDir(rootDir, currentDir, results) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (isExcludedSegment(entry.name, entry.isDirectory())) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkRuntimeDir(rootDir, fullPath, results);
    } else if (entry.isFile()) {
      results.push(toPosixPath(path.relative(rootDir, fullPath)));
    }
  }
}

/**
 * Collects all runtime Chrome extension files under rootDir as sorted POSIX relative paths.
 * Includes only manifest.json, icons/, and src/, excluding dotfiles, tests, scripts, and docs.
 *
 * @param {string} [rootDir]
 * @returns {string[]}
 */
export function collectExtensionFiles(rootDir = DEFAULT_ROOT_DIR) {
  const resolvedRoot = path.resolve(rootDir);
  const collected = [];

  for (const relFile of RUNTIME_FILES) {
    const absFile = path.join(resolvedRoot, relFile);
    if (fs.existsSync(absFile) && fs.statSync(absFile).isFile()) {
      collected.push(toPosixPath(relFile));
    }
  }

  for (const relDir of RUNTIME_DIRS) {
    const absDir = path.join(resolvedRoot, relDir);
    if (fs.existsSync(absDir) && fs.statSync(absDir).isDirectory()) {
      walkRuntimeDir(resolvedRoot, absDir, collected);
    }
  }

  return Array.from(new Set(collected)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Extracts every extension-relative file path referenced by manifest.json.
 *
 * @param {object} manifest
 * @returns {string[]}
 */
export function extractManifestReferences(manifest) {
  const refs = new Set();

  const addRef = (value) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed) return;
    refs.add(toPosixPath(trimmed));
  };

  const addIconMap = (icons) => {
    if (!icons) return;
    if (typeof icons === 'string') {
      addRef(icons);
    } else if (typeof icons === 'object') {
      for (const iconPath of Object.values(icons)) {
        addRef(iconPath);
      }
    }
  };

  addIconMap(manifest.icons);
  addIconMap(manifest.action?.default_icon);
  addRef(manifest.action?.default_popup);
  addRef(manifest.options_ui?.page);
  addRef(manifest.options_page);
  addRef(manifest.background?.service_worker);
  addRef(manifest.side_panel?.default_path);
  addRef(manifest.devtools_page);

  if (manifest.chrome_url_overrides && typeof manifest.chrome_url_overrides === 'object') {
    for (const page of Object.values(manifest.chrome_url_overrides)) {
      addRef(page);
    }
  }

  if (Array.isArray(manifest.content_scripts)) {
    for (const script of manifest.content_scripts) {
      if (Array.isArray(script?.js)) {
        for (const jsFile of script.js) addRef(jsFile);
      }
      if (Array.isArray(script?.css)) {
        for (const cssFile of script.css) addRef(cssFile);
      }
    }
  }

  if (Array.isArray(manifest.web_accessible_resources)) {
    for (const entry of manifest.web_accessible_resources) {
      if (Array.isArray(entry?.resources)) {
        for (const resource of entry.resources) addRef(resource);
      }
    }
  }

  return Array.from(refs).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function matchesResourcePattern(pattern, filePath) {
  if (!pattern.includes('*')) {
    return filePath === pattern;
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(filePath);
}

/**
 * Verifies every file referenced by manifest.json is included in the bundle and exists on disk.
 *
 * @param {string} rootDir
 * @param {object} manifest
 * @param {string[]} collectedFiles
 * @returns {string[]} Verified manifest references
 */
export function verifyManifestFiles(rootDir, manifest, collectedFiles) {
  const resolvedRoot = path.resolve(rootDir);
  const fileSet = new Set(collectedFiles);
  const references = extractManifestReferences(manifest);
  const missing = [];

  if (!fileSet.has('manifest.json')) {
    missing.push('manifest.json');
  }

  for (const ref of references) {
    if (ref.includes('*')) {
      const hasMatch = collectedFiles.some((f) => matchesResourcePattern(ref, f));
      if (!hasMatch) {
        missing.push(ref);
      }
      continue;
    }

    const absPath = path.join(resolvedRoot, ref);
    const existsOnDisk = fs.existsSync(absPath) && fs.statSync(absPath).isFile();
    if (!existsOnDisk || !fileSet.has(ref)) {
      missing.push(ref);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Manifest verification failed. Missing files from extension bundle: ${missing.join(', ')}`
    );
  }

  return references;
}

function toDosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(2026, 0, 1);
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = Math.floor(d.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Creates a spec-compliant ZIP buffer in pure Node.js using zlib.deflateRawSync.
 * Uses DEFLATE (method 8) when it shrinks the payload, and STORE (method 0) otherwise.
 *
 * @param {Array<{ name: string, data: Buffer, mtime?: Date }>} entries
 * @returns {Buffer}
 */
export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const namePosix = toPosixPath(entry.name);
    const nameBuf = Buffer.from(namePosix, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const checksum = crc32(rawData);

    const deflated = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawData;

    const { dosTime, dosDate } = toDosDateTime(entry.mtime);
    const flags = 0x0800; // UTF-8 filename flag

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // PK\x01\x02
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // version made by: UNIX (3), spec 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed to extract (2.0)
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external file attributes (-rw-r--r--)
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // PK\x05\x06
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(entries.length, 8); // entries on this disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralDirectory.length, 12); // central directory size
  eocd.writeUInt32LE(offset, 16); // central directory offset
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

/**
 * Validates manifest.json and bundles the runtime Chrome extension into dist/codesync-v<version>.zip.
 *
 * @param {{ rootDir?: string, outDir?: string }} [options]
 */
export function buildReleaseZip({ rootDir = DEFAULT_ROOT_DIR, outDir } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOutDir = path.resolve(outDir || path.join(resolvedRoot, 'dist'));
  const manifestPath = path.join(resolvedRoot, 'manifest.json');

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest.json not found at ${manifestPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = String(manifest.version || '').trim();
  if (!version || !/^[0-9A-Za-z._-]+$/.test(version)) {
    throw new Error(`Invalid or missing manifest.json version: "${manifest.version}"`);
  }

  const files = collectExtensionFiles(resolvedRoot);
  const manifestReferences = verifyManifestFiles(resolvedRoot, manifest, files);

  const zipEntries = files.map((relPath) => {
    const absPath = path.join(resolvedRoot, relPath);
    const stat = fs.statSync(absPath);
    return {
      name: relPath,
      data: fs.readFileSync(absPath),
      mtime: stat.mtime,
    };
  });

  const zipBuffer = createZipBuffer(zipEntries);
  fs.mkdirSync(resolvedOutDir, { recursive: true });

  const fileName = `codesync-v${version}.zip`;
  const zipPath = path.join(resolvedOutDir, fileName);
  fs.writeFileSync(zipPath, zipBuffer);

  return {
    zipPath,
    fileName,
    version,
    files,
    fileCount: files.length,
    sizeBytes: zipBuffer.length,
    manifestReferences,
  };
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
}

if (isDirectCliRun()) {
  try {
    const args = process.argv.slice(2);
    let rootDir = DEFAULT_ROOT_DIR;
    let outDir;

    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--root' && args[i + 1]) {
        rootDir = args[++i];
      } else if (args[i] === '--out' && args[i + 1]) {
        outDir = args[++i];
      }
    }

    const result = buildReleaseZip({ rootDir, outDir });
    const sizeKb = (result.sizeBytes / 1024).toFixed(1);
    console.log(
      `Packaged ${result.fileName} (${result.fileCount} files, ${sizeKb} KB) -> ${result.zipPath}`
    );
  } catch (err) {
    console.error(`Packaging failed: ${err?.message || err}`);
    process.exitCode = 1;
  }
}
