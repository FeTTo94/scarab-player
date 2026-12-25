const { app, BrowserWindow, shell, ipcMain, screen, Notification, globalShortcut, dialog, Menu, webContents, webFrameMain } = require('electron');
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
let adblock={mode:'strong',disabledSites:[],count:0,blocker:null,ctx:null,ready:false,error:''};
const { isAdHost, GUARD_SCRIPT } = require('./adblock-guard');
const { scriptFor: guestVideoScript } = require('./guest-video');
let guestContents=null;
function adblockBump(){adblock.count++;if(win&&!win.isDestroyed())win.webContents.send('adblock-count',adblock.count);}
const adblockFile=()=>path.join(app.getPath('userData'),'adblock.json');
function adblockSave(){ try{fs.writeFileSync(adblockFile(),JSON.stringify({mode:adblock.mode,disabledSites:adblock.disabledSites,strongMigrated165:!!adblock.strongMigrated165}));}catch(e){} }
function adblockLoad(){
  let d={}; try{d=JSON.parse(fs.readFileSync(adblockFile(),'utf8'));}catch(e){}
  if(Array.isArray(d.disabledSites))adblock.disabledSites=d.disabledSites;
  adblock.strongMigrated165=!!d.strongMigrated165;
  if(!adblock.strongMigrated165){
    // v1.6.5 one-time migration: force STRONG over any persisted light/off.
    // After this, a deliberate user switch is respected (flag stays set).
    if(d.mode&&d.mode!=='strong')console.log('[adblock] migrating persisted mode',d.mode,'-> strong (v1.6.5)');
    adblock.mode='strong'; adblock.strongMigrated165=true; adblockSave();
  } else if(['off','light','strong'].includes(d.mode)) adblock.mode=d.mode;
}
async function adblockInit(){
  if(!ElectronBlocker) return;
  adblockLoad();
  const {session}=require('electron');
  const ses=session.fromPartition('persist:scarab');
  if(adblock.ctx){ try{adblock.ctx.disable();}catch(e){} adblock.ctx=null; }
  if(adblock.mode==='off'){ adblock.ready=false; try{ses.webRequest.onBeforeRequest(null);}catch(e){} return; }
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
    const f=adblock.blocker.getFilters();
    console.log('[adblock] electron',process.versions.electron,'mode',adblock.mode,'network',f.networkFilters.length,'cosmetic',f.cosmeticFilters.length);
    if(f.networkFilters.length<1000) throw new Error('Filter lists did not load ('+f.networkFilters.length+')');
    adblock.blocker.on('request-blocked',r=>{console.log('[block]',r&&r.url);adblockBump();});
    adblock.blocker.on('request-redirected',()=>adblockBump());
    // ONE engine, ONE session (persist:scarab only). Enabling a second
    // session throws in @ghostery/adblocker-electron and silently leaves
    // that session unprotected (Claude diagnostic, 1.6.4). Electron 35+
    // required for session.registerPreloadScript used by the library.
    adblock.ctx=adblock.blocker.enableBlockingInSession(ses);
    // Electron allows ONE onBeforeRequest listener per session: this single
    // listener runs our betting/ad-host rules, then delegates to the engine.
    // No other code may register onBeforeRequest on persist:scarab.
    const blocker=adblock.blocker;
    ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,cb)=>{
      if(details.resourceType!=='mainFrame'&&isAdHost(details.url)){console.log('[block custom]',details.url);adblockBump();return cb({cancel:true});}
      try{blocker.onBeforeRequest(details,cb);}catch(e){cb({});}
    });
    adblock.ready=true; adblock.error='';
    try{ const {Request}=require('@ghostery/adblocker');
      for(const u of ['https://scarab-adtest.invalid/banner.png','https://1xbet.com/ad.mp4']){
        const m=adblock.blocker.match(Request.fromRawDetails({url:u,type:'image',sourceUrl:'https://example.com/'}));
        console.log('[adblock] self-test',u,'blocked=',!!(m&&m.match));
      } }catch(e){ console.log('[adblock] self-test unavailable',String(e&&e.message||e)); }
    console.log('[adblock] ready, blocking enabled on persist:scarab');
  }catch(e){ adblock.ready=false; adblock.error=String(e&&e.message||e); console.error('[adblock] FAILED',e); }
}
ipcMain.handle('adblock-state',()=>({mode:adblock.mode,count:adblock.count,ready:adblock.ready,error:adblock.error,disabledSites:adblock.disabledSites}));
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


