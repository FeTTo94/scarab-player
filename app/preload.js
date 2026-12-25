const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('halqat', {
  toggleTop: () => ipcRenderer.invoke('toggle-top'),
  mini: () => ipcRenderer.invoke('mini'),
  secondScreen: () => ipcRenderer.invoke('second-screen'),
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  downloadUpdate: (url) => ipcRenderer.invoke('download-update', url),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (cb) => ipcRenderer.on('update-status', (_e, st) => cb(st)),
  saveScreenshot: (dataUrl) => ipcRenderer.invoke('save-screenshot', dataUrl),
  remoteStart: () => ipcRenderer.invoke('remote-start'),
  getPath: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return file.path || ''; } },
  onRemote: (cb) => ipcRenderer.on('remote-cmd', (_e, cmd) => cb(cmd)),
  onEmbedError: (cb) => ipcRenderer.on('embed-error', (_e, info) => cb(info)),
  reportStatus: (st) => ipcRenderer.send('report-status', st),
  onGlobalPlayPause: (cb) => ipcRenderer.on('global-play-pause', () => cb())
});
