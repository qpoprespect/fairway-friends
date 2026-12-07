// Bogeys & Brews desktop app (what Steam launches).
// Runs the game from local files in its own full-screen window. Solo games run entirely on the player's PC;
// online games connect to the shared game server (GAME_SERVER below).
const { app, BrowserWindow, protocol, net, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

// The online multiplayer server. Override for testing with BB_SERVER=ws://localhost:3000
const GAME_SERVER = process.env.BB_SERVER || 'wss://fairway-friends-uji3.onrender.com';
const WEB_URL = process.env.BB_WEB || 'https://fairway-friends-uji3.onrender.com';
const WWW = path.join(__dirname, 'www');

// app://game/... serves files from www/. A fixed address (not a random localhost port) keeps saves in one place.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

app.setName('Bogeys & Brews');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 960, minHeight: 540,
    fullscreen: !process.argv.includes('--windowed'),
    backgroundColor: '#14241a',
    title: 'Bogeys & Brews',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      additionalArguments: [`--bb-server=${GAME_SERVER}`, `--bb-web=${WEB_URL}`],
    },
  });
  win.once('ready-to-show', () => win.show());
  // links to outside sites open in the normal browser, never inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // F11 / Alt+Enter: full screen on/off
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12' && process.env.BB_DEVTOOLS) win.webContents.toggleDevTools();
  });
  win.loadURL('app://game/index.html');
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(WWW, decodeURIComponent(pathname)));
    if (!file.startsWith(WWW)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  ipcMain.on('bb:quit', () => app.quit());
  ipcMain.on('bb:fullscreen', (_e, on) => win?.setFullScreen(!!on));
  ipcMain.handle('bb:isFullscreen', () => !!win?.isFullScreen());
  createWindow();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
