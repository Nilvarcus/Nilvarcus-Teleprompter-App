/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — PRELOAD BRIDGE
   Exposes a narrow, context-isolated API for the
   renderer. No Node internals leak into the page.
   ═══════════════════════════════════════════════ */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/** Subscribe to a main-process event; returns an unsubscribe function. */
function subscribe(channel, callback) {
  const listener = (_event, payload) => {
    try { callback(payload); } catch (err) { console.error(`[bridge:${channel}]`, err); }
  };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('nilvarcus', {
  platform: process.platform,

  voice: {
    /** Model + runtime status snapshot. */
    status: () => ipcRenderer.invoke('voice:status'),

    /** Download/install the Vosk model if it is missing. */
    ensureModel: () => ipcRenderer.invoke('voice:ensure-model'),

    /** Create the recognizer. Must be called after ensureModel(). */
    start: () => ipcRenderer.invoke('voice:start'),

    /** Tear down the recognizer (+ any queued audio). */
    stop: () => ipcRenderer.invoke('voice:stop'),

    /**
     * Push a chunk of 16 kHz mono Int16 PCM.
     * @param {ArrayBuffer} buffer
     */
    feed: (buffer) => ipcRenderer.send('voice:feed', buffer),

    /** Source of the AudioWorklet processor (avoids file:// module limits). */
    workletSource: () => ipcRenderer.invoke('voice:worklet-source'),

    onPartial:        (cb) => subscribe('voice:partial', cb),
    onFinal:          (cb) => subscribe('voice:final', cb),
    onStatus:         (cb) => subscribe('voice:status', cb),
    onModelProgress:  (cb) => subscribe('model:progress', cb),
  },
});