// Gives the game a small, safe "desktop" helper: which online server to use, Quit, and full screen.
const { contextBridge, ipcRenderer } = require('electron');

const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');

contextBridge.exposeInMainWorld('bbDesktop', {
  server: arg('bb-server'),
  web: arg('bb-web'),
  quit: () => ipcRenderer.send('bb:quit'),
  setFullscreen: (on) => ipcRenderer.send('bb:fullscreen', !!on),
  isFullscreen: () => ipcRenderer.invoke('bb:isFullscreen'),
});
