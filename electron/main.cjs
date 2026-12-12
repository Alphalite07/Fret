const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_BOUNDS = { width: 1400, height: 900 };
const MIN_WIDTH = 1024;
const MIN_HEIGHT = 700;

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowBounds() {
  try {
    const raw = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    const width = Number(raw.width);
    const height = Number(raw.height);
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return { ...DEFAULT_BOUNDS };
    return {
      width: Math.max(MIN_WIDTH, Math.round(width)),
      height: Math.max(MIN_HEIGHT, Math.round(height)),
      ...(Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x), y: Math.round(y) } : {}),
    };
  } catch {
    return { ...DEFAULT_BOUNDS };
  }
}

function saveWindowBounds(win) {
  try {
    if (win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
    fs.writeFileSync(windowStatePath(), JSON.stringify(win.getBounds()));
  } catch {
    // Window-state persistence is best-effort only.
  }
}

function createWindow() {
  const win = new BrowserWindow({
    ...loadWindowBounds(),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    title: 'FretLab Ultimate — Guitar Workstation',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      // No preload bridge and no IPC surface: the renderer runs fully sandboxed
      // with context isolation, so there is nothing privileged to expose.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow microphone permission for the built-in Chromatic Tuner
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'media' || permission === 'audioCapture') {
      return true;
    }
    return false;
  });

  win.on('close', () => saveWindowBounds(win));

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
