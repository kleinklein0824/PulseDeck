const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pulsedeckPopup', {
  onData: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('popup-data', handler);
    return () => ipcRenderer.removeListener('popup-data', handler);
  },
  openApp: (targetRoute) => ipcRenderer.send('popup-open-app', targetRoute),
  dismiss: () => ipcRenderer.send('popup-dismiss'),
  setHovering: (hovering) => ipcRenderer.send('popup-hover', Boolean(hovering)),
});
