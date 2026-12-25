const { app, BrowserWindow, shell, ipcMain, screen, Notification, globalShortcut, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');

let win = null, secondWin = null, remoteServer = null, lastStatus = {};
const boundsFile = () => path.join(app.getPath('userData'), 'window-bounds.json');

function createWindow() {
  let b = { width: 1280, height: 800 };
  try { b = { ...b, ...JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) }; } catch (e) {}
  win = new BrowserWindow({
    ...b, minWidth: 480, minHeight: 360,
    backgroundColor: '#0b0f17',
    title: 'Scarab Player — مشغل الحلقات',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, webSecurity: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  const saveBounds = () => { try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds())); } catch (e) {} };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) { event.preventDefault(); shell.openExternal(url); }
  });
  win.webContents.on('enter-html-full-screen', () => win.setFullScreen(true));
  win.webContents.on('leave-html-full-screen', () => win.setFullScreen(false));
}

ipcMain.handle('toggle-top', () => { const v = !win.isAlwaysOnTop(); win.setAlwaysOnTop(v); return v; });
ipcMain.handle('mini', () => { win.setSize(480, 320); win.setAlwaysOnTop(true); return true; });
ipcMain.handle('second-screen', () => {
  const displays = screen.getAllDisplays();
  const ext = displays.find(d => d.id !== screen.getPrimaryDisplay().id) || displays[0];
  if (secondWin && !secondWin.isDestroyed()) { secondWin.focus(); return { displays: displays.length, moved: false }; }
  secondWin = new BrowserWindow({
    x: ext.bounds.x, y: ext.bounds.y, width: ext.bounds.width, height: ext.bounds.height,
    backgroundColor: '#000', title: 'Scarab Player — شاشة العرض', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, preload: path.join(__dirname, 'preload.js') }
  });
  secondWin.loadFile(path.join(__dirname, 'index.html'));
  secondWin.setFullScreen(true);
  return { displays: displays.length, moved: true };
});
ipcMain.handle('notify', (_e, title, body) => {
  if (Notification.isSupported()) new Notification({ title, body, icon: path.join(__dirname, 'build', 'icon.png') }).show();
  return true;
});
ipcMain.handle('save-screenshot', async (_e, dataUrl) => {
  const dir = path.join(app.getPath('pictures'), 'Scarab Player');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'shot-' + Date.now() + '.png');
  fs.writeFileSync(file, Buffer.from(String(dataUrl).split(',')[1] || '', 'base64'));
  return file;
});
ipcMain.handle('download-update', async (_e, url) => {
  const dest = path.join(app.getPath('downloads'), 'ScarabPlayer-Setup.exe');
  const res = await fetch(url);
  if (!res.ok) throw new Error('download failed ' + res.status);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  const r = await dialog.showMessageBox(win, {
    type: 'info', title: 'Scarab Player', message: 'التحديث نزل. تشغّل الـSetup دلوقتي؟',
    buttons: ['شغّله', 'بعدين'], defaultId: 0
  });
  if (r.response === 0) shell.openPath(dest);
  return dest;
});
ipcMain.on('report-status', (_e, st) => { lastStatus = st || {}; });
ipcMain.handle('remote-start', () => {
  if (remoteServer) return remoteServer.info;
  const page = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Scarab Remote</title>
<body style="font-family:sans-serif;background:#0b0f17;color:#fff;text-align:center;padding:24px">
<h2>🎬 Scarab Player Remote</h2>
${['playpause:⏯ تشغيل/إيقاف', 'next:⏭ الحلقة الجاية', 'prev:⏮ اللي قبلها', 'skip:⏩ تخطي المقدمة', 'fullscreen:⛶ ملء الشاشة', 'seek-10:⏪ -10 ثواني', 'seek+10:⏩ +10 ثواني', 'volup:🔊 صوت أعلى', 'voldown:🔉 صوت أوطى', 'server:🖥 السيرفر اللي بعده']
  .map(s => { const [c, t] = s.split(':'); return `<button style="display:block;width:90%;margin:12px auto;padding:18px;font-size:20px;border-radius:14px;border:0;background:#0ea5e9;color:#fff" onclick="fetch('/cmd?c=${c}')">${t}</button>`; }).join('')}
</body>`;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/cmd' || u.pathname.startsWith('/api/')) {
      const cmd = u.searchParams.get('c') || u.pathname.slice(5);
      if (cmd === 'status') { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(lastStatus)); return; }
      if (win) win.webContents.send('remote-cmd', cmd);
      res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ok:true,cmd})); return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page);
  });
  return new Promise(resolve => server.listen(0, '0.0.0.0', () => {
    const port = server.address().port;
    const ip = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';
    remoteServer = { server, info: { url: `http://${ip}:${port}/`, port } };
    resolve(remoteServer.info);
  }));
});

app.whenReady().then(() => {
  createWindow();
  try {
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      if (win) win.webContents.send('global-play-pause');
    });
  } catch (e) {}
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
