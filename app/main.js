const { app, BrowserWindow, shell, ipcMain, screen, Notification, globalShortcut, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
let autoUpdater=null; try{ ({autoUpdater}=require('electron-updater')); }catch(e){}
let ElectronBlocker=null; try{ ({ElectronBlocker}=require('@ghostery/adblocker-electron')); }catch(e){}

// --- Built-in uBlock-style ad blocker (Ghostery engine, MPL-2.0) ---
// Filter lists are BUNDLED with the app (filters/*.txt) so blocking works
// on first run and offline. v1.6.1 downloaded 6 lists at first run; if any
// download failed/truncated the whole engine silently stayed off and ads
// (e.g. 1XBET banners) showed. Local files cannot fail that way.
const ADBLOCK_LISTS={
  light:['ublock-filters.txt','scarab-custom.txt'],
  strong:['ublock-filters.txt','ublock-badware.txt','ublock-privacy.txt','ublock-unbreak.txt','scarab-custom.txt']
};
function bundledFetch(url){
  const file=path.join(__dirname,'filters',path.basename(String(url)));
  return fs.promises.readFile(file,'utf8').then(text=>({ok:true,status:200,text:async()=>text,arrayBuffer:async()=>Buffer.from(text)}));
}
let adblock={mode:'strong',disabledSites:[],count:0,blocker:null,ctx:null,ready:false};
const adblockFile=()=>path.join(app.getPath('userData'),'adblock.json');
function adblockSave(){ try{fs.writeFileSync(adblockFile(),JSON.stringify({mode:adblock.mode,disabledSites:adblock.disabledSites}));}catch(e){} }
function adblockLoad(){ try{const d=JSON.parse(fs.readFileSync(adblockFile(),'utf8')); if(d.mode)adblock.mode=d.mode; if(Array.isArray(d.disabledSites))adblock.disabledSites=d.disabledSites;}catch(e){} }
async function adblockInit(){
  if(!ElectronBlocker) return;
  adblockLoad();
  const {session}=require('electron');
  const ses=session.fromPartition('persist:scarab');
  if(adblock.ctx){ try{adblock.ctx.disable();}catch(e){} adblock.ctx=null; }
  if(adblock.mode==='off'){ adblock.ready=false; return; }
  try{
    const cacheFile=path.join(app.getPath('userData'),'adblock-engine-'+adblock.mode+'.bin');
    const lists=[...(ADBLOCK_LISTS[adblock.mode]||ADBLOCK_LISTS.strong)];
    // Cache key includes list sizes so a stale/partial engine cache from an
    // older version is never reused.
    const sig=lists.map(f=>{try{return f+':'+fs.statSync(path.join(__dirname,'filters',f)).size;}catch(e){return f+':0';}}).join('|');
    const cacheFile2=cacheFile+'.'+Buffer.from(sig).toString('base64url').slice(0,24);
    adblock.blocker=await ElectronBlocker.fromLists(bundledFetch,lists,{
      enableCompression:true,
    },{path:cacheFile2,read:async fp=>fs.promises.readFile(fp),write:async (fp,data)=>fs.promises.writeFile(fp,data)});
    if(adblock.disabledSites.length){ try{ adblock.blocker.updateFromDiff({added:adblock.disabledSites.map(h=>'@@||'+h+'^$document')}); }catch(e){} }
    adblock.blocker.on('request-blocked',()=>{ adblock.count++; if(win&&!win.isDestroyed()) win.webContents.send('adblock-count',adblock.count); });
    adblock.ctx=adblock.blocker.enableBlockingInSession(ses);
    adblock.ready=true;
  }catch(e){ adblock.ready=false; }
}
ipcMain.handle('adblock-state',()=>({mode:adblock.mode,count:adblock.count,ready:adblock.ready,disabledSites:adblock.disabledSites}));
ipcMain.handle('adblock-set-mode',async(_e,m)=>{ adblock.mode=['off','light','strong'].includes(m)?m:'strong'; adblockSave(); await adblockInit(); return {mode:adblock.mode,ready:adblock.ready}; });
ipcMain.handle('adblock-toggle-site',async(_e,host)=>{
  host=String(host||'').toLowerCase(); if(!host) return {disabledSites:adblock.disabledSites};
  const i=adblock.disabledSites.indexOf(host);
  if(i>=0) adblock.disabledSites.splice(i,1); else adblock.disabledSites.push(host);
  adblockSave();
  // Per-site exception via engine config reload: disabled sites get an allowlist filter
  await adblockInit();
  return {disabledSites:adblock.disabledSites,disabled:adblock.disabledSites.includes(host)};
});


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
    // In-page cleanup for first-party ad banners the network blocker cannot
    // see (banner image/link served by the episode site itself, e.g. 1XBET),
    // plus focus the actual video/player so it is not a black area below
    // the fold. Runs on every guest navigation; guarded against repeats.
    const injectCleanup=()=>{
      guest.executeJavaScript(`(function(){
        if(window.__scarabCleanup) return; window.__scarabCleanup=true;
        var BET=/(1xbet|melbet|mostbet|linebet|betwinner|parimatch|888starz|megapari|pin-?up|ggbet|1win|bet365|stake\\.com)/i;
        function clean(){
          document.querySelectorAll('a,img,iframe,div,ins').forEach(function(el){
            var s=(el.href||'')+' '+(el.src||'')+' '+(el.alt||'')+' '+(el.className&&el.className.baseVal!==undefined?'':el.className||'')+' '+(el.id||'');
            if(BET.test(s)){ var t=el.closest('a')||el; t.style.setProperty('display','none','important'); }
          });
          var v=document.querySelector('video');
          var target=v||document.querySelector('iframe[src*="embed" i],iframe[src*="player" i],.player,#player,[class*="video-player" i]');
          if(target&&!window.__scarabFocused){
            var r=target.getBoundingClientRect();
            if(r.width>200&&r.height>100){ window.__scarabFocused=true;
              target.scrollIntoView({block:'center'});
              if(v){ v.style.setProperty('width','100%','important'); v.style.setProperty('height','auto','important'); v.style.setProperty('background','#000','important'); }
            }
          }
        }
        clean(); setInterval(clean,1500);
        try{ new MutationObserver(clean).observe(document.documentElement,{childList:true,subtree:true}); }catch(e){}
      })()`,true).catch(()=>{});
    };
    guest.on('dom-ready',injectCleanup);
    guest.on('did-finish-load',injectCleanup);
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
// --- Scarab Remote pairing (mobile app protocol v1) ---
const crypto=require('crypto');
let pairing={token:'',pin:''};
const trustedFile=()=>path.join(app.getPath('userData'),'trusted-remotes.json');
function trustedLoad(){ try{return JSON.parse(fs.readFileSync(trustedFile(),'utf8'));}catch(e){return [];} }
function trustedSave(list){ try{fs.writeFileSync(trustedFile(),JSON.stringify(list));}catch(e){} }
ipcMain.handle('remote-trusted',()=>trustedLoad().map(d=>({id:d.id,name:d.name,pairedAt:d.pairedAt})));
ipcMain.handle('remote-revoke',(_e,id)=>{ trustedSave(trustedLoad().filter(d=>d.id!==id)); return true; });
ipcMain.handle('remote-start', () => {
  if (remoteServer) return remoteServer.info;
  pairing={token:crypto.randomBytes(16).toString('hex'),pin:String(Math.floor(100000+Math.random()*900000))};
  const page = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Scarab Remote</title>
<body style="font-family:sans-serif;background:#070605;color:#f5ead2;text-align:center;padding:24px">
<h2>Scarab Remote</h2><p>Install the Scarab Remote app and scan the QR code shown in Scarab Player, or enter the PIN.</p></body>`;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const json=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
    const body=await new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{r(JSON.parse(d||'{}'))}catch(e){r({})}});});
    if(u.pathname==='/api/pair'&&req.method==='POST'){
      if(body.token!==pairing.token&&body.pin!==pairing.pin) return json(403,{ok:false,error:'invalid pairing code'});
      const name=String(body.deviceName||'Phone').slice(0,60);
      const r=await dialog.showMessageBox(win,{type:'question',title:'Scarab Remote pairing',
        message:'Allow "'+name+'" to control Scarab Player?',buttons:['Allow','Deny'],defaultId:0,cancelId:1});
      if(r.response!==0) return json(403,{ok:false,error:'denied on PC'});
      const dev={id:crypto.randomBytes(8).toString('hex'),name,token:crypto.randomBytes(24).toString('hex'),pairedAt:new Date().toISOString()};
      const list=trustedLoad(); list.push(dev); trustedSave(list);
      pairing={token:crypto.randomBytes(16).toString('hex'),pin:String(Math.floor(100000+Math.random()*900000))};
      return json(200,{ok:true,deviceToken:dev.token,deviceId:dev.id});
    }
    if(u.pathname.startsWith('/api/')){
      const tok=req.headers['x-scarab-token']||u.searchParams.get('token');
      if(!trustedLoad().some(d=>d.token===tok)) return json(401,{ok:false,error:'not paired'});
      const cmd=u.pathname.slice(5);
      if(cmd==='status') return json(200,{ok:true,...lastStatus});
      if(win) win.webContents.send('remote-cmd',cmd);
      return json(200,{ok:true,cmd});
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
  });
  return new Promise(resolve => server.listen(0, '0.0.0.0', () => {
    const port = server.address().port;
    const ip = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';
    const payload=JSON.stringify({app:'scarab-remote',v:1,ip,port,token:pairing.token,pin:pairing.pin});
    remoteServer = { server, info: { url: `http://${ip}:${port}/`, ip, port, pin:pairing.pin, qrPayload:payload } };
    resolve(remoteServer.info);
  }));
});

