// Мост между окном и Electron: только нужные функции, без доступа к Node.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('dayflowDesktop', {
  schedule: (list) => ipcRenderer.invoke('reminders:schedule', list),
  permission: () => ipcRenderer.invoke('reminders:permission'),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (on) => ipcRenderer.invoke('autostart:set', Boolean(on)),
})

// Нажатие на уведомление: передаём адрес задачи в окно.
ipcRenderer.on('open', (_e, url) => window.postMessage({ type: 'open', url: String(url) }, window.location.origin))