let win = null, secondWin = null, lastStatus = {};
// --- App fullscreen (Alt+Enter / F11): whole main UI, main-process driven ---
let appFullscreen=false; const htmlFullscreen=new Set();
async function setAppFullscreen(on){
  if(!win||win.isDestroyed())return;
  appFullscreen=on;
  if(on){ // exit any guest video fullscreen so whole UI shows
    await Promise.all([...htmlFullscreen].map(id=>{const c=webContents.fromId(id);return c?c.executeJavaScript('document.fullscreenElement&&document.exitFullscreen()',true).catch(()=>{}):null;}));
  }
  win.setFullScreen(on);
  if(!win.isDestroyed())win.webContents.send('app-fullscreen',on);
}
app.on('web-contents-created',(_e,contents)=>{
  contents.on('before-input-event',(event,input)=>{
    if(input.type!=='keyDown'||input.isAutoRepeat)return;
    if((input.alt&&input.key==='Enter')||input.key==='F11'){event.preventDefault();setAppFullscreen(!appFullscreen);}
    else if(input.key==='Escape'&&appFullscreen&&!htmlFullscreen.size){event.preventDefault();setAppFullscreen(false);}
  });
  if(contents.getType()!=='webview')return;
  const id=contents.id;
  contents.on('enter-html-full-screen',()=>htmlFullscreen.add(id));
  contents.on('leave-html-full-screen',()=>{htmlFullscreen.delete(id);
    setTimeout(()=>{if(appFullscreen&&win&&!win.isDestroyed()&&!win.isFullScreen())win.setFullScreen(true);},100);});
  contents.once('destroyed',()=>htmlFullscreen.delete(id));
  contents.on('did-finish-load',()=>{try{contents.setZoomFactor(1);}catch(e){}
    try{contents.setVisualZoomLevelLimits(1,1).catch(()=>{});}catch(e){}});
  const guard=(event,url)=>{if(isAdHost(url)){event.preventDefault();console.log('[block nav]',url);}};
  contents.on('will-navigate',guard);
  contents.on('will-redirect',guard);
});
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
    ...b, minWidth: 960, minHeight: 600, useContentSize: true, fullscreenable: true,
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
    guestContents = guest;
    guest.once('destroyed', () => { if (guestContents === guest) guestContents = null; });
    // Inner website player's fullscreen button: webview has allowfullscreen,
    // and here the window actually goes fullscreen + renderer stretches the
    // stage, so the guest video truly enlarges (before: nothing happened).
    guest.on('enter-html-full-screen', () => {
      if (win && !win.isDestroyed()) { win.setFullScreen(true); win.webContents.send('guest-fullscreen', true); }
    });
    guest.on('leave-html-full-screen', () => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('guest-fullscreen', false);
        if (!appFullscreen) win.setFullScreen(false);
      }
    });
    guest.setUserAgent(CHROME_UA);
    guest.setWindowOpenHandler(({ url }) => {
      // Deny every popup/popunder from episode pages, same-host included:
      // click-triggered betting ads ride exactly this path. Episode playback
      // never needs a new window.
      console.log('[block popup]', url); adblockBump();
      return { action: 'deny' };
    });
    guest.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame && isAdHost(event.url)) { event.preventDefault(); console.log('[block frame]', event.url); adblockBump(); }
    });
    // DOM guard kills log '[scarab-adblock] ...' — count them in the header.
    guest.on('console-message', (event, _level, message) => {
      const m = message || (event && event.message) || '';
      if (String(m).includes('[scarab-adblock]')) { console.log('[block dom]', String(m).slice(0, 160)); adblockBump(); }
      else if (String(m).includes('[scarab-mouse]') && win && !win.isDestroyed()) win.webContents.send('guest-activity', 'mouse');
      else if (String(m).includes('[scarab-idle]') && win && !win.isDestroyed()) win.webContents.send('guest-activity', 'idle');
    });
    // In-page cleanup for first-party ad banners the network blocker cannot
    // see (banner image/link served by the episode site itself, e.g. 1XBET),
    // plus focus the actual video/player so it is not a black area below
    // the fold. Runs on every guest navigation; guarded against repeats.
    const injectCleanup=()=>{ guest.executeJavaScript(GUARD_SCRIPT,true).catch(()=>{}); };
    guest.on('dom-ready',injectCleanup);
    guest.on('did-finish-load',injectCleanup);
    guest.on('did-frame-finish-load',(_ev,_main,pid,rid)=>{
      try{const fr=webFrameMain.fromId(pid,rid);if(fr)fr.executeJavaScript(GUARD_SCRIPT).catch(()=>{});}catch(e){}
    });
  });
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
  // Explicit feed: never rely solely on app-update.yml being present/correct
  // in the packaged resources (a missing/stale yml = silent no-update).
  try{ autoUpdater.setFeedURL({provider:'github',owner:'FeTTo94',repo:'scarab-player'}); }catch(e){ console.error('[update] setFeedURL failed',e); }
  autoUpdater.allowPrerelease=false;
  autoUpdater.allowDowngrade=false;
  autoUpdater.logger={info:(...a)=>console.log('[update]',...a),warn:(...a)=>console.warn('[update]',...a),error:(...a)=>console.error('[update]',...a),debug:()=>{}};
  autoUpdater.autoDownload=true;
  autoUpdater.autoInstallOnAppQuit=true;
  autoUpdater.on('checking-for-update',()=>sendUpdate({state:'checking'}));
  autoUpdater.on('update-available',i=>sendUpdate({state:'available',version:i.version}));
  autoUpdater.on('update-not-available',i=>sendUpdate({state:'none',version:i.version}));
  autoUpdater.on('download-progress',pr=>sendUpdate({state:'downloading',percent:Math.round(pr.percent)}));
  autoUpdater.on('update-downloaded',i=>{
    // Seamless: renderer shows small toast with countdown/cancel, then calls
    // install-update -> silent NSIS (/S), no setup wizard, auto-relaunch.
    sendUpdate({state:'downloaded',version:i.version});
  });
  autoUpdater.on('error',e=>{console.error('[update] error',e);sendUpdate({state:'error',current:app.getVersion(),message:String(e&&e.message||e)});});
}
ipcMain.handle('check-update',async()=>{
  const current=app.getVersion();
  if(!autoUpdater) return {state:'error',current,message:'electron-updater failed to load'};
  if(!app.isPackaged) return {state:'error',current,message:'Updates work in the installed app (dev build).'};
  try{
    const r=await autoUpdater.checkForUpdates();
    const found=r&&r.updateInfo&&r.updateInfo.version;
    console.log('[update] check current',current,'found',found,'available',!!(r&&r.isUpdateAvailable));
    return {state:(r&&r.isUpdateAvailable)?'available':'none',current,version:found};
  }catch(e){
    // Fallback diagnosis: read latest.yml directly so UI can show exact
    // latest version + exact updater error instead of a generic failure.
    let latest='';
    try{ const t=await (await fetch('https://github.com/FeTTo94/scarab-player/releases/latest/download/latest.yml')).text();
      latest=(t.match(/^version:\s*(\S+)/m)||[])[1]||''; }catch(_){}
    console.error('[update] check failed',e,'latest.yml says',latest);
    return {state:'error',current,version:latest,message:String(e&&e.message||e)};
  }
});
ipcMain.handle('install-update',()=>{ if(autoUpdater) autoUpdater.quitAndInstall(true,true); return true; });

