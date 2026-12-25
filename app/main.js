const { app, BrowserWindow, shell, ipcMain, screen, Notification, globalShortcut, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
let autoUpdater=null; try{ ({autoUpdater}=require('electron-updater')); }catch(e){}

let win = null, secondWin = null, remoteServer = null, lastStatus = {};
// Present as a normal desktop Chrome: several embed hosts serve a blank
// page (or refuse framing) when they see an Electron user agent.
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EMBED_PREFS = {
  nodeIntegration: false, contextIsolation: true, webSecurity: true,
  allowRunningInsecureContent: true, // allow http:// embeds from the file:// app page
  autoplayPolicy: 'no-user-gesture-required',
  webviewTag: true, // generic episode sites load as top-level pages in <webview>, so X-Frame-Options / CSP frame-ancestors cannot block them
  preload: path.join(__dirname, 'preload.js')
};
const boundsFile = () => path.join(app.getPath('userData'), 'window-bounds.json');

function createWindow() {
  let b = { width: 1280, height: 800 };
  try { b = { ...b, ...JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) }; } catch (e) {}
  win = new BrowserWindow({
    ...b, minWidth: 480, minHeight: 360,
    backgroundColor: '#070605',
    title: 'Scarab Player — Episode Queue Player',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: EMBED_PREFS
  });
  win.webContents.setUserAgent(CHROME_UA);
  win.loadFile(path.join(__dirname, 'index.html'));
  const saveBounds = () => { try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds())); } catch (e) {} };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // The app page itself must never navigate away (that replaced the whole
  // UI with a website / white screen). Subframes (episode embeds) may load
  // http(s) freely; main-frame links open in the system browser.
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) { event.preventDefault(); shell.openExternal(url); }
  });
  win.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame && !event.url.startsWith('file://')) {
      event.preventDefault();
      shell.openExternal(event.url);
    }
  });
  // Sites that block embedding (X-Frame-Options / CSP frame-ancestors) fail
  // the subframe load with ERR_BLOCKED_BY_RESPONSE (-27) and Chromium
  // paints a blank white page in the frame. Forward that to the renderer
  // so it can show the dark error card instead.
  win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame) return;
    // -3 is ERR_ABORTED (a newer navigation superseded this one) — ignore it.
    // Everything else (blocked by response, cert, DNS, timeout, refused...)
    // means the frame would sit blank/white, so let the renderer replace it
    // with the dark error card. The renderer only reacts when the failed
    // host matches the episode currently on screen.
    if (errorCode !== -3) {
      win.webContents.send('embed-error', { url: validatedURL, code: errorCode, description: errorDescription });
    }
  });
  // Guest webviews (episode pages): harden + popup policy. Popups to the
  // same site load in the same view; cross-site popups/popunders (ads) are denied.
  win.webContents.on('will-attach-webview', (_e, prefs) => {
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
  });
  win.webContents.on('did-attach-webview', (_e, guest) => {
    guest.setUserAgent(CHROME_UA);
    guest.setWindowOpenHandler(({ url, disposition }) => {
      try {
        const target = new URL(url), current = new URL(guest.getURL());
        if (/^https?:$/.test(target.protocol) && target.hostname === current.hostname) {
          guest.loadURL(url);
        }
        // cross-site popup / popunder: denied (ad mitigation)
      } catch (e) {}
      return { action: 'deny' };
    });
    guest.on('enter-html-full-screen', () => win.setFullScreen(true));
    guest.on('leave-html-full-screen', () => win.setFullScreen(false));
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
    backgroundColor: '#000', title: 'Scarab Player — Display', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: EMBED_PREFS
  });
  secondWin.webContents.setUserAgent(CHROME_UA);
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
    type: 'info', title: 'Scarab Player', message: 'The update has downloaded. Run the setup now?',
    buttons: ['Run it', 'Later'], defaultId: 0
  });
  if (r.response === 0) shell.openPath(dest);
  return dest;
});

// --- True one-click auto-update (electron-updater + GitHub Releases) ---
function sendUpdate(st){ if(win&&!win.isDestroyed()) win.webContents.send('update-status',st); }
if(autoUpdater){
  autoUpdater.autoDownload=true;
  autoUpdater.autoInstallOnAppQuit=true;
  autoUpdater.on('checking-for-update',()=>sendUpdate({state:'checking'}));
  autoUpdater.on('update-available',i=>sendUpdate({state:'available',version:i.version}));
  autoUpdater.on('update-not-available',i=>sendUpdate({state:'none',version:i.version}));
  autoUpdater.on('download-progress',pr=>sendUpdate({state:'downloading',percent:Math.round(pr.percent)}));
  autoUpdater.on('update-downloaded',async i=>{
    sendUpdate({state:'downloaded',version:i.version});
    const r=await dialog.showMessageBox(win,{type:'info',title:'Scarab Player update ready',
      message:'Version '+i.version+' has downloaded. Restart now to install it?',
      buttons:['Restart now','Later'],defaultId:0,cancelId:1});
    if(r.response===0) autoUpdater.quitAndInstall(false,true);
  });
  autoUpdater.on('error',e=>sendUpdate({state:'error',message:String(e&&e.message||e)}));
}
ipcMain.handle('check-update',async()=>{
  if(!autoUpdater||!app.isPackaged) return {state:'error',message:'Updates work in the installed app.'};
  try{ const r=await autoUpdater.checkForUpdates(); return {state:'checking',version:r&&r.updateInfo&&r.updateInfo.version}; }
  catch(e){ return {state:'error',message:String(e&&e.message||e)}; }
});
ipcMain.handle('install-update',()=>{ if(autoUpdater) autoUpdater.quitAndInstall(false,true); return true; });

ipcMain.on('report-status', (_e, st) => { lastStatus = st || {}; });
ipcMain.handle('remote-start', () => {
  if (remoteServer) return remoteServer.info;
  const page = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Scarab Remote</title>
<body style="font-family:sans-serif;background:#070605;color:#f5ead2;text-align:center;padding:24px">
<h2>🎬 Scarab Player Remote</h2>
${['playpause:⏯ Play / Pause', 'next:⏭ Next episode', 'prev:⏮ Previous episode', 'skip:⏩ Skip intro', 'fullscreen:⛶ Fullscreen', 'seek-10:⏪ -10 seconds', 'seek+10:⏩ +10 seconds', 'volup:🔊 Volume up', 'voldown:🔉 Volume down', 'server:🖥 Next server']
  .map(s => { const [c, t] = s.split(':'); return `<button style="display:block;width:90%;margin:12px auto;padding:18px;font-size:20px;border-radius:14px;border:0;background:#d4af37;color:#171106;font-weight:700" onclick="fetch('/cmd?c=${c}')">${t}</button>`; }).join('')}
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
  // Allow media autoplay / fullscreen requests from embedded players.
  const { session } = require('electron');
  // Best-effort ad/popunder host blocking for episode pages.
  const AD_HOSTS = ['doubleclick.net','googlesyndication.com','popads.net','popcash.net','propellerads.com','exoclick.com','juicyads.com','adsterra.com','hilltopads.net','trafficjunky.net'];
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    try {
      const h = new URL(details.url).hostname;
      if (AD_HOSTS.some(a => h === a || h.endsWith('.' + a))) return cb({ cancel: true });
    } catch (e) {}
    cb({});
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'fullscreen', 'autoplay', 'picture-in-picture'].includes(permission));
  });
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
