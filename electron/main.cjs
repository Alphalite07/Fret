const { app, BrowserWindow, ipcMain, session } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const DEFAULT_BOUNDS = { width: 1400, height: 900 };
const MIN_WIDTH = 1024;
const MIN_HEIGHT = 700;

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractSafeYoutubeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 300) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  let videoId = null;
  if (parsed.hostname.toLowerCase() === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/embed/')) {
    videoId = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
  } else {
    videoId = parsed.searchParams.get('v');
  }
  if (!videoId || !YT_ID_RE.test(videoId)) return null;
  return { videoId, canonicalUrl: `https://www.youtube.com/watch?v=${videoId}` };
}

function runYtDlp(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
        return;
      }
      resolve(stdout);
    });
  });
}

function registerDesktopIpc() {
  ipcMain.handle('fretlab:has-ytdlp', async () => {
    try {
      await runYtDlp(['--version'], 4000);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('fretlab:fetch-youtube-audio', async (_event, rawUrl) => {
    const safe = extractSafeYoutubeUrl(rawUrl);
    if (!safe) {
      return { ok: false, error: 'Invalid YouTube URL.' };
    }
    const tmpBase = path.join(os.tmpdir(), `fretlab-yt-${safe.videoId}-${Date.now()}`);
    const outTemplate = `${tmpBase}.%(ext)s`;
    try {
      await runYtDlp(
        ['-x', '--audio-format', 'mp3', '--audio-quality', '5', '--no-playlist', '-o', outTemplate, safe.canonicalUrl],
        90000
      );
      const mp3Path = `${tmpBase}.mp3`;
      const targetPath = fs.existsSync(mp3Path)
        ? mp3Path
        : fs.readdirSync(os.tmpdir())
            .map((name) => path.join(os.tmpdir(), name))
            .find((full) => full.startsWith(tmpBase));

      if (!targetPath || !fs.existsSync(targetPath)) {
        return { ok: false, error: 'yt-dlp did not produce an audio file.' };
      }
      const buf = fs.readFileSync(targetPath);
      return {
        ok: true,
        bytes: new Uint8Array(buf),
        fileName: `${safe.videoId}.mp3`,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not fetch audio with yt-dlp.',
      };
    } finally {
      try {
        for (const name of fs.readdirSync(os.tmpdir())) {
          const full = path.join(os.tmpdir(), name);
          if (full.startsWith(tmpBase)) fs.unlinkSync(full);
        }
      } catch {
        // Best-effort temp file cleanup.
      }
    }
  });
}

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
    backgroundColor: '#08090c',
    autoHideMenuBar: true,
    title: 'FretLab Ultimate — Guitar Workstation',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow microphone permission for the built-in Chromatic Tuner & Live Sound AI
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
  registerDesktopIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
