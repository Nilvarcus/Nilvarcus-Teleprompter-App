const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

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
      // Renderer is pure HTML/CSS/JS — no Node access needed
      nodeIntegration:  false,
      contextIsolation: true,
      // Allow loading Google Fonts from the internet
      webSecurity: true,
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
}

// ── App lifecycle ───────────────────────────────────
app.whenReady().then(() => {
  createWindow();

  // macOS: re-create window when dock icon is clicked and no windows are open
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Quit when all windows are closed (standard on Windows/Linux)
app.on('window-all-closed', () => {
  app.quit();
});
