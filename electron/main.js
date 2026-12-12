import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, shell } from 'electron';
import { createServerContext } from '../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

let serverCtx = null;
let mainWindow = null;

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createWindow() {
  if (!serverCtx) {
    serverCtx = await createServerContext({
      rootDir: APP_ROOT,
      dataDir: app.getPath('userData'),
      basePort: 4321,
    });
    const { port } = await serverCtx.listen();
    const localUrl = `http://127.0.0.1:${port}/`;

    mainWindow = new BrowserWindow({
      width: 1280,
      height: 840,
      minWidth: 900,
      minHeight: 600,
      title: 'PCxMobile — Offline File Bridge',
      autoHideMenuBar: true,
      backgroundColor: '#fff8ee',
      icon: path.join(APP_ROOT, 'build', 'icon.png'),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (!url.startsWith(`http://127.0.0.1:${port}`)) {
        shell.openExternal(url);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    await mainWindow.loadURL(localUrl);
  }
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('Failed to launch PCxMobile desktop window:', err);
  app.quit();
});

app.on('window-all-closed', async () => {
  try {
    if (serverCtx) await serverCtx.close();
  } finally {
    if (process.platform !== 'darwin') app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
