const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pulsedeckDesktop', {
  isDesktop: true,
  version: process.env.npm_package_version || '0.4.0',
  openDataDir: () => ipcRenderer.invoke('open-data-dir'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('toggle-always-on-top'),
  toggleMiniMode: () => ipcRenderer.invoke('toggle-mini-mode'),
  getWindowState: () => ipcRenderer.invoke('get-window-state'),
  sendNotification: (title, body) => ipcRenderer.invoke('send-notification', title, body),
  getLiveMonitorState: () => ipcRenderer.invoke('get-live-monitor-state'),
  triggerLivePoll: (opts) => ipcRenderer.invoke('trigger-live-poll', opts),
  toggleLivePause: (paused) => ipcRenderer.invoke('toggle-live-pause', paused),
  notifyLiveConfigChanged: (cfg) => ipcRenderer.invoke('notify-live-config-changed', cfg),
  showDesktopPopup: (payload) => ipcRenderer.invoke('show-desktop-popup', payload),
  onLiveSyncResult: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('live-sync-result', handler);
    return () => ipcRenderer.removeListener('live-sync-result', handler);
  },
  onNavigateRoute: (cb) => {
    const handler = (_event, route) => cb(route);
    ipcRenderer.on('navigate-route', handler);
    return () => ipcRenderer.removeListener('navigate-route', handler);
  },
});
