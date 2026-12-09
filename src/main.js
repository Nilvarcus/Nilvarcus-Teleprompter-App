/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — MAIN PROCESS
   Window shell + local voice service wiring.
   ═══════════════════════════════════════════════ */

'use strict';

const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('path');

const { registerVoiceIpc, shutdownVoice } = require('./voice-main');

// ── Window factory ──────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    width:     1280,
    height:    800,
    minWidth:  720,
    minHeight: 500,
    title:     'Nilvarcus Teleprompter',

    // Dark background so there's no white flash on load
    backgroundColor: '#0d0e11',

    // Frameless-ish: keep native frame but hide the menu bar
    autoHideMenuBar: true,

    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      nodeIntegration:  false,
      contextIsolation: true,
      webSecurity:      true,
    },
  });

  // Load the app from the local file — no server required
  win.loadFile(path.join(__dirname, 'index.html'));

  // Remove the default application menu entirely
  Menu.setApplicationMenu(null);

  // Open any <a target="_blank"> links in the system browser, not Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

// ── App lifecycle ───────────────────────────────────

app.whenReady().then(() => {
  // The microphone is ours to grant: media is allowed for the app page only.
  const defaultSession = session.defaultSession;
  if (defaultSession) {
    defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      callback(permission === 'media' && webContents.getURL().startsWith('file://'));
    });
    defaultSession.setPermissionCheckHandler((webContents, permission) => {
      if (permission !== 'media') return false;
      const url = webContents && typeof webContents.getURL === 'function' ? webContents.getURL() : '';
      return url.startsWith('file://');
    });
  }

  registerVoiceIpc();
  createWindow();

  // macOS: re-create window when dock icon is clicked and no windows are open
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  shutdownVoice();
});

// Quit when all windows are closed (standard on Windows/Linux)
app.on('window-all-closed', () => {
  app.quit();
});