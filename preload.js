const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shopLedgerDesktop', {
  onBackupBeforeExit(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:backup-before-exit', callback);
  },
  saveBackup(contents, fileName) {
    return ipcRenderer.invoke('desktop:save-backup', { contents, fileName });
  },
  backupComplete(saved) {
    ipcRenderer.send('desktop:backup-complete', Boolean(saved));
  },
  ready() {
    ipcRenderer.send('desktop:renderer-ready');
  },
  configureCloudUrl(url) {
    return ipcRenderer.invoke('desktop:configure-cloud-url', url);
  }
});
