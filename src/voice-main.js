/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — VOICE SERVICE (MAIN)
   Owns the local speech stack:
   • model download / install / verification
   • koffi FFI bindings to the vendored libvosk.dll
   • recognizer session + IPC surface for the renderer
   ═══════════════════════════════════════════════ */

'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs   = require('fs');

const { downloadFile }   = require('./download');
const { extractZipFile } = require('./zip-extract');

const VOICE_SAMPLE_RATE = 16000;

const MODEL = {
  dirName: 'vosk-model-small-en-us-0.15',
  url:     'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
  sha256:  '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498',
  bytes:   41205931,
  // Files that must exist for a model folder to count as installed.
  markers: ['am/final.mdl', 'graph/HCLr.fst', 'conf/model.conf'],
};

// ── Paths / model state ────────────────────────────

function modelsRoot() {
  return path.join(app.getPath('userData'), 'models');
}

function modelDir() {
  return path.join(modelsRoot(), MODEL.dirName);
}

function isModelInstalled() {
  const dir = modelDir();
  return MODEL.markers.every((rel) => {
    try { return fs.statSync(path.join(dir, rel)).size > 0; }
    catch (_) { return false; }
  });
}

const modelState = {
  status: 'unknown',   // unknown | missing | downloading | extracting | ready | error
  message: '',
  percent: 0,
  error: null,
  promise: null,
};

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function setModelState(patch) {
  Object.assign(modelState, patch);
  broadcast('model:progress', {
    status: modelState.status,
    message: modelState.message,
    percent: modelState.percent,
    error: modelState.error,
    ready: modelState.status === 'ready',
  });
}

function formatMb(bytes) {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

function modelSnapshot() {
  return {
    ready: isModelInstalled(),
    status: modelState.status === 'unknown'
      ? (isModelInstalled() ? 'ready' : 'missing')
      : modelState.status,
    percent: modelState.percent,
    message: modelState.message,
    error: modelState.error,
    sampleRate: VOICE_SAMPLE_RATE,
    platform: process.platform,
  };
}

/** Download + verify + install the Vosk model once. Idempotent. */
function ensureModel() {
  if (isModelInstalled()) {
    if (modelState.status !== 'ready') {
      setModelState({ status: 'ready', percent: 100, message: 'Model ready', error: null });
    }
    return Promise.resolve({ ready: true, status: 'ready' });
  }

  if (modelState.promise) return modelState.promise;

  modelState.promise = (async () => {
    const root    = modelsRoot();
    const target  = modelDir();
    const zipPath = path.join(app.getPath('userData'), `${MODEL.dirName}.zip`);
    const tmpDir  = path.join(root, `.extract-${process.pid}`);

    try {
      fs.mkdirSync(root, { recursive: true });

      setModelState({
        status: 'downloading', percent: 0, error: null,
        message: `Downloading model (0 / ${formatMb(MODEL.bytes)})`,
      });

      let lastEmit = 0;
      const { sha256 } = await downloadFile(MODEL.url, zipPath, {
        onProgress: (received, total) => {
          const nowTs = Date.now();
          if (nowTs - lastEmit < 120 && received !== total) return;
          lastEmit = nowTs;
          const percent = total ? Math.floor((received / total) * 100) : 0;
          setModelState({
            status: 'downloading',
            percent,
            message: `Downloading model (${formatMb(received)} / ${formatMb(total || MODEL.bytes)})`,
          });
        },
      });

      if (sha256 !== MODEL.sha256) {
        throw new Error('Download failed validation (checksum mismatch). Retry the download.');
      }

      setModelState({ status: 'extracting', percent: 100, message: 'Installing model…' });

      fs.rmSync(tmpDir, { recursive: true, force: true });
      extractZipFile(zipPath, tmpDir);

      const extracted = path.join(tmpDir, MODEL.dirName);
      if (!fs.existsSync(extracted)) {
        throw new Error('Model archive did not contain the expected folder.');
      }

      fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(root, { recursive: true });
      fs.renameSync(extracted, target);

      if (!isModelInstalled()) throw new Error('Model files are incomplete after extraction.');

      try { fs.unlinkSync(zipPath); } catch (_) { /* best effort */ }

      setModelState({ status: 'ready', percent: 100, message: 'Model ready', error: null });
      return { ready: true, status: 'ready' };
    } catch (err) {
      setModelState({ status: 'error', percent: 0, message: err.message, error: err.message });
      return { ready: false, status: 'error', error: err.message };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
      modelState.promise = null;
    }
  })();

  return modelState.promise;
}

// ── Vosk FFI ───────────────────────────────────────

const vosk = {
  api: null,        // koffi function table
  model: null,      // VoskModel *
  loadError: null,
};

function voskRuntimeDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'vosk-win64')
    : path.join(__dirname, '..', 'vendor', 'vosk-win64');
}