ipcMain.on('report-status', (_e, st) => { lastStatus = st || {}; });
// Transport for website episodes: run in guest main frame + all subframes
// (cross-origin player iframes included), pick the largest/playing video.
ipcMain.handle('guest-video', async (_e, action, arg) => {
  if (!guestContents || guestContents.isDestroyed()) return { found: false };
  let frames = [];
  try { frames = guestContents.mainFrame.framesInSubtree; } catch (e) { frames = []; }
  const results = await Promise.all(frames.map(f =>
    f.executeJavaScript(guestVideoScript(action, arg)).catch(() => null)));
  const found = results.filter(r => r && r.found);
  if (!found.length) return { found: false };
  found.sort((a, b) => ((b.paused ? 0 : 1e10) + b.area) - ((a.paused ? 0 : 1e10) + a.area));
  return found[0];
});

// --- Scarab Remote pairing (mobile app protocol v1) ---
// Server logic lives in remote-server.js (pure Node, unit-testable): fixed
// port 9334, wired-LAN-preferring IP detection, fresh PIN/QR on every read.
const { createRemoteServer, REMOTE_PORT } = require('./remote-server');
const trustedFile=()=>path.join(app.getPath('userData'),'trusted-remotes.json');
function trustedLoad(){ try{return JSON.parse(fs.readFileSync(trustedFile(),'utf8'));}catch(e){return [];} }
function trustedSave(list){ try{fs.writeFileSync(trustedFile(),JSON.stringify(list));}catch(e){} }
ipcMain.handle('scan-folder',async()=>{
  const r=await dialog.showOpenDialog(win,{title:'Add a folder of movies / episodes',properties:['openDirectory']});
  if(r.canceled||!r.filePaths.length)return null;
  const rootDir=r.filePaths[0]; const videos=[],subs=[];
  const walk=d=>{ let ents=[]; try{ents=fs.readdirSync(d,{withFileTypes:true});}catch(e){return;}
    for(const e of ents){ const fp=path.join(d,e.name);
      if(e.isDirectory())walk(fp);
      else if(/\.(mp4|mkv|webm|avi|mov|m4v)$/i.test(e.name))videos.push(fp);
      else if(/\.(srt|vtt)$/i.test(e.name))subs.push(fp); } };
  walk(rootDir);
  const nat=(a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'});
  videos.sort(nat); subs.sort(nat);
  const base=f=>path.basename(f).replace(/\.[^.]+$/,'').toLowerCase();
  const items=videos.map(v=>{ const b=base(v);
    const matched=subs.filter(x=>{const sb=base(x);return sb===b||sb.startsWith(b+'.')||sb.startsWith(b+'_')||sb.startsWith(b+'-');});
    return {title:path.basename(v).replace(/\.[^.]+$/,''),path:v,subs:matched}; });
  return {folder:rootDir,name:path.basename(rootDir),items};
});
ipcMain.handle('read-text-file',(_e,fp)=>{ try{
  const buf=fs.readFileSync(String(fp));
  if(buf[0]===0xFF&&buf[1]===0xFE)return buf.toString('utf16le');
  if(buf[0]===0xFE&&buf[1]===0xFF)return new TextDecoder('utf-16be').decode(buf);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(buf);}
  catch(e){ // legacy Arabic/Windows encodings common in .srt files
    for(const enc of ['windows-1256','windows-1252','iso-8859-1']){
      try{const t=new TextDecoder(enc).decode(buf); if(t.includes('-->'))return t;}catch(_){}
    }
    return buf.toString('utf8');
  }
}catch(e){return '';} });
ipcMain.handle('remote-trusted',()=>trustedLoad().map(d=>({id:d.id,name:d.name,pairedAt:d.pairedAt})));
ipcMain.handle('remote-revoke',(_e,id)=>{ trustedSave(trustedLoad().filter(d=>d.id!==id)); return true; });

