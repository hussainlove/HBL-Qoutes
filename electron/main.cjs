const { app, BrowserWindow, dialog, session, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let serverProc = null;
let isQuitting = false;

function resolveServerEntry() {
  const bundled = path.join(__dirname, '..', 'dist-server', 'server.mjs');
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  return path.join(__dirname, '..', 'server.ts');
}

function startEmbeddedServer() {
  return new Promise((resolve, reject) => {
    const serverEntry = resolveServerEntry();
    const appRoot = path.join(__dirname, '..');
    const distDir = path.join(appRoot, 'dist');
    const portableEnv = path.join(path.dirname(process.execPath), '.env');
    const userDataEnv = path.join(app.getPath('userData'), '.env');

    const env = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      KITABREEL_DESKTOP: '1',
      NODE_ENV: 'production',
      PORT: '0',
      KITABREEL_DIST_DIR: distDir,
      KITABREEL_PORTABLE_ENV_FILE: portableEnv,
      KITABREEL_USER_ENV_FILE: userDataEnv,
    };

    const isTsEntry = serverEntry.endsWith('.ts');
    const args = isTsEntry
      ? ['--import', 'tsx', serverEntry]
      : [serverEntry];

    const child = spawn(process.execPath, args, {
      cwd: appRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    serverProc = child;

    let settled = false;
    let stderrTail = '';

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Embedded server startup timeout.\n${stderrTail}`));
      }
    }, 25_000);

    child.on('message', (msg) => {
      if (!settled && msg && msg.type === 'ready' && msg.port) {
        settled = true;
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${msg.port}`);
      }
    });

    child.stdout.on('data', (chunk) => {
      const line = chunk.toString();
      const match = line.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (!settled && match) {
        settled = true;
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${match[1]}`);
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1500);
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('exit', (code) => {
      serverProc = null;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Backend exited unexpectedly (code ${code}).\n${stderrTail}`));
      }
    });
  });
}

function stopEmbeddedServer() {
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {
      // Ignore cleanup error
    }
    serverProc = null;
  }
}

function createWindow(startUrl) {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    title: 'KitabReel Studio',
    backgroundColor: '#0B0E14',
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return { action: 'allow' };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  session.defaultSession.on('will-download', (_event, item) => {
    const defaultName = item.getFilename() || 'kitab-reel-video.mp4';
    item.setSaveDialogOptions({
      title: 'Save KitabReel Video',
      defaultPath: path.join(app.getPath('videos'), defaultName),
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
    });
    item.once('done', (_ev, state) => {
      if (state === 'completed') {
        const savedPath = item.getSavePath();
        if (savedPath) {
          shell.showItemInFolder(savedPath);
        }
      }
    });
  });

  void mainWindow.loadURL(startUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const url = await startEmbeddedServer();
      createWindow(url);
    } catch (err) {
      dialog.showErrorBox(
        'KitabReel Studio Startup Error',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopEmbeddedServer();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) {
      stopEmbeddedServer();
      app.quit();
    }
  });
}
