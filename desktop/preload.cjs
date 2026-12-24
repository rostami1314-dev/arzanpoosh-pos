'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Narrow, typed bridge: OAuth tokens never enter the renderer process.
contextBridge.exposeInMainWorld('ArzanPooshDesktopDrive', Object.freeze({
  authorize: () => ipcRenderer.invoke('arzanpoosh-drive:authorize'),
  status: () => ipcRenderer.invoke('arzanpoosh-drive:status'),
  configure: clientId => ipcRenderer.invoke('arzanpoosh-drive:configure', clientId),
  ensureFolder: () => ipcRenderer.invoke('arzanpoosh-drive:ensure-folder'),
  pushEntry: entry => ipcRenderer.invoke('arzanpoosh-drive:push-entry', entry),
  pullEntries: () => ipcRenderer.invoke('arzanpoosh-drive:pull-entries'),
  uploadBackup: backup => ipcRenderer.invoke('arzanpoosh-drive:backup-upload', backup),
  downloadBackup: () => ipcRenderer.invoke('arzanpoosh-drive:backup-download'),
  signOut: () => ipcRenderer.invoke('arzanpoosh-drive:sign-out')
}));