let remote=null;
function bringToFront(){
  if(!win||win.isDestroyed())return;
  if(win.isMinimized())win.restore();
  win.show(); win.focus();
  try{win.flashFrame(true); setTimeout(()=>{if(win&&!win.isDestroyed())win.flashFrame(false);},1500);}catch(e){}
}
function ensureRemote(){
  if(remote)return remote;
  remote=createRemoteServer({
    version:app.getVersion(),
    log:(...a)=>console.log(...a),
    trustedLoad, trustedSave,
    getStatus:()=>lastStatus,
    onCmd:cmd=>{ if(win&&!win.isDestroyed())win.webContents.send('remote-cmd',cmd); },
    approve:async name=>{
      bringToFront(); // approval must not hide behind other windows
      const r=await dialog.showMessageBox(win,{type:'question',title:'Scarab Remote pairing',
        message:'Allow "'+name+'" to control Scarab Player?',buttons:['Allow','Deny'],defaultId:0,cancelId:1});
      return r.response===0;
    }
  });
  return remote;
}
async function remoteInfo(){
  const info=await ensureRemote().start();
  let qrDataUrl=''; try{qrDataUrl=await require('qrcode').toDataURL(info.qrPayload,{width:240,margin:1});}catch(e){console.error('[remote] QR failed',e);}
  return {...info,qrDataUrl,firewallRule:await firewallRulePresent()};
}
ipcMain.handle('remote-start',()=>remoteInfo());
ipcMain.handle('remote-regenerate',async()=>{ ensureRemote().regeneratePin(); return remoteInfo(); });

