const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('gauge', {
  get: () => ipcRenderer.invoke('gauge:get'),
  subscribe: callback => ipcRenderer.on('gauge:state', (_, state) => callback(state)),
  onDismiss: callback => ipcRenderer.on('gauge:dismiss', () => callback()),
  refresh: id => ipcRenderer.invoke('gauge:refresh', id),
  checkUpdates: () => ipcRenderer.invoke('gauge:check-updates'),
  reorder: (from, to) => ipcRenderer.invoke('gauge:reorder', from, to),
  settings: options => ipcRenderer.invoke('gauge:settings', options),
  move: (dx, dy) => ipcRenderer.send('gauge:move', dx, dy),
  moveEnd: () => ipcRenderer.send('gauge:move-end'),
  interactive: value => ipcRenderer.send('gauge:interactive', value),
  popup: size => ipcRenderer.send('gauge:popup', size),
  sprite: id => ipcRenderer.invoke('gauge:sprite', id),
  copy: id => ipcRenderer.invoke('gauge:copy', id),
  receiverSupport: (id, name) => ipcRenderer.invoke('gauge:receiver-support', id, name),
  close: () => ipcRenderer.send('gauge:close'),
})