app.whenReady().then(async () => {
  // Allow media autoplay / fullscreen requests from embedded players.
  const { session } = require('electron');
  // Best-effort ad/popunder host blocking for episode pages. Must be on the
  // webview partition session (persist:scarab) — v1.6.1 put it only on
  // defaultSession, which episode webviews never use.
  const AD_HOSTS = ['doubleclick.net','googlesyndication.com','popads.net','popcash.net','propellerads.com','exoclick.com','juicyads.com','adsterra.com','hilltopads.net','trafficjunky.net','1xbet.com','1xbet.eg','melbet.com','mostbet.com','linebet.com','betwinner.com','parimatch.com','888starz.com','megapari.com','1win.com'];
  const blockAds=(details, cb) => {
    try {
      const h = new URL(details.url).hostname;
      if (AD_HOSTS.some(a => h === a || h.endsWith('.' + a) || /(^|\.)1xbet/.test(h))) return cb({ cancel: true });
    } catch (e) {}
    cb({});
  };
  session.defaultSession.webRequest.onBeforeRequest(blockAds);
  session.fromPartition('persist:scarab').webRequest.onBeforeRequest(blockAds);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'fullscreen', 'autoplay', 'picture-in-picture'].includes(permission));
  });
  session.fromPartition('persist:scarab').setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'fullscreen', 'autoplay', 'picture-in-picture'].includes(permission));
  });
  // Blocking must be armed BEFORE the first episode page can load.
  try{ await Promise.race([adblockInit(),new Promise(r=>setTimeout(r,8000))]); }catch(e){}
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
