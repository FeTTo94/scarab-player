// DOM-level ad guard injected into episode pages (guest webview + subframes).
//
// Why this exists (v1.6.5): the 1XBET video ad Ahmed hit is click-triggered
// and first-party/blob-served, so no network request ever matches a filter
// list and the blocked counter stays 0 while an overlay covers the player
// (episode audio keeps playing behind it). Network blocking alone cannot
// catch that; this guard removes, in the page itself:
//   - transparent full-screen click-hijack layers (first-click traps)
//   - overlay containers / videos / iframes carrying betting or ad-network
//     branding, src or text (paused + muted + removed)
//   - window.open popups/popunders and clicks on ad links
// Every kill logs '[scarab-adblock] ...' to the console; main.js listens for
// that and increments the header counter, so DOM kills are counted too.
const AD_HOSTS = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'popads.net', 'popcash.net', 'propellerads.com', 'exoclick.com', 'juicyads.com', 'adsterra.com', 'hilltopads.net', 'trafficjunky.net', 'adnxs.com', 'adsrvr.org', 'criteo.com', 'taboola.com', 'outbrain.com', 'mgid.com', 'revcontent.com', '1xbet.com', '1xbet.eg', 'melbet.com', 'mostbet.com', 'linebet.com', 'betwinner.com', 'parimatch.com', '888starz.com', 'megapari.com', '1win.com', 'ggbet.com', 'pin-up.com', 'stake.com', 'bet365.com', 'scarab-adtest.invalid'];
const BETTING_RE = /(^|\.)(1xbet|1x-bet|melbet|linebet|mostbet|betwinner|parimatch|888starz|megapari|1win|ggbet|pin-?up|bet365|stake|22bet|20bet|betway|roobet|bc\.game)[a-z0-9-]*\./i;
function isAdHost(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return BETTING_RE.test(h) || AD_HOSTS.some(a => h === a || h.endsWith('.' + a));
  } catch (e) { return false; }
}

