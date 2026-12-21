// Bridge between the hidden capture page and the main process. The page gets these functions only.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capture', {
  onStart: (callback) => ipcRenderer.on('capture-start', (_event, options) => callback(options)),
  onStop: (callback) => ipcRenderer.on('capture-stop', () => callback()),
  onGrab: (callback) => ipcRenderer.on('capture-grab', (_event, id) => callback(id)),
  started: (session, error) => ipcRenderer.send('capture-started', session, error ?? null),
  thumb: (bytes, seq) => ipcRenderer.send('capture-thumb', bytes, seq),
  ended: (session) => ipcRenderer.send('capture-ended', session),
  frame: (id, frame) => ipcRenderer.send('capture-frame', id, frame),
});
