const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');

let mainWindow;
let cloudUrl = '';
let rendererReady = false;
let closePromptOpen = false;
let waitingForBackup = false;
let backupRequestSent = false;
let allowClose = false;
let isConfigWindow = false;
let settingsPath;

function validateCloudUrl(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error('Enter a valid app address.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Enter the app address from its domain root, without a path, query, or fragment.');
  }
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Use HTTPS for cloud addresses. HTTP is allowed only for localhost.');
  }
  return url.origin;
}

async function readCloudUrl() {
  if (process.env.SHOP_LEDGER_URL) return validateCloudUrl(process.env.SHOP_LEDGER_URL);
  try {
    const saved = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    return validateCloudUrl(saved.cloudUrl);
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

function sendBackupRequest() {
  if (!waitingForBackup || !rendererReady || backupRequestSent || !mainWindow) return;
  backupRequestSent = true;
  mainWindow.webContents.send('desktop:backup-before-exit');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 760,
    minHeight: 600,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, destination) => {
    if (isConfigWindow) return;
    try {
      if (new URL(destination).origin !== cloudUrl) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('did-start-loading', () => { rendererReady = false });
  mainWindow.webContents.on('render-process-gone', () => { rendererReady = false });
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.on('close', event => {
    if (isConfigWindow || allowClose) return;
    event.preventDefault();
    if (closePromptOpen || waitingForBackup) return;

    closePromptOpen = true;
    dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Close Shop Ledger?',
      message: 'Would you like to download an encrypted backup before exiting?',
      buttons: ['Download backup & exit', 'Exit without backup', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    }).then(({ response }) => {
      closePromptOpen = false;
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (response === 0) {
        waitingForBackup = true;
        backupRequestSent = false;
        sendBackupRequest();
      } else if (response === 1) {
        allowClose = true;
        mainWindow.close();
      }
    });
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (process.platform !== 'darwin') app.quit();
  });

  if (cloudUrl) {
    isConfigWindow = false;
    mainWindow.loadURL(cloudUrl);
  } else {
    isConfigWindow = true;
    mainWindow.loadFile(path.join(__dirname, 'desktop-config.html'));
  }
}

ipcMain.on('desktop:renderer-ready', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents || isConfigWindow) return;
  rendererReady = true;
  sendBackupRequest();
});

ipcMain.handle('desktop:configure-cloud-url', async (event, value) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !isConfigWindow ||
    event.senderFrame.url !== pathToFileURL(path.join(__dirname, 'desktop-config.html')).href) {
    throw new Error('Cloud address can only be configured in the setup window.');
  }
  cloudUrl = validateCloudUrl(value);
  await fs.writeFile(settingsPath, JSON.stringify({ cloudUrl }, null, 2), { mode: 0o600 });
  isConfigWindow = false;
  rendererReady = false;
  await mainWindow.loadURL(cloudUrl);
  return { saved: true };
});

ipcMain.handle('desktop:save-backup', async (event, payload) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || isConfigWindow || !waitingForBackup) {
    throw new Error('Backup is not currently requested.');
  }
  if (!payload || typeof payload.contents !== 'string' || payload.contents.length > 100 * 1024 * 1024) {
    throw new Error('Backup contents are invalid or too large.');
  }
  const fileName = path.basename(String(payload.fileName || 'shop-ledger-backup.json'));
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save encrypted Shop Ledger backup',
    defaultPath: path.join(app.getPath('downloads'), fileName),
    filters: [{ name: 'JSON backup', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { saved: false, error: 'Backup save was canceled. The app is still open.' };
  await fs.writeFile(filePath, payload.contents, { encoding: 'utf8', mode: 0o600 });
  return { saved: true };
});

ipcMain.on('desktop:backup-complete', (event, saved) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !waitingForBackup) return;
  waitingForBackup = false;
  backupRequestSent = false;
  if (saved) {
    allowClose = true;
    mainWindow.close();
  }
});

app.whenReady().then(async () => {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  cloudUrl = await readCloudUrl();
  createWindow();
  app.on('activate', () => {
    if (!mainWindow) createWindow();
  });
}).catch(error => {
  dialog.showErrorBox('Shop Ledger could not start', error.message);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