const GUARD_SCRIPT = `(function(){
  if(window.__scarabGuard) return; window.__scarabGuard=true;
  var BET=/(1x-?bet|melbet|mostbet|linebet|betwinner|parimatch|888starz|megapari|pin-?up|ggbet|1win|bet365|betway|stake\\.com|22bet|roobet)/i;
  var ADSRC=/(1x-?bet|melbet|mostbet|linebet|betwinner|parimatch|888starz|megapari|pin-?up|ggbet|doubleclick|googlesyndication|googleadservices|popads|popcash|propellerads|exoclick|adsterra|hilltopads|trafficjunky|adnxs|scarab-adtest)/i;
  var ADTEXT=/(advertisement|skip ad|sponsored)/i;
  function log(why){ try{console.log('[scarab-adblock] '+why);}catch(e){} }
  function kill(el,why){
    if(!el||el===document.body||el===document.documentElement) return false;
    try{
      el.querySelectorAll&&el.querySelectorAll('video').forEach(function(v){try{v.pause();v.muted=true;v.removeAttribute('src');v.load&&v.load();}catch(e){}});
      if(el.tagName==='VIDEO'){try{el.pause();el.muted=true;}catch(e){}}
      el.style.setProperty('display','none','important');
      el.style.setProperty('pointer-events','none','important');
      if(el.parentNode) el.parentNode.removeChild(el);
      log(why); return true;
    }catch(e){ return false; }
  }
  function mainVideo(){
    var vs=[].slice.call(document.querySelectorAll('video')).filter(function(v){return !ADSRC.test((v.currentSrc||'')+' '+(v.src||''));});
    if(!vs.length) return null;
    vs.sort(function(a,b){
      var score=function(v){var r=v.getBoundingClientRect();return r.width*r.height+((v.duration&&v.duration>300)?1e9:0)+(v.controls?1e8:0);};
      return score(b)-score(a);
    });
    return vs[0];
  }
  function covers(el,frac){
    var r=el.getBoundingClientRect();
    return r.width>=innerWidth*frac && r.height>=innerHeight*(frac-0.15) && r.width>200 && r.height>150;
  }
  function isHijackLayer(el){
    if(!el||el===document.body||el===document.documentElement) return false;
    if(!/^(DIV|A|SPAN|SECTION|INS)$/.test(el.tagName)) return false;
    var cs=getComputedStyle(el);
    if(cs.position!=='fixed'&&cs.position!=='absolute') return false;
    if(!covers(el,0.85)) return false;
    if(el.querySelector('video,canvas,iframe,button,input,select,textarea')) return false;
    var text=(el.textContent||'').trim();
    if(text.length>3) return false;
    var bg=cs.backgroundColor||'';
    var transparent=bg==='transparent'||/rgba\\(\\s*0\\s*,\\s*0\\s*,\\s*0\\s*,\\s*0(\\.0+)?\\s*\\)/.test(bg)||parseFloat(cs.opacity)<0.1;
    var img=el.querySelector('img');
    return transparent||!!img; // invisible trap, or a full-screen banner image
  }
  function overlayAncestor(el){
    var n=el;
    for(var i=0;i<5&&n&&n!==document.body;i++){
      var cs=getComputedStyle(n);
      if((cs.position==='fixed'||cs.position==='absolute')&&covers(n,0.6)) return n;
      n=n.parentElement;
    }
    return null;
  }
  function scan(){
    var main=mainVideo();
    // 1) Ad-src elements (links, banners, iframes, ad videos)
    document.querySelectorAll('a,img,iframe,ins,embed,object,video,source').forEach(function(el){
      var s=(el.href||'')+' '+(el.src||'')+' '+(el.currentSrc||'')+' '+(el.data||'')+' '+(el.alt||'')+' '+(el.title||'');
      if(ADSRC.test(s)&&el!==main) kill(el.closest&&el.closest('a')&&el.tagName!=='A'?el.closest('a'):el,'ad element '+el.tagName);
    });
    // 2) Betting-branded containers (class/id), never a container of the episode
    document.querySelectorAll('[class],[id]').forEach(function(el){
      var s=(typeof el.className==='string'?el.className:'')+' '+(el.id||'');
      if(BET.test(s)&&!(main&&el.contains(main))) kill(el,'betting-branded element');
    });
    // 3) Ad videos: branded/ad-text overlay, or a second full-screen video on top
    document.querySelectorAll('video').forEach(function(v){
      if(v===main) return;
      var ov=overlayAncestor(v);
      var ctx=ov||v.parentElement;
      var text=ctx?(ctx.textContent||''):'';
      if(BET.test(text)||ADTEXT.test(text)||(ov&&main)) kill(ov||v,'ad video overlay');
    });
    // 4) Overlay containers carrying betting text over the player
    document.querySelectorAll('div,section,aside').forEach(function(el){
      if(main&&el.contains(main)) return;
      var cs=getComputedStyle(el);
      if(cs.position!=='fixed') return;
      if(!covers(el,0.6)) return;
      var text=(el.textContent||'').slice(0,500);
      if(BET.test(text)||ADTEXT.test(text)) kill(el,'betting overlay container');
    });
    // 5) Transparent click-hijack layers
    document.querySelectorAll('div,a,span,section,ins').forEach(function(el){
      if(isHijackLayer(el)) kill(el,'click-hijack layer');
    });
    // Keep the real player in view (existing behaviour)
    var target=main||document.querySelector('iframe[src*="embed" i],iframe[src*="player" i],.player,#player,[class*="video-player" i]');
    if(target&&!window.__scarabFocused){
      var r=target.getBoundingClientRect();
      if(r.width>200&&r.height>100){ window.__scarabFocused=true;
        target.scrollIntoView({block:'center'});
        if(main){ main.style.setProperty('width','100%','important'); main.style.setProperty('height','auto','important'); main.style.setProperty('background','#000','important'); }
      }
    }
  }
  // Popups/popunders from the episode page: never legitimate here.
  window.open=function(){ log('window.open popup blocked'); return null; };
  // First-click trap / ad-link interception, before the page sees the click.
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a');
    if(a&&ADSRC.test(a.href||'')){ e.preventDefault(); e.stopPropagation(); kill(a,'ad link click'); return; }
    var n=e.target;
    for(var i=0;i<4&&n;i++){ if(isHijackLayer(n)){ e.preventDefault(); e.stopPropagation(); kill(n,'click-hijack layer (click)'); return; } n=n.parentElement; }
  },true);
  document.addEventListener('play',function(e){
    var v=e.target; if(!v||v.tagName!=='VIDEO') return;
    if(ADSRC.test((v.currentSrc||'')+' '+(v.src||''))){ try{v.pause();v.muted=true;}catch(err){} kill(overlayAncestor(v)||v,'ad video play'); }
  },true);
  // Idle auto-hide: mouse over a webview never reaches the host page, so the
  // guest reports activity itself. Idle while a video plays -> hide cursor
  // here and tell the host (via console) to fade its transport bar.
  var idleTimer=null,lastLog=0;
  function activity(){
    document.documentElement.style.cursor='';
    var now=Date.now();
    if(now-lastLog>400){ lastLog=now; try{console.log('[scarab-mouse]');}catch(e){} }
    clearTimeout(idleTimer);
    idleTimer=setTimeout(function(){
      var playing=[].some.call(document.querySelectorAll('video'),function(v){return !v.paused&&!v.ended;});
      if(playing){ document.documentElement.style.cursor='none';
        try{console.log('[scarab-idle]');}catch(e){} }
    },2500);
  }
  document.addEventListener('mousemove',activity,true);
  document.addEventListener('touchstart',activity,true);
  scan();
  setInterval(scan,700);
  try{ new MutationObserver(function(){scan();}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href','src','style','class']}); }catch(e){}
})()`;

module.exports = { AD_HOSTS, BETTING_RE, isAdHost, GUARD_SCRIPT };
