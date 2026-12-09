#!/usr/bin/env node
/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — VOSK RUNTIME FETCHER
   Downloads the official vosk-win64-0.3.45 runtime
   and installs the DLLs into vendor/vosk-win64/.

   Usage:
     node scripts/fetch-vosk.js           # skip if present
     node scripts/fetch-vosk.js --force   # re-download
   ═══════════════════════════════════════════════ */

'use strict';

const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const crypto = require('crypto');

const { downloadFile }  = require('../src/download');
const { extractZipFile } = require('../src/zip-extract');

const VOSK_VERSION = '0.3.45';
const VOSK_URL     = `https://github.com/alphacep/vosk-api/releases/download/v${VOSK_VERSION}/vosk-win64-${VOSK_VERSION}.zip`;
const VOSK_SHA256  = 'f1dcc9cca460630f81ea8f71794f69c80bed6556d2a4e6237b5785e1d2dff34b';

// The four runtime DLLs libvosk needs next to it on Windows x64.
const RUNTIME_FILES = [
  'libvosk.dll',
  'libstdc++-6.dll',
  'libwinpthread-1.dll',
  'libgcc_s_seh-1.dll',
];

const ROOT       = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(ROOT, 'vendor', 'vosk-win64');

function log(msg) { process.stdout.write(`[vosk] ${msg}\n`); }

function isInstalled() {
  return RUNTIME_FILES.every(f => fs.existsSync(path.join(VENDOR_DIR, f)));
}

function formatMb(bytes) { return `${(bytes / 1024 / 1024).toFixed(1)} MB`; }

async function main() {
  const force = process.argv.includes('--force');

  if (isInstalled() && !force) {
    log(`runtime already present at ${path.relative(ROOT, VENDOR_DIR)}`);
    return;
  }
  if (process.platform !== 'win32') {
    log('non-Windows host: skipping Vosk runtime download (project targets win x64)');
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nilvarcus-vosk-'));
  const zipPath = path.join(workDir, `vosk-win64-${VOSK_VERSION}.zip`);
  let extractDir = path.join(workDir, 'extract');

  try {
    log(`downloading ${VOSK_URL}`);
    let lastPct = -1;
    const { sha256 } = await downloadFile(VOSK_URL, zipPath, {
      onProgress: (received, total) => {
        if (!total) return;
        const pct = Math.floor((received / total) * 100);
        if (pct !== lastPct && pct % 10 === 0) {
          lastPct = pct;
          log(`  ${pct}% (${formatMb(received)} / ${formatMb(total)})`);
        }
      },
    });

    if (sha256 !== VOSK_SHA256) {
      throw new Error(`checksum mismatch: expected ${VOSK_SHA256}, got ${sha256}`);
    }
    log('checksum verified');

    extractZipFile(zipPath, extractDir);

    // Archive root is vosk-win64-<version>/
    const inner = path.join(extractDir, `vosk-win64-${VOSK_VERSION}`);
    const srcDir = fs.existsSync(inner) ? inner : extractDir;
    const missing = RUNTIME_FILES.filter(f => !fs.existsSync(path.join(srcDir, f)));
    if (missing.length) throw new Error(`archive missing: ${missing.join(', ')}`);

    fs.mkdirSync(VENDOR_DIR, { recursive: true });
    for (const file of RUNTIME_FILES) {
      fs.copyFileSync(path.join(srcDir, file), path.join(VENDOR_DIR, file));
    }
    // Header is handy for reference but not required at runtime.
    const header = path.join(srcDir, 'vosk_api.h');
    if (fs.existsSync(header)) fs.copyFileSync(header, path.join(VENDOR_DIR, 'vosk_api.h'));

    log(`installed ${RUNTIME_FILES.length} DLLs into ${path.relative(ROOT, VENDOR_DIR)}`);
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }
}

main().catch((err) => {
  process.stderr.write(`[vosk] FAILED: ${err.message}\n`);
  process.exit(1);
});