/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — HTTPS DOWNLOAD HELPER
   Follows redirects, reports progress, streams to
   disk, and returns the SHA-256 of the payload.
   ═══════════════════════════════════════════════ */

'use strict';

const fs      = require('fs');
const https   = require('https');
const http    = require('http');
const crypto  = require('crypto');
const { URL } = require('url');

const MAX_REDIRECTS = 6;
const TIMEOUT_MS    = 30000;

function requestOnce(url, redirectsLeft, onResponse, onError) {
  let settled = false;
  const fail = (err) => { if (!settled) { settled = true; onError(err); } };

  const parsed = new URL(url);
  const client = parsed.protocol === 'http:' ? http : https;

  const req = client.get(url, { headers: { 'User-Agent': 'NilvarcusTeleprompter' } }, (res) => {
    if (settled) { res.resume(); return; }

    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (redirectsLeft <= 0) return fail(new Error('Too many redirects'));
      const next = new URL(res.headers.location, url).toString();
      settled = true;
      return requestOnce(next, redirectsLeft - 1, onResponse, onError);
    }

    if (status !== 200) {
      res.resume();
      return fail(new Error(`HTTP ${status} for ${parsed.host}${parsed.pathname}`));
    }

    settled = true;
    onResponse(res);
  });

  req.setTimeout(TIMEOUT_MS, () => {
    req.destroy(new Error(`Request timed out after ${TIMEOUT_MS / 1000}s`));
  });
  req.on('error', fail);
}

/**
 * Download a URL to destPath.
 * @param {string} url
 * @param {string} destPath
 * @param {{onProgress?: (received:number, total:number|null) => void,
 *          signal?: {aborted:boolean}}} [opts]
 * @returns {Promise<{bytes:number, sha256:string}>}
 */
function downloadFile(url, destPath, opts = {}) {
  return new Promise((resolve, reject) => {
    const tmpPath = `${destPath}.part`;
    const hash = crypto.createHash('sha256');
    let received = 0;
    let cleanupCalled = false;

    const cleanup = (err) => {
      cleanupCalled = true;
      try { fs.unlinkSync(tmpPath); } catch (_) { /* ignore */ }
      reject(err);
    };

    requestOnce(url, MAX_REDIRECTS, (res) => {
      const totalHeader = parseInt(res.headers['content-length'] || '', 10);
      const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null;

      let out;
      try { out = fs.createWriteStream(tmpPath); }
      catch (err) { res.resume(); return cleanup(err); }

      res.on('data', (chunk) => {
        if (opts.signal && opts.signal.aborted) {
          res.destroy(new Error('Aborted'));
          return;
        }
        received += chunk.length;
        hash.update(chunk);
        if (opts.onProgress) opts.onProgress(received, total);
      });

      res.on('error', (err) => { out.destroy(); if (!cleanupCalled) cleanup(err); });

      res.pipe(out);

      out.on('error', (err) => { if (!cleanupCalled) cleanup(err); });

      out.on('finish', () => {
        if (cleanupCalled) return;
        if (opts.signal && opts.signal.aborted) {
          return cleanup(new Error('Aborted'));
        }
        if (total && received !== total) {
          return cleanup(new Error(`Incomplete download (${received}/${total} bytes)`));
        }
        try { fs.renameSync(tmpPath, destPath); }
        catch (err) { return cleanup(err); }
        resolve({ bytes: received, sha256: hash.digest('hex') });
      });
    }, (err) => { if (!cleanupCalled) cleanup(err); });
  });
}

module.exports = { downloadFile };