/** Load libvosk.dll through koffi and cache the function table. */
function loadVosk() {
  if (vosk.api) return vosk.api;
  if (vosk.loadError) throw vosk.loadError;

  try {
    const dir     = voskRuntimeDir();
    const dllPath = path.join(dir, 'libvosk.dll');

    if (!fs.existsSync(dllPath)) {
      throw new Error(`Vosk runtime missing at ${dllPath}. Run "npm run fetch:vosk" (dev) or rebuild.`);
    }

    // libvosk depends on libstdc++/libwinpthread/libgcc shipped beside it;
    // Windows resolves those through the DLL search path.
    process.env.PATH = `${dir}${path.delimiter}${process.env.PATH || ''}`;

    const koffi = require('koffi');
    const lib   = koffi.load(dllPath);

    const api = {
      setLogLevel: lib.func('void vosk_set_log_level(int level)'),
      modelNew:    lib.func('void *vosk_model_new(const char *model_path)'),
      modelFree:   lib.func('void vosk_model_free(void *model)'),
      recNew:      lib.func('void *vosk_recognizer_new(void *model, float sample_rate)'),
      recFree:     lib.func('void vosk_recognizer_free(void *recognizer)'),
      recAccept:   lib.func('int vosk_recognizer_accept_waveform(void *recognizer, const void *data, int length)'),
      recSetWords: lib.func('void vosk_recognizer_set_words(void *recognizer, int words)'),
      recPartial:  lib.func('const char *vosk_recognizer_partial_result(void *recognizer)'),
      recFinal:    lib.func('const char *vosk_recognizer_final_result(void *recognizer)'),
    };

    api.setLogLevel(-1); // keep stdout clean
    vosk.api = api;
    return api;
  } catch (err) {
    vosk.loadError = err;
    throw err;
  }
}

function getVoskModel() {
  const api = loadVosk();
  if (vosk.model) return vosk.model;

  const model = api.modelNew(modelDir());
  if (!model) throw new Error('Vosk refused to load the speech model.');
  vosk.model = model;
  return model;
}

// ── Recognition session ────────────────────────────

const voiceSession = {
  recognizer: null,
  senderId:   null,
  lastPartial: '',
  chunks: 0,
  startedAt: 0,
};

function emitVoice(channel, payload) {
  const win = BrowserWindow.getAllWindows().find(w => w.webContents.id === voiceSession.senderId)
    || BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function parseVoskJson(raw, key) {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed[key] === 'string' ? parsed[key] : '';
  } catch (_) {
    return '';
  }
}

function startVoiceSession(sender) {
  const api = loadVosk();
  getVoskModel();

  if (voiceSession.recognizer) {
    try { api.recFree(voiceSession.recognizer); } catch (_) { /* ignore */ }
  }

  const recognizer = api.recNew(vosk.model, VOICE_SAMPLE_RATE);
  if (!recognizer) throw new Error('Could not create the speech recognizer.');

  // Word timings are not needed; no grammar is set on purpose — a
  // constrained grammar would force unrelated speech into script words.
  api.recSetWords(recognizer, 0);

  voiceSession.recognizer = recognizer;
  voiceSession.senderId   = sender.id;
  voiceSession.lastPartial = '';
  voiceSession.chunks = 0;
  voiceSession.startedAt = Date.now();

  emitVoice('voice:status', { state: 'listening', message: 'Listening' });
  return { ok: true, sampleRate: VOICE_SAMPLE_RATE };
}

function stopVoiceSession(reason = 'stopped') {
  if (voiceSession.recognizer && vosk.api) {
    try { vosk.api.recFree(voiceSession.recognizer); } catch (_) { /* ignore */ }
  }
  voiceSession.recognizer = null;
  voiceSession.lastPartial = '';
  voiceSession.senderId = null;
  broadcast('voice:status', { state: 'idle', message: reason });
}

function feedVoice(payload) {
  if (!voiceSession.recognizer || !vosk.api) return;

  let buffer;
  if (Buffer.isBuffer(payload)) buffer = payload;
  else if (payload instanceof ArrayBuffer) buffer = Buffer.from(new Uint8Array(payload));
  else if (ArrayBuffer.isView(payload)) buffer = Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  else return;

  // Int16 mono — drop a trailing odd byte rather than upsetting Vosk.
  const length = buffer.length - (buffer.length % 2);
  if (length <= 0) return;

  voiceSession.chunks++;

  let accepted = 0;
  try {
    accepted = vosk.api.recAccept(voiceSession.recognizer, buffer.subarray(0, length), length);
  } catch (err) {
    emitVoice('voice:status', { state: 'error', message: err.message });
    return;
  }

  if (accepted) {
    const text = parseVoskJson(vosk.api.recFinal(voiceSession.recognizer), 'text');
    voiceSession.lastPartial = '';
    if (text) emitVoice('voice:final', { text, at: Date.now() });
    return;
  }

  const partial = parseVoskJson(vosk.api.recPartial(voiceSession.recognizer), 'partial');
  if (partial && partial !== voiceSession.lastPartial) {
    voiceSession.lastPartial = partial;
    emitVoice('voice:partial', { text: partial, at: Date.now() });
  }
}

// ── IPC surface ────────────────────────────────────

function registerVoiceIpc() {
  ipcMain.handle('voice:status', () => modelSnapshot());

  ipcMain.handle('voice:ensure-model', async () => {
    await ensureModel();
    return modelSnapshot();
  });

  ipcMain.handle('voice:start', async (event) => {
    try {
      if (!isModelInstalled()) await ensureModel();
      if (!isModelInstalled()) {
        return { ok: false, error: modelState.error || 'Speech model is not installed.' };
      }
      return startVoiceSession(event.sender);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('voice:stop', () => {
    stopVoiceSession('stopped');
    return { ok: true };
  });

  ipcMain.handle('voice:worklet-source', () => {
    try {
      return fs.readFileSync(path.join(__dirname, 'pcm-worklet.js'), 'utf8');
    } catch (_) {
      return null;
    }
  });

  ipcMain.on('voice:feed', (_event, payload) => {
    feedVoice(payload);
  });
}

/** Free native resources on quit. */
function shutdownVoice() {
  stopVoiceSession('shutdown');
  if (vosk.model && vosk.api) {
    try { vosk.api.modelFree(vosk.model); } catch (_) { /* ignore */ }
    vosk.model = null;
  }
}

module.exports = {
  registerVoiceIpc,
  shutdownVoice,
  ensureModel,
  isModelInstalled,
  modelSnapshot,
};