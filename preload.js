const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shopLedgerDesktop', {
  refresh() {
    ipcRenderer.send('desktop:refresh');
  },
  onBackupBeforeExit(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:backup-before-exit', callback);
  },
  saveBackup(contents, fileName) {
    return ipcRenderer.invoke('desktop:save-backup', { contents, fileName });
  },
  savePdf(html, fileName) {
    return ipcRenderer.invoke('desktop:save-pdf', { html, fileName });
  },
  backupComplete(saved) {
    ipcRenderer.send('desktop:backup-complete', Boolean(saved));
  },
  ready() {
    ipcRenderer.send('desktop:renderer-ready');
  }
});
