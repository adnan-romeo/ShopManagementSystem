const { app, BrowserWindow, dialog, ipcMain, session } = require('electron');
const fs = require('fs/promises');
const path = require('path');

const DEFAULT_CLOUD_URL = 'https://shopmanagementsystem-r6yo.onrender.com';
let mainWindow;
let cloudUrl = DEFAULT_CLOUD_URL;
let rendererReady = false;
let closePromptOpen = false;
let waitingForBackup = false;
let backupRequestSent = false;
let allowClose = false;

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
    title: 'Maya Traders V2.0',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.on('page-title-updated', event => {
    event.preventDefault();
    mainWindow.setTitle('Maya Traders V2.0');
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, destination) => {
    try {
      if (new URL(destination).origin !== cloudUrl) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('did-start-loading', () => { rendererReady = false });
  mainWindow.webContents.on('render-process-gone', () => { rendererReady = false });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const isRefreshShortcut = input.key === 'F5' ||
      ((input.control || input.meta) && input.key.toLowerCase() === 'r');
    if (input.type === 'keyDown' && isRefreshShortcut) {
      event.preventDefault();
      mainWindow.webContents.reloadIgnoringCache();
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.on('close', event => {
    if (allowClose) return;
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

  mainWindow.loadURL(cloudUrl);
}

ipcMain.on('desktop:refresh', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  mainWindow.webContents.reloadIgnoringCache();
});

ipcMain.on('desktop:renderer-ready', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  rendererReady = true;
  sendBackupRequest();
});

ipcMain.handle('desktop:save-backup', async (event, payload) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !waitingForBackup) {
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

ipcMain.handle('desktop:save-pdf', async (event, payload) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error('PDF download is not available.');
  }
  if (!payload || typeof payload.html !== 'string' || payload.html.length > 10 * 1024 * 1024) {
    throw new Error('PDF contents are invalid or too large.');
  }

  const requestedName = path.basename(String(payload.fileName || 'invoice.pdf'));
  const fileName = requestedName.toLowerCase().endsWith('.pdf')
    ? requestedName
    : requestedName.replace(/\.[^.]*$/, '') + '.pdf';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save invoice as PDF',
    defaultPath: path.join(app.getPath('downloads'), fileName),
    filters: [{ name: 'PDF document', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return { saved: false, error: 'PDF save was canceled.' };

  let pdfWindow;
  try {
    pdfWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    await pdfWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(payload.html));
    const pdf = await pdfWindow.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    });
    await fs.writeFile(filePath, pdf, { mode: 0o600 });
    return { saved: true };
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.destroy();
  }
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

app.whenReady().then(() => {
  cloudUrl = process.env.SHOP_LEDGER_URL ? validateCloudUrl(process.env.SHOP_LEDGER_URL) : DEFAULT_CLOUD_URL;
  return session.defaultSession.cookies.remove(cloudUrl, 'shop-ledger.sid').then(createWindow);
}).then(() => {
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
