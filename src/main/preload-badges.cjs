// Bridge between the badge layer and the main process. The page gets these functions only.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('layer', {
  onBadges: (callback) => ipcRenderer.on('badges', (_event, list) => callback(list)),
  onIcons: (callback) => ipcRenderer.on('icons', (_event, icons) => callback(icons)),
  onBackground: (callback) => ipcRenderer.on('background', (_event, url) => callback(url)),
  drawn: (count) => ipcRenderer.send('badges-drawn', count),
});
