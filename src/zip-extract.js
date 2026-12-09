/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — MINIMAL ZIP EXTRACTOR
   Supports stored (0) and deflate (8) entries only,
   which covers the official Vosk model archives.
   No external dependencies — used by the main
   process (model install) and scripts/fetch-vosk.js.
   ═══════════════════════════════════════════════ */

'use strict';

const fs     = require('fs');
const path   = require('path');
const zlib   = require('zlib');

const EOCD_SIG    = 0x06054b50;
const CEN_SIG     = 0x02014b50;
const LOCAL_SIG   = 0x04034b50;
const EOCD_SEARCH = 66 * 1024; // max EOCD + comment size

function findEndOfCentralDirectory(buf) {
  const start = Math.max(0, buf.length - EOCD_SEARCH);
  for (let i = buf.length - 22; i >= start; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw new Error('Invalid zip: end-of-central-directory record not found');
}

/**
 * Read the central directory of a zip buffer.
 * @returns {Array<{name:string, method:number, compressedSize:number,
 *   uncompressedSize:number, localOffset:number, isDirectory:boolean}>}
 */
function readEntries(buf) {
  const eocd = findEndOfCentralDirectory(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const entries = [];

  for (let i = 0; i < count; i++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== CEN_SIG) {
      throw new Error('Invalid zip: corrupt central directory entry');
    }
    const method           = buf.readUInt16LE(ptr + 10);
    const compressedSize   = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen          = buf.readUInt16LE(ptr + 28);
    const extraLen         = buf.readUInt16LE(ptr + 30);
    const commentLen       = buf.readUInt16LE(ptr + 32);
    const localOffset      = buf.readUInt32LE(ptr + 42);
    const name             = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localOffset,
      isDirectory: name.endsWith('/'),
    });

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

/** Resolve an entry name inside destDir, rejecting path traversal. */
function safeJoin(destDir, name) {
  const target = path.resolve(destDir, name);
  const root   = path.resolve(destDir);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Refusing to extract outside target directory: ${name}`);
  }
  return target;
}

function readEntryData(buf, entry) {
  const local = entry.localOffset;
  if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL_SIG) {
    throw new Error(`Invalid zip: corrupt local header for ${entry.name}`);
  }
  const nameLen  = buf.readUInt16LE(local + 26);
  const extraLen = buf.readUInt16LE(local + 28);
  const start    = local + 30 + nameLen + extraLen;
  const end      = start + entry.compressedSize;
  if (end > buf.length) throw new Error(`Invalid zip: truncated data for ${entry.name}`);

  const raw = buf.subarray(start, end);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`Unsupported zip compression method ${entry.method} for ${entry.name}`);
}

/**
 * Extract a zip file into destDir.
 * @param {string} zipPath
 * @param {string} destDir
 * @param {{onProgress?: (done:number, total:number, name:string) => void}} [opts]
 * @returns {{files:number, bytes:number}}
 */
function extractZipFile(zipPath, destDir, opts = {}) {
  const buf = fs.readFileSync(zipPath);
  let entries;
  try {
    entries = readEntries(buf);
  } catch (err) {
    throw new Error(`Cannot read ${path.basename(zipPath)}: ${err.message}`);
  }

  fs.mkdirSync(destDir, { recursive: true });

  let files = 0;
  let bytes = 0;
  const total = entries.length;

  entries.forEach((entry, i) => {
    if (entry.isDirectory) {
      fs.mkdirSync(safeJoin(destDir, entry.name), { recursive: true });
    } else {
      const target = safeJoin(destDir, entry.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const data = readEntryData(buf, entry);
      fs.writeFileSync(target, data);
      files++;
      bytes += data.length;
    }
    if (opts.onProgress) opts.onProgress(i + 1, total, entry.name);
  });

  return { files, bytes };
}

module.exports = { extractZipFile, readEntries };