// Windows Firewall for Scarab Remote — handled by the app/installer,
// NEVER by the user manually. Installer adds program+port rules
// (private+public) with one UAC prompt if needed; the Remote dialog's
// "Fix connection" button re-runs the same elevated fix and retests.
const { execFile } = require('child_process');
function netsh(args, timeout=15000){
  return new Promise(resolve=>{
    if(process.platform!=='win32')return resolve({ok:false,error:'not-windows',stdout:''});
    execFile('netsh',args,{windowsHide:true,timeout},(err,stdout,stderr)=>
      resolve({ok:!err,error:err?String(stderr||err.message||err):'',stdout:String(stdout||'')}));
  });
}
async function firewallRulePresent(){
  if(process.platform!=='win32')return 'n/a';
  const r=await netsh(['advfirewall','firewall','show','rule','name=Scarab Player Remote']);
  return r.ok?'present':'missing';
}
function firewallBatPath(){ return path.join(app.getPath('temp'),'scarab-firewall.bat'); }
function writeFirewallBat(){
  const exe=process.execPath;
  const lines=['@echo off',
    'netsh advfirewall firewall delete rule name="Scarab Player Remote" >nul 2>&1',
    'netsh advfirewall firewall delete rule name="Scarab Player Remote App" >nul 2>&1',
    'netsh advfirewall firewall add rule name="Scarab Player Remote" dir=in action=allow protocol=TCP localport=9334-9340 profile=private,public',
    'netsh advfirewall firewall add rule name="Scarab Player Remote App" dir=in action=allow program="'+exe+'" profile=private,public enable=yes'];
  const bat=firewallBatPath(); fs.writeFileSync(bat,lines.join('\r\n')+'\r\n'); return bat;
}
async function firewallFix(elevate){
  if(process.platform!=='win32')return {ok:false,error:'not-windows'};
  const bat=writeFirewallBat();
  // silent attempt first (already admin / rule add allowed)
  await new Promise(res=>execFile('cmd.exe',['/c',bat],{windowsHide:true,timeout:30000},()=>res()));
  if(await firewallRulePresent()==='present')return {ok:true,elevated:false};
  if(!elevate)return {ok:false,error:'needs-admin'};
  // One UAC prompt; waits until the elevated batch finishes.
  const ps="Start-Process -FilePath '"+bat.replace(/'/g,"''")+"' -Verb RunAs -Wait";
  const r=await new Promise(resolve=>execFile('powershell.exe',
    ['-NoProfile','-ExecutionPolicy','Bypass','-Command',ps],
    {windowsHide:true,timeout:120000},(err,stdout,stderr)=>
      resolve({err,stdout:String(stdout||''),stderr:String(stderr||'')})));
  const present=await firewallRulePresent();
  if(present==='present')return {ok:true,elevated:true};
  return {ok:false,elevated:true,error:r.err?('UAC declined or failed: '+(r.stderr||r.err.message)):'rule still missing after elevation'};
}
ipcMain.handle('remote-fix-firewall',async()=>{
  const fix=await firewallFix(true);
  const info=await remoteInfo(); // retest listening after the fix
  return {...fix,...info,firewallRule:await firewallRulePresent()};
});
// On launch: silent attempt only (no surprise UAC). Installer already
// prompted once if needed; dialog Fix button covers declined cases.
async function firewallAttempt(){
  if(process.platform!=='win32')return;
  try{
    if(await firewallRulePresent()==='present'){console.log('[remote] firewall rule present');return;}
    const r=await firewallFix(false);
    console.log('[remote] firewall silent fix:',r.ok?'ok':r.error);
  }catch(e){console.log('[remote] firewall attempt error',e);}
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  // Remote server FIRST, unconditionally: nothing (adblock init, window
  // creation) may delay or prevent it listening. Retry a few times.
  (async()=>{ for(let i=0;i<5;i++){ try{ const inf=await remoteInfo(); console.log('[remote] ready at',inf.url,'listening',inf.listening,'selfTest',inf.selfTest); return; }catch(e){ console.error('[remote] start attempt '+(i+1)+' failed',e); await new Promise(r=>setTimeout(r,2000)); } } })();
  firewallAttempt();
  console.log('[scarab] electron',process.versions.electron,'version',app.getVersion());
  // Allow media autoplay / fullscreen requests from embedded players.
  const { session } = require('electron');
  // Best-effort ad/popunder host blocking for episode pages. Must be on the
  // webview partition session (persist:scarab) — v1.6.1 put it only on
  // defaultSession, which episode webviews never use.
  // NOTE: no onBeforeRequest here — adblockInit owns the single listener
  // on persist:scarab (see Claude diagnostic). defaultSession loads only
  // our own UI and needs no blocker.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'fullscreen', 'autoplay', 'picture-in-picture'].includes(permission));
  });
  session.fromPartition('persist:scarab').setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'fullscreen', 'autoplay', 'picture-in-picture'].includes(permission));
  });
  // Blocking must be armed BEFORE the first episode page can load.
  try{ await Promise.race([adblockInit(),new Promise(r=>setTimeout(r,8000))]); }catch(e){console.error('[adblock] init error',e);}
  // One-time clear of stale service workers/cache that could serve old ads
  try{const flag=path.join(app.getPath('userData'),'sw-cleared-164');
    if(!fs.existsSync(flag)){const ses=session.fromPartition('persist:scarab');
      await ses.clearStorageData({storages:['serviceworkers','cachestorage']});await ses.clearCache();
      fs.writeFileSync(flag,'1');console.log('[adblock] cleared stale SW/cache once');}}catch(e){}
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
