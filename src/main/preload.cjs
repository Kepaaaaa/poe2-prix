// Bridge between the overlay page and the main process. The page gets these functions only.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('poe2', {
  onState: (callback) => ipcRenderer.on('state', (_event, state) => callback(state)),
  recheck: (options) => ipcRenderer.send('recheck', options),
  close: () => ipcRenderer.send('close'),
  openTradeSite: (url) => ipcRenderer.send('open-trade-site', url),
  resize: (height) => ipcRenderer.send('resize', height),
  rendered: (phase) => ipcRenderer.send('rendered', phase),
});
