/* Scarab Player features layer v1.6.1 — library, profiles, stats, remote, etc. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const KEY="halqat-features-v1";
let DB;
try{DB=JSON.parse(localStorage.getItem(KEY))||null}catch(e){}
const DEFAULT_SETTINGS=()=>({theme:"dark",lang:"en",skipIntro:85,credits:30,sleepMin:0,marathon:true,dataSaver:false,notifyNew:true,kidsPass:"",tmdbKey:"",gistToken:"",gistId:""});
const newProfile=(avatar,color)=>({library:[],stats:{seconds:0,bySeries:{},days:{}},settings:DEFAULT_SETTINGS(),avatar:avatar||"",color:color||"#d4af37"});
let needsProfile=false, renamePrompt=false;
// Migration: older builds shipped a pre-made default profile. A fresh public
// install must never find someone else's name in it, so an untouched default
// profile is replaced by the create-your-profile flow. If that profile holds
// real data we keep every byte and only offer a rename (never wipe silently).
const LEGACY_DEFAULT="\u0623\u062d\u0645\u062f"; // pre-1.5.0 default profile name (migration check only)
if(DB&&DB.profiles&&Object.keys(DB.profiles).length===1&&DB.profiles[LEGACY_DEFAULT]){
 const lp=DB.profiles[LEGACY_DEFAULT], ls=lp.settings||{};
 const untouched=!(lp.library||[]).length&&!((lp.stats||{}).seconds)&&
 !(DB.quotes||[]).length&&!(DB.clips||[]).length&&
 !Object.keys(DB.markers||{}).length&&!Object.keys(DB.recaps||{}).length&&
 !ls.kidsPass&&!ls.tmdbKey&&!ls.gistToken&&!ls.gistId;
 if(untouched){DB=null}
 else if(!DB.profilePromptDone){renamePrompt=true}
}
if(!DB||!DB.profiles||!Object.keys(DB.profiles).length){
 // Temporary in-memory profile so the UI can render behind the welcome
 // card; it is only saved once the user creates (or skips) their profile.
 DB={current:"Viewer",profiles:{"Viewer":newProfile()},quotes:[],clips:[],markers:{},recaps:{},subs:{}};
 needsProfile=true;
}
if(!DB.profiles[DB.current])DB.current=Object.keys(DB.profiles)[0];
DB.quotes=DB.quotes||[];DB.clips=DB.clips||[];DB.markers=DB.markers||{};DB.recaps=DB.recaps||{};DB.subs=DB.subs||{};
const P=()=>DB.profiles[DB.current];
const S=()=>P().settings;
document.documentElement.lang="en";document.documentElement.dir="ltr";
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(DB))}catch(e){}};
let currentSeriesId=null, sleepTimer=null, cinemaTimer=null, subsCues=[], watchTick=null, lastTick=Date.now();

/* ---------- styles + panel ---------- */
const css=document.createElement("style");
css.textContent=`
#feat{margin:0}
.feat-card{background:var(--panel,#14110b);border:1px solid var(--line,#4a3a1a);border-radius:18px;padding:18px;box-shadow:0 14px 36px rgba(0,0,0,.35)}
.feat-card h3{font-family:Georgia,"Times New Roman",serif;font-size:20px;margin:14px 0 10px;color:var(--text,#f5ead2)}
.feat-card h3:first-child{margin-top:2px}
#featTabs{display:none}
.feat-row{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin:9px 0}
.fbtn{background:var(--panel2,#1c1710);color:var(--text,#f5ead2);border:1px solid var(--line,#4a3a1a);border-radius:10px;padding:9px 14px;cursor:pointer;font-weight:650;font-size:14px}
.fbtn:hover{border-color:#d4af37;color:#e8c96a}
.fbtn.on{background:linear-gradient(180deg,#e8c96a,#b8912a);color:#171106;border-color:#8a6d1f}
.finput{background:var(--bg2,#0d0b08);color:var(--text,#f5ead2);border:1px solid var(--line,#4a3a1a);border-radius:10px;padding:9px 11px;font-size:14px}
.finput::placeholder{color:var(--faint,#8a764f)}
#profileSlot{display:inline-flex;gap:7px;align-items:center}
#profileSlot .finput{max-width:132px;padding:8px 9px}
#profileSlot .fbtn{padding:8px 11px}
.poster-row{display:flex;gap:14px;overflow-x:auto;padding:6px 2px 12px;scrollbar-width:thin;scrollbar-color:#4a3a1a transparent}
.poster{flex:0 0 198px;width:198px;cursor:pointer;text-align:left;background:var(--bg2,#0d0b08);border:1px solid var(--line,#4a3a1a);border-radius:15px;overflow:hidden;transition:border-color .15s,transform .15s}
.poster:hover{border-color:#d4af37;transform:translateY(-2px)}
.poster .poster-art{position:relative}
.poster img{width:100%;height:148px;object-fit:cover;display:block;background:radial-gradient(ellipse at 50% 35%,rgba(212,175,55,.35),#171106 78%)}
.poster .ep-badge{position:absolute;top:9px;left:9px;background:rgba(0,0,0,.62);border:1px solid rgba(212,175,55,.65);color:#e8c96a;font-size:11px;font-weight:800;border-radius:7px;padding:2px 8px}
.poster .poster-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .15s;background:rgba(0,0,0,.28)}
.poster:hover .poster-play{opacity:1}
.poster .poster-play span{width:52px;height:52px;border-radius:50%;border:2px solid #d4af37;background:rgba(0,0,0,.5);color:#e8c96a;display:flex;align-items:center;justify-content:center;font-size:19px}
.poster .poster-body{padding:11px 13px 13px}
.poster .poster-title{font-family:Georgia,"Times New Roman",serif;font-size:16.5px;font-weight:700;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.poster .poster-meta{color:var(--muted,#c9b489);font-size:12.5px;margin-top:4px;display:flex;justify-content:space-between;gap:8px}
.poster .poster-meta .stars{color:#d4af37}
.poster .poster-bar{height:4px;border-radius:99px;background:#2e2412;margin-top:10px;overflow:hidden}
.poster .poster-fill{height:100%;background:linear-gradient(90deg,#a9821f,#e8c96a)}
.lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:14px}
.lib-item{border:1px solid var(--line,#4a3a1a);border-radius:15px;padding:12px;background:var(--bg2,#0d0b08)}
.lib-item:hover{border-color:#d4af37}
.lib-item img{width:100%;height:150px;object-fit:cover;border-radius:11px;background:radial-gradient(ellipse at 50% 35%,rgba(212,175,55,.35),#171106 78%);display:block}
.lib-item .lib-title{font-family:Georgia,"Times New Roman",serif;font-size:17px;font-weight:700;margin:9px 0 2px}
.empty-state{text-align:center;padding:30px 18px;border:1px dashed var(--line,#4a3a1a);border-radius:15px;color:var(--muted,#c9b489)}
.empty-state .es-ico{font-size:38px;color:#d4af37}
.empty-state h4{font-family:Georgia,serif;color:var(--text,#f5ead2);font-size:19px;margin:8px 0 5px}
.empty-state p{margin:0 auto 14px;max-width:460px;line-height:1.65;font-size:14px}
body.cinema .rail,body.cinema .topbar,body.cinema aside.side,body.cinema .hint,body.cinema #feat,body.cinema .upnext,body.cinema .library-head{opacity:0;pointer-events:none;transition:opacity .4s}
body.cinema.show-ui .rail,body.cinema.show-ui .topbar,body.cinema.show-ui aside.side,body.cinema.show-ui .hint,body.cinema.show-ui #feat,body.cinema.show-ui .upnext,body.cinema.show-ui .library-head{opacity:1;pointer-events:auto}
body.audio-only #screen video,body.audio-only #screen iframe{visibility:hidden}
#subOverlay{position:absolute;left:0;right:0;bottom:64px;text-align:center;font-size:24px;font-weight:800;color:#fff;text-shadow:0 2px 8px #000;pointer-events:none;z-index:5;padding:0 30px}
#nextOverlay{position:absolute;right:18px;bottom:84px;z-index:6;background:rgba(13,11,8,.94);border:1px solid #d4af37;border-radius:14px;padding:14px;color:#f5ead2;display:none}
#stage{position:relative}
small.dim{color:var(--muted,#c9b489)}
.profile-modal{position:fixed;inset:0;z-index:100;background:rgba(4,3,2,.82);display:flex;align-items:center;justify-content:center;padding:20px}
.profile-card{width:min(480px,100%);background:linear-gradient(180deg,#1c1710,#0d0b08);border:1px solid #d4af37;border-radius:22px;padding:30px 30px 24px;text-align:center;box-shadow:0 30px 80px rgba(0,0,0,.7);color:#f5ead2}
.profile-card .pc-glyphs{color:rgba(212,175,55,.55);letter-spacing:.45em;font-size:15px}
.profile-card h2{font-family:Georgia,"Times New Roman",serif;font-size:29px;margin:10px 0 6px}
.profile-card p{color:#c9b489;line-height:1.65;font-size:14.5px;margin:0 0 18px}
.profile-card input[type=text]{width:100%;background:#0d0b08;border:1px solid #4a3a1a;border-radius:12px;color:#f5ead2;padding:13px 15px;font-size:16px;text-align:center;outline:none}
.profile-card input[type=text]:focus{border-color:#d4af37}
.avatar-row{display:flex;gap:9px;justify-content:center;flex-wrap:wrap;margin:16px 0 4px}
.avatar-opt{width:52px;height:52px;border-radius:50%;border:2px solid #4a3a1a;background:#241b0d;font-size:25px;display:flex;align-items:center;justify-content:center;cursor:pointer}
.avatar-opt.on{border-color:#d4af37;box-shadow:0 0 0 4px rgba(212,175,55,.18)}
.color-row{display:flex;gap:10px;justify-content:center;margin:14px 0 20px}
.color-opt{width:30px;height:30px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
.color-opt.on{border-color:#f5ead2;box-shadow:0 0 0 3px rgba(212,175,55,.35)}
.profile-card .pc-actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.profile-card .pc-note{font-size:12.5px;color:#8a764f;margin-top:15px}

/* mockup library cards */
#feat[data-tab="home"] .feat-card{background:transparent;border:0;box-shadow:none;padding:0}
.poster-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:15px;overflow:visible;padding:2px 0 6px}
.poster{flex:none;width:auto;border-radius:14px;background:linear-gradient(180deg,#14110b,#0d0b08)}
.poster .poster-art{height:132px;overflow:hidden;background:radial-gradient(ellipse 95% 95% at 72% 16%,rgba(246,200,106,.9) 0%,rgba(146,94,32,.55) 44%,rgba(20,13,5,1) 80%)}
.poster .poster-art svg{position:absolute;inset:0;width:100%;height:100%}
.poster img{position:absolute;inset:0;width:100%;height:100%}
.poster .ep-badge{top:9px;left:9px;letter-spacing:.1em}
.poster .poster-plus{position:absolute;top:8px;right:8px;width:30px;height:30px;border-radius:8px;border:1px solid rgba(212,175,55,.65);background:rgba(0,0,0,.55);color:#e8c96a;font-size:17px;display:flex;align-items:center;justify-content:center;z-index:2}
.poster .poster-plus:hover{background:rgba(212,175,55,.35);color:#fff}
.poster .poster-epbr{position:absolute;right:9px;bottom:8px;background:rgba(0,0,0,.6);border-radius:6px;padding:2px 8px;font-size:11px;font-weight:800;letter-spacing:.08em;color:#f3dc9a}
.poster .poster-body{padding:11px 14px 13px}
.poster .poster-title{font-size:17px}
.poster .poster-meta{font-size:12.5px;align-items:center}
.poster .poster-bar{margin-top:11px}
.poster .poster-watched{display:flex;align-items:center;gap:10px;margin-top:9px}
.poster .poster-watched .poster-bar{flex:1;margin-top:0}
.poster .poster-watched span{color:var(--muted,#c9b489);font-size:12px;white-space:nowrap}
body.cinema .app-header,body.cinema .status-bar,body.cinema .upnext-panel,body.cinema .library-section,body.cinema .below-grid{opacity:0;pointer-events:none;transition:opacity .4s}
body.cinema.show-ui .app-header,body.cinema.show-ui .status-bar,body.cinema.show-ui .upnext-panel,body.cinema.show-ui .library-section,body.cinema.show-ui .below-grid{opacity:1;pointer-events:auto}
`;
document.head.appendChild(css);

const panel=document.createElement("div");panel.id="feat";
panel.innerHTML=`
<div class="feat-card">
 <div class="feat-row" id="featTabs">
 ${[["home","Continue Watching"],["library","Library"],["lists","My Lists"],["stats","Statistics"],["tools","Tools"],["settings","Settings"]].map(([k,t])=>`<button class="fbtn" data-tab="${k}">${t}</button>`).join("")}
 <span style="margin-inline-start:auto"></span>
 <select id="profileSel" class="finput"></select>
 <button class="fbtn" id="addProfile">+ Profile</button>
 </div>
 <div id="featBody"></div>
</div>`;
const mount=document.getElementById("featMount");
if(mount)mount.appendChild(panel);
else{const wrap=document.querySelector(".wrap");wrap.parentNode.insertBefore(panel,wrap)}
// Profile controls live in the top bar (mockup layout); tab buttons stay in
// the DOM as the switching mechanism for the sidebar nav but are not shown.
const profileSlot=document.getElementById("profileSlot");
if(profileSlot){profileSlot.appendChild($("profileSel"));profileSlot.appendChild($("addProfile"));
 const rb=document.getElementById("remoteHeaderBtn"),ub=document.getElementById("updateBtn");
 if(rb)profileSlot.appendChild(rb);if(ub)profileSlot.appendChild(ub);
 $("addProfile").textContent="+";$("addProfile").title="Add a profile";}

const stage=$("stage");
const subOv=document.createElement("div");subOv.id="subOverlay";stage.appendChild(subOv);
const nextOv=document.createElement("div");nextOv.id="nextOverlay";
nextOv.innerHTML=`<div style="margin-bottom:8px;font-family:Georgia,serif;font-size:17px">Next episode is ready</div><button class="fbtn on" id="nextNowBtn">▶ Play it now</button> <button class="fbtn" id="nextHideBtn">Wait</button>`;
stage.appendChild(nextOv);
$("nextNowBtn").onclick=()=>{nextOv.style.display="none";$("nextBtn").click();};
$("nextHideBtn").onclick=()=>nextOv.style.display="none";

/* ---------- helpers ---------- */
const video=()=>document.querySelector("#screen video");
const curTitle=()=>($("nowTitle")||{}).textContent||"";
function playerState(){try{return JSON.parse(localStorage.getItem("episode-player-v1"))||{}}catch(e){return{}}}
function curItem(){const st=playerState();return (st.items||[])[st.index]||null}
function fmtT(sec){sec=Math.max(0,Math.floor(sec||0));return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")}
function notify(t,b){if(window.halqat)halqat.notify(t,b);else if(Notification&&Notification.permission==="granted")new Notification(t,{body:b})}
function playSeries(s){
 currentSeriesId=s.id;s.updated=Date.now();save();
 let text=s.episodes||"";
 if(S().dataSaver){ // prefer last server on each line
 text=text.split("\n").map(l=>{const parts=l.split("|").map(x=>x.trim());const urls=parts.filter(x=>/^(https?|file):/.test(x));const title=parts.find(x=>!/^(https?|file):/.test(x));return urls.length?(title?title+" | ":"")+urls[urls.length-1]:l}).join("\n");
 }
 const recap=DB.recaps[s.id];
 if(recap&&confirm(" Previously on:\n"+recap+"\n\nPlay the episodes?")===false)return;
 $("links").value=text;$("loadBtn").click();
 renderBody(curTab);
}
function seriesById(id){return P().library.find(s=>s.id===id)}

/* ---------- tabs ---------- */
let curTab="home";
let homeFilter="all";
function posterArtSvg(i){
 const pyr=[[38,118,118,42,198,118],[70,118,150,30,236,118],[18,118,92,58,168,118],[96,118,168,48,240,118],[52,118,128,36,206,118]][i%5];
 return `<svg viewBox="0 0 260 142" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><circle cx="202" cy="38" r="30" fill="rgba(255,226,160,.55)"/><circle cx="202" cy="38" r="15" fill="rgba(255,238,190,.85)"/><polygon points="${pyr[0]},${pyr[1]} ${pyr[2]},${pyr[3]} ${pyr[4]},${pyr[5]}" fill="rgba(58,38,16,.88)"/><polygon points="${pyr[2]},${pyr[3]} ${pyr[4]},${pyr[5]} ${pyr[2]},${pyr[5]}" fill="rgba(24,15,6,.9)"/><rect y="116" width="260" height="26" fill="rgba(12,8,3,.92)"/><text x="18" y="34" font-size="15" fill="rgba(232,201,106,.65)">𓂀</text><text x="18" y="58" font-size="15" fill="rgba(232,201,106,.45)">𓋹</text><text x="18" y="82" font-size="15" fill="rgba(232,201,106,.35)">𓆣</text></svg>`;
}
document.querySelectorAll("#featTabs [data-tab]").forEach(b=>b.onclick=()=>{curTab=b.dataset.tab;renderBody(curTab)});
function renderProfiles(){
 const sel=$("profileSel");sel.innerHTML=Object.keys(DB.profiles).map(n=>`<option ${n===DB.current?"selected":""}>${esc(n)}</option>`).join("");
}
$("profileSel").onchange=e=>{DB.current=e.target.value;save();renderBody(curTab);syncChrome()};
$("addProfile").onclick=()=>showProfileModal("add");

function renderBody(tab){
 const featEl=document.getElementById("feat");if(featEl)featEl.dataset.tab=tab;
 document.querySelectorAll("#featTabs [data-tab]").forEach(b=>b.classList.toggle("on",b.dataset.tab===tab));
 const body=$("featBody");const lib=P().library.filter(s=>!DB.kidsMode||s.kids);
 if(tab==="home"){
 const all=[...lib];
 let cont=[...all].sort((a,b)=>(b.updated||0)-(a.updated||0));
 if(homeFilter==="documentaries")cont=cont.filter(x=>/document/i.test(x.genre||""));
 else if(homeFilter==="season1")cont=cont.filter(x=>/season\s*1|s1\b/i.test((x.genre||"")+" "+x.name));
 else if(homeFilter==="most")cont=[...all].sort((a,b)=>(((P().stats.bySeries||{})[b.name]||0)-((P().stats.bySeries||{})[a.name]||0)));
 else if(homeFilter==="newest")cont=[...all].sort((a,b)=>(b.updated||0)-(a.updated||0));
 const recs=recommend();
 const card=(s,idx)=>{
 const eps=(s.episodes||"").split("\n").filter(Boolean).length;
 const watchedSec=(P().stats.bySeries||{})[s.name]||0;
 const pct=eps?Math.min(100,Math.round(watchedSec/(eps*2700)*100)):0;
 const hue=[0,-14,10,-26,18][idx%5];
 return `<div class="poster" data-play="${s.id}" title="Play ${esc(s.name)}">
 <div class="poster-art" style="filter:hue-rotate(${hue}deg)">${posterArtSvg(idx)}${s.poster?`<img src="${esc(s.poster)}" alt="" onerror="this.remove()">`:""}
 ${eps?`<span class="ep-badge">EP ${eps}</span>`:""}
 <button type="button" class="poster-plus" data-bookmark="${s.id}" title="Add to Bookmarks (Want to Watch)" aria-label="Add ${esc(s.name)} to Bookmarks">+</button>
 ${eps?`<span class="poster-epbr">EP ${eps}</span>`:""}
 <span class="poster-play"><span>▶</span></span></div>
 <div class="poster-body"><div class="poster-title">${esc(s.name)}</div>
 <div class="poster-meta"><span>${esc(s.genre||"Series")}${eps?" · "+eps+" episodes":""}</span></div>
 <div class="poster-watched"><div class="poster-bar"><div class="poster-fill" style="width:${pct}%"></div></div><span>${pct}% watched</span></div>
 </div></div>`};
 body.innerHTML=(cont.length?
 `<div class="poster-row">${cont.map(card).join("")}</div>`:
 (all.length?`<div class="empty-state"><div class="es-ico">𓆣</div><h4>Nothing matches this filter</h4>
 <p>No series in your library matches yet. Try All, or tag a series genre (for example Documentary or Season 1) in My Library.</p></div>`
 :`<div class="empty-state"><div class="es-ico">𓆣</div><h4>Your library is empty</h4>
 <p>Paste episode links in the queue panel, play them back to back, then save the queue as a series — it will appear here with its poster.</p>
 <button class="fbtn on" id="emptyAddBtn">＋ Add your first series</button></div>`))
 +`<h3> Recommended for you</h3>`+(recs.length?
 `<div class="poster-row">${recs.map(card).join("")}</div>`:
 `<small class="dim">Rate your series with stars and we will recommend from those.</small>`);
 const ea=$("emptyAddBtn");if(ea)ea.onclick=()=>switchTab("library");
 body.querySelectorAll("[data-bookmark]").forEach(el=>el.onclick=e=>{
 e.stopPropagation();const x=seriesById(el.dataset.bookmark);
 if(x){x.list="want";save();el.textContent="✓";el.title="In Bookmarks (Want to Watch)";syncChrome()}});
 }
 else if(tab==="library"){
 body.innerHTML=`
 <div class="feat-row">
 <input class="finput" id="libSearch" placeholder=" Search your library" style="flex:1">
 <input class="finput" id="newName" placeholder="Series name">
 <input class="finput" id="newPoster" placeholder="Poster link (optional)" style="direction:ltr">
 <input class="finput" id="newGenre" placeholder="Genre (drama, horror...)">
 <button class="fbtn on" id="addSeries">+ Add current queue as a series</button>
 <button class="fbtn" id="metaBtn"> Fetch poster / overview</button>
 </div>
 <small class="dim">“Add current queue as a series” saves the episode links currently in the queue box as a series in ${esc(DB.current)}'s library.</small>
 <div class="lib-grid" id="libGrid" style="margin-top:10px"></div>`;
 const draw=q=>{
 $("libGrid").innerHTML=lib.filter(s=>!q||s.name.includes(q)||(s.genre||"").includes(q)).map(s=>`
 <div class="lib-item"><img src="${esc(s.poster||"")}" onerror="this.style.opacity=.25">
 <div class="lib-title">${esc(s.name)} <small class="dim" style="font-family:inherit;font-size:12.5px">${esc(s.genre||"")}</small></div>
 <div>${[1,2,3,4,5].map(n=>`<span data-star="${s.id}:${n}" style="cursor:pointer;font-size:18px;color:${n<=(s.stars||0)?"#f59e0b":"#475569"}">★</span>`).join("")}</div>
 <div class="feat-row">
 <button class="fbtn on" data-play="${s.id}">▶ Play</button>
 <select class="finput" data-list="${s.id}">
 ${[["","No list"],["want","Want to Watch"],["fav","Favorites"],["done","Finished"]].map(([v,t])=>`<option value="${v}" ${s.list===v?"selected":""}>${t}</option>`).join("")}
 </select>
 <label><input type="checkbox" data-kids="${s.id}" ${s.kids?"checked":""}> Kids</label>
 <button class="fbtn" data-del="${s.id}"></button>
 </div>
 <div class="feat-row">
 <label><small class="dim">Skip intro (sec)</small> <input class="finput" type="number" style="width:70px" data-skip="${s.id}" value="${s.skipIntro??S().skipIntro}"></label>
 <label><small class="dim">Skip credits (sec before end)</small> <input class="finput" type="number" style="width:70px" data-credits="${s.id}" value="${s.credits??S().credits}"></label>
 </div>
 <div class="feat-row"><button class="fbtn" data-recap="${s.id}"> Recap</button>
 <button class="fbtn" data-remind="${s.id}">⏰ Weekly reminder</button>
 <small class="dim">${s.remindDay!=null?["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][s.remindDay]:""}</small></div>
 ${s.overview?`<small class="dim">${esc(s.overview)}</small>`:""}
 </div>`).join("")||'<small class="dim">Your library is empty.</small>';
 bindLib();
 };
 draw("");
 $("libSearch").oninput=e=>draw(e.target.value.trim());
 $("addSeries").onclick=()=>{
 const name=$("newName").value.trim()||prompt("Series name?");if(!name)return;
 P().library.push({id:"s"+Date.now(),name,poster:$("newPoster").value.trim(),genre:$("newGenre").value.trim(),
 episodes:$("links").value,stars:0,list:"",kids:false,updated:Date.now()});
 save();renderBody("library");
 };
 $("metaBtn").onclick=async()=>{
 const name=$("newName").value.trim();if(!name){alert("Enter the series name first");return}
 try{
 let poster="",overview="";
 if(S().tmdbKey){
 const r=await fetch("https://api.themoviedb.org/3/search/tv?api_key="+encodeURIComponent(S().tmdbKey)+"&query="+encodeURIComponent(name));
 const d=await r.json();const hit=(d.results||[])[0];
 if(hit){poster=hit.poster_path?"https://image.tmdb.org/t/p/w500"+hit.poster_path:"";overview=hit.overview||""}
 }else{
 const r=await fetch("https://api.tvmaze.com/singlesearch/shows?q="+encodeURIComponent(name));
 const d=await r.json();poster=(d.image&&(d.image.original||d.image.medium))||"";
 overview=(d.summary||"").replace(/<[^>]+>/g,"");
 }
 if(poster)$("newPoster").value=poster;
 alert(overview?("Overview: "+overview.slice(0,400)):"No data found — try the English title, or add a TMDB key in Settings.");
 if(overview){const s=P().library.find(x=>x.name===name);if(s){s.overview=overview;s.poster=poster||s.poster;save()}}
 }catch(e){alert("Could not fetch that data right now (connection?)")}
 };
 }
 else if(tab==="lists"){
 body.innerHTML=["want","fav","done"].map(k=>`<h3>${{want:" Want to Watch",fav:"❤️ Favorites",done:"✅ Finished"}[k]}</h3>
 <div id="list-${k}">${lib.filter(s=>s.list===k).map(s=>`<div class="feat-row" draggable="true" data-drag="${s.id}" style="border:1px solid var(--line,#263244);border-radius:10px;padding:8px">
 <span>⠿</span><b>${esc(s.name)}</b><button class="fbtn on" data-play="${s.id}">▶</button></div>`).join("")||'<small class="dim">Empty</small>'}</div>`).join("")
 +'<small class="dim">Drag items to reorder them manually.</small>';
 body.querySelectorAll("[data-drag]").forEach(el=>{
 el.ondragstart=e=>e.dataTransfer.setData("text",el.dataset.drag);
 el.ondragover=e=>e.preventDefault();
 el.ondrop=e=>{e.preventDefault();const from=e.dataTransfer.getData("text");const arr=P().library;
 const i=arr.findIndex(s=>s.id===from),j=arr.findIndex(s=>s.id===el.dataset.drag);
 if(i<0||j<0)return;const [m]=arr.splice(i,1);arr.splice(j,0,m);save();renderBody("lists")};
 });
 }
 else if(tab==="stats"){
 const st=P().stats;const top=Object.entries(st.bySeries).sort((a,b)=>b[1]-a[1])[0];
 let streak=0;const d=new Date();
 while(st.days[d.toISOString().slice(0,10)]){streak++;d.setDate(d.getDate()-1)}
 body.innerHTML=`<div class="feat-row" style="font-size:17px">
 <span>⏱ Hours watched: <b>${(st.seconds/3600).toFixed(1)}</b></span>
 <span> Most-watched series: <b>${esc(top?top[0]:"—")}</b></span>
 <span> Day streak: <b>${streak}</b></span></div>
 <h3> Saved quotes</h3>${DB.quotes.map(q=>`<div>“${esc(q.text)}” <small class="dim">${esc(q.title)} @ ${fmtT(q.time)}</small></div>`).join("")||'<small class="dim">None yet</small>'}
 <h3> Favorite scenes</h3>${DB.clips.map(c=>`<div>${esc(c.title)} <small class="dim">${fmtT(c.start)} ← ${fmtT(c.end)}</small></div>`).join("")||'<small class="dim">None yet</small>'}`;
 }
 else if(tab==="tools"){
 body.innerHTML=`
 <div class="feat-row">
 <button class="fbtn" id="skipIntroBtn">⏩ Skip intro</button>
 <button class="fbtn" id="cinemaBtn"> Cinema mode</button>
 <button class="fbtn" id="audioBtn"> Audio only</button>
 <button class="fbtn" id="shotBtn"> Screenshot</button>
 <button class="fbtn" id="quoteBtn"> Save quote</button>
 <button class="fbtn" id="clipBtn"> Save scene</button>
 <button class="fbtn" id="markerBtn">⚠️ Difficult-scene marker</button>
 <button class="fbtn" id="topBtn"> Always on top</button>
 <button class="fbtn" id="miniBtn"> Mini window</button>
 <button class="fbtn" id="secondBtn"> Second screen</button>
 <button class="fbtn" id="remoteBtn">Phone remote</button>
 <button class="fbtn" id="togetherBtn"> Watch together</button>
 </div>
 <div class="feat-row">
 <label>Playback speed <select class="finput" id="speedSel">${[0.75,1,1.25,1.5,2].map(v=>`<option ${v===1?"selected":""}>${v}</option>`).join("")}</select></label>
 <label>Sleep timer (minutes, 0 = off) <input class="finput" id="sleepInput" type="number" style="width:80px" value="${S().sleepMin||0}"></label>
 <button class="fbtn" id="sleepBtn"> Set</button>
 <label><input type="checkbox" id="marathonChk" ${S().marathon?"checked":""}> Marathon (10-second countdown between episodes)</label>
 <label><input type="checkbox" id="dataSaverChk" ${S().dataSaver?"checked":""}> Data saver (prefer last server)</label>
 </div>
 <div class="feat-row">
 <button class="fbtn" id="localBtn"> Add video files</button> <button class="fbtn" id="folderBtn"> Add folder (movies + SRT)</button> <span class="dim" style="font-size:12.5px">Tip: drag &amp; drop a film onto the player; drop .srt/.vtt onto the playing film to attach subtitles. MKV/AVI play only if their codecs are supported (H.264/AAC safest).</span>
 <input type="file" id="localFiles" accept="video/*" multiple hidden>
 <button class="fbtn" id="srtBtn"> Subtitles .srt</button>
 <input type="file" id="srtFile" accept=".srt" hidden>
 <input class="finput" id="dlgSearch" placeholder=" Search dialogue / notes" style="flex:1">
 <button class="fbtn" id="dlgBtn">Search</button>
 </div>
 <div class="feat-row">
 <label>Rate the current episode ${[1,2,3,4,5].map(n=>`<span data-eprate="${n}" style="cursor:pointer;font-size:18px;color:#475569">★</span>`).join("")}</label>
 <input class="finput" id="epNote" placeholder="Note on this episode" style="flex:1">
 <button class="fbtn" id="epNoteBtn">Save</button>
 </div>
 <div id="toolMsg"></div>
 <small class="dim">Shortcuts: Space play/pause, arrow keys seek 10 seconds, N next, P previous, F fullscreen, Ctrl+Shift+Space from anywhere. Full control works for direct and local video files; other sites' embedded frames cannot be controlled from outside by the browser.</small>`;
 bindTools();
 }
 else if(tab==="settings"){
 body.innerHTML=`
 <div class="feat-row"><label>Default skip intro (sec) <input class="finput" id="setSkip" type="number" value="${S().skipIntro}"></label>
 <label>Skip credits (sec) <input class="finput" id="setCredits" type="number" value="${S().credits}"></label>
 <label><input type="checkbox" id="setNotify" ${S().notifyNew?"checked":""}> New-episode notifications</label></div>
 <div class="feat-row"><input class="finput" id="tmdbKey" placeholder="TMDB key (optional)" value="${esc(S().tmdbKey||"")}" style="flex:1;direction:ltr">
 <input class="finput" id="gistToken" placeholder="GitHub Gist token for sync (optional)" value="${esc(S().gistToken||"")}" style="flex:1;direction:ltr">
 <input class="finput" id="gistId" placeholder="Gist ID" value="${esc(S().gistId||"")}" style="direction:ltr"></div>
 <div class="feat-row">
 <button class="fbtn" id="editProfileBtn"> Edit my profile (name / avatar)</button>
 <small class="dim">Profiles, library and progress are saved on this device only. Online sync below is optional and uses your own GitHub Gist token — nothing is sent anywhere by default, and no account or credentials are built in.</small>
 </div>
 <div class="feat-row">
 <button class="fbtn on" id="saveSettings">Save settings</button>
 <button class="fbtn" id="exportBtn">⬇ Export JSON backup</button>
 <button class="fbtn" id="importBtn">⬆ Import</button><input type="file" id="importFile" accept=".json" hidden>
 <button class="fbtn" id="gistUp">☁ Upload Gist sync</button>
 <button class="fbtn" id="gistDown">☁ Download Gist sync</button>
 </div><div id="setMsg"></div>`;
 $("editProfileBtn").onclick=()=>showProfileModal("edit");
 $("saveSettings").onclick=()=>{S().skipIntro=+$("setSkip").value||85;S().credits=+$("setCredits").value||0;
 S().notifyNew=$("setNotify").checked;S().tmdbKey=$("tmdbKey").value.trim();
 S().gistToken=$("gistToken").value.trim();S().gistId=$("gistId").value.trim();save();$("setMsg").textContent="✅ Saved"};
 $("exportBtn").onclick=()=>{
 const blob=new Blob([JSON.stringify({features:DB,player:playerState()},null,2)],{type:"application/json"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="halqat-backup.json";a.click();};
 $("importBtn").onclick=()=>$("importFile").click();
 $("importFile").onchange=async e=>{const f=e.target.files[0];if(!f)return;
 const d=JSON.parse(await f.text());if(d.features){DB=d.features;save();renderProfiles();renderBody("settings");alert("✅ Backup imported")}};
 const gist=async(up)=>{
 if(!S().gistToken){alert("Add a Gist token first");return}
 const headers={Authorization:"Bearer "+S().gistToken,"Content-Type":"application/json"};
 if(up){
 const payload={description:"Scarab Player sync",public:false,files:{"halqat-sync.json":{content:JSON.stringify(DB)}}};
 const r=await fetch(S().gistId?"https://api.github.com/gists/"+S().gistId:"https://api.github.com/gists",
 {method:S().gistId?"PATCH":"POST",headers,body:JSON.stringify(payload)});
 const d=await r.json();if(d.id){S().gistId=d.id;save();$("gistId").value=d.id;alert("✅ Sync uploaded")}
 else alert("Sync failed");
 }else{
 if(!S().gistId){alert("Add a Gist ID");return}
 const r=await fetch("https://api.github.com/gists/"+S().gistId,{headers});
 const d=await r.json();const c=d.files&&d.files["halqat-sync.json"]&&d.files["halqat-sync.json"].content;
 if(c){DB=JSON.parse(c);save();renderProfiles();alert("✅ Sync downloaded")}else alert("Sync file not found");
 }};
 $("gistUp").onclick=()=>gist(true);$("gistDown").onclick=()=>gist(false);
 }
 body.querySelectorAll("[data-play]").forEach(el=>el.onclick=()=>{const s=seriesById(el.dataset.play);if(s)playSeries(s)});
 syncChrome();
}
function bindLib(){
 document.querySelectorAll("[data-star]").forEach(el=>el.onclick=()=>{
 const [id,n]=el.dataset.star.split(":");const s=seriesById(id);if(s){s.stars=+n;save();renderBody("library")}});
 document.querySelectorAll("[data-list]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.list);if(s){s.list=el.value;save()}});
 document.querySelectorAll("[data-kids]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.kids);if(s){s.kids=el.checked;save()}});
 document.querySelectorAll("[data-del]").forEach(el=>el.onclick=()=>{if(confirm("Remove this series from your library?")){
 P().library=P().library.filter(s=>s.id!==el.dataset.del);save();renderBody("library")}});
 document.querySelectorAll("[data-skip]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.skip);if(s){s.skipIntro=+el.value;save()}});
 document.querySelectorAll("[data-credits]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.credits);if(s){s.credits=+el.value;save()}});
 document.querySelectorAll("[data-recap]").forEach(el=>el.onclick=()=>{
 const t=prompt("Recap of the previous episode (shown before playback):",DB.recaps[el.dataset.recap]||"");
 if(t!=null){DB.recaps[el.dataset.recap]=t;save()}});
 document.querySelectorAll("[data-remind]").forEach(el=>el.onclick=()=>{
 const d=prompt("Weekly reminder day (0 = Sunday ... 6 = Saturday)");if(d==null)return;
 const s=seriesById(el.dataset.remind);if(s){s.remindDay=Math.min(6,Math.max(0,+d||0));save();renderBody("library")}});
 document.querySelectorAll("#libGrid [data-play]").forEach(el=>el.onclick=()=>{const s=seriesById(el.dataset.play);if(s)playSeries(s)});
}
function recommend(){
 const lib=P().library;const liked=lib.filter(s=>(s.stars||0)>=4);
 const genres=new Set(liked.map(s=>s.genre).filter(Boolean));
 return lib.filter(s=>!liked.includes(s)&&(genres.has(s.genre)||(s.stars||0)>=3))
 .sort((a,b)=>(b.stars||0)-(a.stars||0)).slice(0,8);
}

/* ---------- tools ---------- */
/* Website episodes: transport drives the guest page's <video> via main
   process (all frames, cross-origin player iframes included). No dead
   buttons: if no guest video exists the dead controls hide (see poll). */
let guestState=null;
function guestCmd(action,arg){
 if(!window.halqat||!halqat.guestVideo)return Promise.resolve({found:false});
 return halqat.guestVideo(action,arg).then(st=>{guestState=st;paintGuestTransport(st);return st;}).catch(()=>({found:false}));
}
function paintGuestTransport(st){
 const pp=document.getElementById("heroPlayPause");
 const transport=document.querySelector(".stage .transport");
 const prog=document.querySelector(".stage .progress-row");
 const dead=!!document.querySelector("#screen webview")&&!(st&&st.found);
 if(transport)transport.classList.toggle("dead",dead);
 if(prog)prog.classList.toggle("dead",dead);
 if(!st||!st.found)return;
 if(pp)pp.innerHTML=st.paused?"&#9654;":"&#10073;&#10073;";
 if(st.duration>0){
  const tc=document.getElementById("heroTimeCur"),td=document.getElementById("heroTimeDur"),pf=document.getElementById("progressFill");
  if(tc)tc.textContent=fmtT(st.time);
  if(td)td.textContent=fmtT(st.duration);
  if(pf)pf.style.width=Math.min(100,st.time/st.duration*100)+"%";
 }
 const hv=document.getElementById("heroVol");
 if(hv&&document.activeElement!==hv)hv.value=Math.round((st.volume||0)*100);
}
function seekBy(sec){const v=video();if(v){v.currentTime=Math.max(0,v.currentTime+sec);return true}
 if(document.querySelector("#screen webview")){guestCmd("seek",sec);return true}return false}
function togglePlay(){const v=video();if(v){v.paused?v.play():v.pause();return true}
 if(document.querySelector("#screen webview")){guestCmd("toggle");return true}return false}
function bindTools(){
 const msg=t=>{$("toolMsg").innerHTML=t};
 $("skipIntroBtn").onclick=()=>{const s=seriesById(currentSeriesId);
 if(!seekBy((s&&s.skipIntro)||S().skipIntro||85))msg("Skipping works with direct and local video files only.")};
 $("cinemaBtn").onclick=()=>{document.body.classList.toggle("cinema");document.body.classList.add("show-ui");
 clearTimeout(cinemaTimer);cinemaTimer=setTimeout(()=>document.body.classList.remove("show-ui"),2500)};
 $("audioBtn").onclick=()=>document.body.classList.toggle("audio-only");
 $("shotBtn").onclick=async()=>{const v=video();if(!v){msg("Screenshots work with direct and local video files only; embedded site frames cannot be captured.");return}
 const c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;
 try{c.getContext("2d").drawImage(v,0,0);const url=c.toDataURL("image/png");
 if(window.halqat)msg(" Saved to: "+await halqat.saveScreenshot(url));
 else{const a=document.createElement("a");a.href=url;a.download="halqat-shot.png";a.click()}
 }catch(e){msg("The source blocks image capture (CORS).")}};
 $("quoteBtn").onclick=()=>{const v=video();const text=subOv.textContent||prompt("Type the quote");
 if(!text)return;DB.quotes.push({text,title:curTitle(),time:v?v.currentTime:0});save();msg(" Quote saved")};
 $("clipBtn").onclick=()=>{const v=video();if(!v){msg("Favorite scenes work with direct/local video files.");return}
 if(!window._clipStart){window._clipStart=v.currentTime;msg(" Scene start "+fmtT(v.currentTime)+" — press again at the end")}
 else{DB.clips.push({title:curTitle(),start:window._clipStart,end:v.currentTime});window._clipStart=null;save();msg(" Scene saved")}};
 $("markerBtn").onclick=()=>{const v=video();if(!v){msg("Markers work with direct/local video files.");return}
 const key=curTitle();(DB.markers[key]=DB.markers[key]||[]).push({time:v.currentTime,label:prompt("Name this difficult scene")||"Difficult scene"});
 save();msg("⚠️ Marker saved at "+fmtT(v.currentTime)+" — you will be offered a skip when you reach it")};
 $("topBtn").onclick=async()=>{if(window.halqat)msg(await halqat.toggleTop()?" Always on top is on":" Always on top is off")};
 $("miniBtn").onclick=()=>{if(window.halqat)halqat.mini()};
 $("secondBtn").onclick=async()=>{if(window.halqat){const r=await halqat.secondScreen();
 msg(r.displays>1?" Opened a display window on your second screen":" You have one screen, so we opened a display window on it")}};
 $("remoteBtn").onclick=async()=>{if(!window.halqat){msg("Scarab Remote works in the desktop app.");return}
 const r=await halqat.remoteStart();
 const trusted=halqat.remoteTrusted?await halqat.remoteTrusted():[];
 msg(`<b>Scarab Remote pairing</b><br>Scan with the Scarab Remote app (same Wi-Fi):<br>
 <img alt="Pairing QR" src="${r.qrDataUrl||""}"><br>
 Or enter PIN: <b dir="ltr" style="font-size:22px;letter-spacing:3px">${esc(r.pin||"")}</b><br>
 <small class="dim" dir="ltr">${esc(r.ip||"")}:${esc(String(r.port||""))}</small>
 <div id="trustedList">${trusted.length?trusted.map(d=>`<div class="feat-row"><span>${esc(d.name)}</span><button class="fbtn" data-revoke="${esc(d.id)}">Revoke</button></div>`).join(""):'<small class="dim">No trusted devices yet. First connection asks for approval here.</small>'}</div>`);
 document.querySelectorAll("[data-revoke]").forEach(b=>b.onclick=async()=>{await halqat.remoteRevoke(b.dataset.revoke);$("remoteBtn").click();});
 };
 $("togetherBtn").onclick=()=>{
 const st=playerState();const code=btoa(unescape(encodeURIComponent(JSON.stringify(
 {title:curTitle(),index:st.index,time:video()?Math.floor(video().currentTime):0,at:Date.now()}))));
 msg(` Watch-together code (send it to a friend to paste here):<br><textarea class="finput" style="width:100%;direction:ltr" rows="2">${code}</textarea>
 <div class="feat-row"><input class="finput" id="joinCode" placeholder="Paste your friend's code" style="flex:1;direction:ltr">
 <button class="fbtn" id="joinBtn">Sync</button></div>
 <small class="dim">Manual code sync: it aligns the episode and time the moment you paste, with no server in between.</small>`);
 $("joinBtn").onclick=()=>{try{const d=JSON.parse(decodeURIComponent(escape(atob($("joinCode").value.trim()))));
 const drift=Math.floor((Date.now()-d.at)/1000);const v=video();
 if(v)v.currentTime=(d.time||0)+drift;msg(" Synced to "+esc(d.title||"")+" at "+fmtT((d.time||0)+drift));
 }catch(e){msg("That code is not valid")}};
 };
 $("speedSel").onchange=e=>{const v=video();if(v)v.playbackRate=+e.target.value;else msg("Playback speed works with direct/local video files.")};
 $("sleepBtn").onclick=()=>{const m=+$("sleepInput").value||0;S().sleepMin=m;save();
 clearTimeout(sleepTimer);
 if(m>0){sleepTimer=setTimeout(()=>{const v=video();if(v)v.pause();notify("Scarab Player","Sleep timer paused playback ")},m*60000);
 msg(" Playback will pause in "+m+" minute(s)")}else msg("Sleep timer is off")};
 $("marathonChk").onchange=e=>{S().marathon=e.target.checked;save()};
 $("dataSaverChk").onchange=e=>{S().dataSaver=e.target.checked;save()};
 $("localBtn").onclick=()=>$("localFiles").click();
 $("localFiles").onchange=e=>{
 const lines=[...e.target.files].map(f=>{
 const p=window.halqat?halqat.getPath(f):"";
 return f.name.replace(/\.[^.]+$/,"")+" | "+(p?"file:///"+p.replace(/\\/g,"/"):URL.createObjectURL(f));
 });
 $("links").value=($("links").value.trim()?$("links").value.trim()+"\n":"")+lines.join("\n");
 msg(" Added "+lines.length+" file(s) to the queue. Press “Play queue”.")};
 $("folderBtn").onclick=async()=>{ if(!window.halqat||!halqat.scanFolder){msg("Folder scan works in the installed desktop app.");return;}
  const r=await halqat.scanFolder(); if(!r)return;
  if(!r.items.length){msg("No video files (mp4/mkv/webm/avi/mov) found in that folder.");return;}
  const lines=r.items.map(it=>it.title.replace(/\|/g,"-")+" | file:///"+it.path.replace(/\\/g,"/"));
  let subCount=0;
  for(const it of r.items){ for(const sp of it.subs){ const txt=await halqat.readTextFile(sp);
    if(txt){ (DB.subFiles=DB.subFiles||{})[it.title]=(DB.subFiles[it.title]||[]).filter(x=>x.name!==sp.split(/[\\/]/).pop());
      DB.subFiles[it.title].push({name:sp.split(/[\\/]/).pop(),text:txt}); subCount++; } } }
  const series={id:"local-"+Date.now(),name:r.name,genre:"Local folder",episodes:lines.join("\n"),updated:Date.now()};
  P().library.unshift(series); save();
  msg(" Added folder “"+esc(r.name)+"” as a series: "+r.items.length+" video(s), "+subCount+" subtitle file(s) matched. Find it in your library, or press Play queue.");
  $("links").value=lines.join("\n"); };
 $("srtBtn").onclick=()=>$("srtFile").click();
 $("srtFile").onchange=async e=>{const f=e.target.files[0];if(!f)return;
 const text=await f.text();subsCues=parseSrt(text);DB.subs[curTitle()]=text;save();
 msg(" Subtitles loaded ("+subsCues.length+" lines)")};
 $("dlgBtn").onclick=()=>{
 const q=$("dlgSearch").value.trim();if(!q)return;const hits=[];
 Object.entries(DB.subs).forEach(([title,text])=>parseSrt(text).forEach(c=>{
 if(c.text.includes(q))hits.push({title,time:c.start,text:c.text})}));
 DB.quotes.filter(x=>x.text.includes(q)).forEach(x=>hits.push(x));
 msg(hits.length?hits.slice(0,20).map(h=>`<div>“${esc(h.text)}” <small class="dim">${esc(h.title)} @ ${fmtT(h.time)}</small>
 <button class="fbtn" data-jump="${h.time}">Jump</button></div>`).join(""):"Nothing found.");
 document.querySelectorAll("[data-jump]").forEach(b=>b.onclick=()=>{const v=video();if(v)v.currentTime=+b.dataset.jump});
 };
 document.querySelectorAll("[data-eprate]").forEach(el=>el.onclick=()=>{
 const s=seriesById(currentSeriesId);if(s){(s.ratings=s.ratings||{})[curTitle()]=+el.dataset.eprate;save()}
 el.style.color="#f59e0b";msg("⭐ Episode rating saved")});
 $("epNoteBtn").onclick=()=>{const s=seriesById(currentSeriesId);
 if(s){(s.notes=s.notes||{})[curTitle()]=$("epNote").value;save();msg(" Note saved")}
 else msg("Play a series from your library first so the note can be saved on it.")};
}
// Drag & drop subtitles + selectable tracks
const subSel=document.createElement("select");subSel.id="subSel";
subSel.style.cssText="position:absolute;top:14px;right:14px;z-index:8;background:rgba(13,11,8,.9);color:#f5ead2;border:1px solid #d4af37;border-radius:9px;padding:7px 10px;display:none;max-width:46vw";
stage.appendChild(subSel);
subOv.setAttribute("dir","auto"); subOv.style.unicodeBidi="plaintext";
const subSize=document.createElement("select");subSize.title="Subtitle size";
subSize.style.cssText="position:absolute;top:14px;right:14px;z-index:8;background:rgba(13,11,8,.9);color:#f5ead2;border:1px solid #d4af37;border-radius:9px;padding:7px;display:none";
subSize.innerHTML=[18,22,26,32,40].map(n=>'<option value="'+n+'"'+(n===24?" selected":"")+'>'+n+'px</option>').join("");
subSize.innerHTML='<option value="18">Small</option><option value="24" selected>Medium</option><option value="32">Large</option><option value="42">Extra large</option>';
subSize.onchange=()=>{subOv.style.fontSize=subSize.value+"px";try{localStorage.setItem("scarab-sub-size",subSize.value)}catch(e){}};
try{const sv=localStorage.getItem("scarab-sub-size");if(sv){subSize.value=sv;subOv.style.fontSize=sv+"px";}}catch(e){}
stage.appendChild(subSize);
new MutationObserver(()=>{subSize.style.display=subSel.style.display==="none"?"none":"block";
 subSel.style.right=subSize.style.display==="none"?"14px":"118px";}).observe(subSel,{attributes:true,attributeFilter:["style"]});
function refreshSubSel(title){
 const files=(DB.subFiles||{})[title]||[];
 if(!files.length){subSel.style.display="none";return;}
 const langOf=n=>{const m=n.match(/[._-](ar|arabic|en|eng|english|fr|de|es|it|tr|ur|fa|hi|pt|ru|ja|ko|zh)(?:[._-]|$)/i);
   const map={ar:"Arabic",arabic:"Arabic",en:"English",eng:"English",english:"English",fr:"French",de:"German",es:"Spanish",it:"Italian",tr:"Turkish",ur:"Urdu",fa:"Persian",hi:"Hindi",pt:"Portuguese",ru:"Russian",ja:"Japanese",ko:"Korean",zh:"Chinese"};
   return m?map[m[1].toLowerCase()]+" · ":"";};
 subSel.innerHTML='<option value="-1">Subtitles: Off</option>'+files.map((f,i)=>'<option value="'+i+'"'+(i===0?" selected":"")+'>'+esc(langOf(f.name)+f.name)+'</option>').join("");
 subSel.style.display="block";
 subsCues=parseSrt(files[0].text);
}
subSel.onchange=()=>{const files=(DB.subFiles||{})[curTitle()]||[];const i=+subSel.value;
 subsCues=i>=0&&files[i]?parseSrt(files[i].text):[]; if(i<0)subOv.textContent="";};
let lastSubTitle="";
setInterval(()=>{const t=curTitle(); if(t&&t!==lastSubTitle){lastSubTitle=t;
 if((DB.subFiles||{})[t])refreshSubSel(t);
 else if(DB.subs[t]){subsCues=parseSrt(DB.subs[t]);subSel.style.display="none";}
 else {subsCues=[];subSel.style.display="none";subOv.textContent="";}
}},1200);
window.addEventListener("scarab-subs",e=>{
 const title=curTitle()||"Current film";
 DB.subFiles=DB.subFiles||{}; DB.subFiles[title]=DB.subFiles[title]||[];
 (e.detail||[]).forEach(f=>{DB.subFiles[title]=DB.subFiles[title].filter(x=>x.name!==f.name);DB.subFiles[title].push(f);});
 save(); refreshSubSel(title);
 msg(" Subtitles attached: "+(e.detail||[]).map(f=>esc(f.name)).join(", "));
});
function parseSrt(text){
 return text.replace(/\r/g,"").split(/\n\n+/).map(block=>{
 const m=block.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/);
 if(!m)return null;
 const t=a=>(+a[1])*3600+(+a[2])*60+(+a[3]);
 return {start:t(m),end:(+m[5])*3600+(+m[6])*60+(+m[7]),
 text:block.split("\n").slice(2).join(" ").replace(/<[^>]+>/g,"")};
 }).filter(Boolean);
}

/* ---------- playback hooks: stats, subs, markers, credits, overlay ---------- */
setInterval(()=>{
 const v=video();const now=Date.now();const dt=Math.min(5,(now-lastTick)/1000);lastTick=now;
 if(v&&!v.paused){
 const st=P().stats;st.seconds+=dt;
 const name=(seriesById(currentSeriesId)||{}).name||curTitle()||"Unknown";
 st.bySeries[name]=(st.bySeries[name]||0)+dt;
 st.days[new Date().toISOString().slice(0,10)]=true;
 if(Math.random()<0.2)save();
 // subtitles
 if(subsCues.length){const cue=subsCues.find(c=>v.currentTime>=c.start&&v.currentTime<=c.end);
 subOv.textContent=cue?cue.text:""}
 // difficult-scene marker prompt
 const marks=DB.markers[curTitle()]||[];
 const near=marks.find(m=>Math.abs(v.currentTime-m.time)<2);
 if(near&&!window._markShown){window._markShown=near.time;
 if(confirm("⚠️ Difficult scene coming up: "+near.label+"\nSkip it?"))v.currentTime=near.time+30;
 setTimeout(()=>window._markShown=null,8000)}
 // next overlay + auto skip credits
 if(v.duration&&isFinite(v.duration)){
 const left=v.duration-v.currentTime;const s=seriesById(currentSeriesId);
 const credits=(s&&s.credits)??S().credits;
 if(left<60&&left>credits)nextOv.style.display="block";
 if(credits>0&&left<=credits&&left>0&&S().marathon!==false){
 if(S().marathon){marathonCountdown()}else $("nextBtn").click();
 }
 }
 }
 const pp=document.getElementById("heroPlayPause");
 if(pp)pp.innerHTML=(v&&!v.paused)?"&#10073;&#10073;":"&#9654;";
 if(v&&isFinite(v.duration)&&v.duration>0){
 const tc=document.getElementById("heroTimeCur"),td=document.getElementById("heroTimeDur"),pf=document.getElementById("progressFill");
 if(tc)tc.textContent=fmtT(v.currentTime);
 if(td)td.textContent=fmtT(v.duration);
 if(pf)pf.style.width=Math.min(100,v.currentTime/v.duration*100)+"%";
 const hv=document.getElementById("heroVol");
 if(hv&&document.activeElement!==hv)hv.value=Math.round(v.volume*100);
 }
 if(!v&&document.querySelector("#screen webview"))guestCmd("state");
 const g=(!v&&guestState&&guestState.found)?guestState:null;
 if(window.halqat)halqat.reportStatus({title:curTitle(),playing:v?!v.paused:!!(g&&!g.paused),
 time:v?Math.floor(v.currentTime):g?Math.floor(g.time):0,
 duration:v&&isFinite(v.duration)?Math.floor(v.duration):g?Math.floor(g.duration):0,
 volume:v?v.volume:g?g.volume:null,series:(seriesById(currentSeriesId)||{}).name||null});
},1000);

let marathonBusy=false;
function marathonCountdown(){
 if(marathonBusy)return;marathonBusy=true;
 let n=10;nextOv.style.display="block";
 nextOv.querySelector("div").textContent=" Marathon: next episode in "+n;
 const iv=setInterval(()=>{n--;
 if(n<=0){clearInterval(iv);marathonBusy=false;nextOv.style.display="none";$("nextBtn").click()}
 else nextOv.querySelector("div").textContent=" Marathon: next episode in "+n;
 },1000);
 $("nextHideBtn").onclick=()=>{clearInterval(iv);marathonBusy=false;nextOv.style.display="none"};
}

/* keyboard */
document.addEventListener("keydown",e=>{
 const tag=(e.target&&e.target.tagName)||"";
 if(tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT")return;
 if(e.code==="Space"){e.preventDefault();togglePlay()}
 else if(e.key==="ArrowRight")seekBy(10);
 else if(e.key==="ArrowLeft")seekBy(-10);
});
document.addEventListener("mousemove",()=>{
 if(!document.body.classList.contains("cinema"))return;
 document.body.classList.add("show-ui");
 clearTimeout(cinemaTimer);cinemaTimer=setTimeout(()=>document.body.classList.remove("show-ui"),2500);
});

/* remote + global hotkey */
function remoteCmd(cmd){
 if(cmd==="playpause")togglePlay();
 else if(cmd==="next")$("nextBtn").click();
 else if(cmd==="prev")$("prevBtn").click();
 else if(cmd==="skip")seekBy(S().skipIntro||85);
 else if(cmd==="fullscreen")$("fsBtn").click();
 else if(cmd==="seek+10")seekBy(10);
 else if(cmd==="seek-10")seekBy(-10);
 else if(cmd==="volup"){const v=video();if(v)v.volume=Math.min(1,v.volume+0.1);else guestCmd("volstep",0.1)}
 else if(cmd==="voldown"){const v=video();if(v)v.volume=Math.max(0,v.volume-0.1);else guestCmd("volstep",-0.1)}
 else if(cmd==="server"){const b=document.querySelector("#serverBar button:not(.on)")||document.querySelector("#serverBar button");if(b)b.click()}
}
if(window.halqat){halqat.onRemote(remoteCmd);halqat.onGlobalPlayPause(togglePlay)}

/* new-episode check + weekly reminders (best effort, while app open) */
async function checkNewEpisodes(){
 if(!S().notifyNew)return;
 for(const s of P().library){
 const lines=(s.episodes||"").split("\n").filter(Boolean);
 const last=lines[lines.length-1]||"";
 const m=last.match(/https?:\/\/[^\s|]+/);if(!m)continue;
 try{
 const r=await fetch(m[0],{method:"HEAD",mode:"no-cors"});
 const key="seen-"+s.id;
 if(!localStorage.getItem(key)){localStorage.setItem(key,"1")}
 }catch(e){}
 if(s.remindDay!=null&&new Date().getDay()===s.remindDay){
 const k="reminded-"+s.id+"-"+new Date().toDateString();
 if(!localStorage.getItem(k)){localStorage.setItem(k,"1");
 notify("Scarab Player","⏰ Reminder: a new episode of "+s.name+" today?")}}
 }
}
setTimeout(checkNewEpisodes,8000);
setInterval(checkNewEpisodes,6*3600*1000);

/* auto-update download+launch via bridge */
const origBanner=$("updateBanner");
new MutationObserver(()=>{
 const a=origBanner.querySelector("a");
 if(a&&window.halqat&&!a.dataset.bound){a.dataset.bound="1";
 a.addEventListener("click",async e=>{e.preventDefault();
 origBanner.textContent="⬇ Downloading the update...";
 try{await halqat.downloadUpdate(a.href)}catch(err){origBanner.textContent="Update download failed: "+err.message}
 })}
}).observe(origBanner,{childList:true,subtree:true});


/* ---------- v1.5.0 chrome: sidebar nav, pills, collections, up next, profiles ---------- */
function switchTab(tab){curTab=tab;renderBody(tab);
 const map={home:"home",library:"browse",lists:"collections",stats:"history",tools:"downloads",settings:"settings"};
 if(map[tab]&&typeof setActiveNav==="function")setActiveNav(map[tab]);}
function scrollToEl(el){if(el)el.scrollIntoView({behavior:"smooth",block:"start"})}
function setActiveNav(nav){
 document.querySelectorAll("[data-nav]").forEach(x=>x.classList.toggle("on",x.dataset.nav===nav));
 const topMap={home:"home",browse:"series",episodes:"live",collections:"collections",bookmarks:"collections",downloads:"mylibrary",history:"mylibrary",settings:"mylibrary",help:"home"};
 document.querySelectorAll("[data-topnav]").forEach(x=>x.classList.toggle("on",x.dataset.topnav===topMap[nav]));
}
document.querySelectorAll("[data-nav]").forEach(b=>b.onclick=()=>{
 const nav=b.dataset.nav;
 setActiveNav(nav);
 if(nav==="home"){homeFilter="all";switchTab("home");document.querySelector(".main-col").scrollTo({top:0,behavior:"smooth"})}
 else if(nav==="browse"){switchTab("library");scrollToEl($("featMount"))}
 else if(nav==="episodes"){scrollToEl(document.getElementById("queuePanel"));const l=$("links");if(l)setTimeout(()=>l.focus(),350)}
 else if(nav==="collections"){switchTab("lists");scrollToEl($("featMount"))}
 else if(nav==="bookmarks"){switchTab("lists");scrollToEl($("featMount"))}
 else if(nav==="downloads"){switchTab("tools");scrollToEl($("featMount"));
 setTimeout(()=>{const lb=$("localBtn");if(lb)lb.focus()},350)}
 else if(nav==="history"){switchTab("stats");scrollToEl($("featMount"))}
 else if(nav==="tools"){switchTab("tools");scrollToEl($("featMount"))}
 else if(nav==="settings"){switchTab("settings");scrollToEl($("featMount"))}
 else if(nav==="help"){scrollToEl(document.querySelector(".hint"))}
});
document.querySelectorAll("[data-topnav]").forEach(b=>b.onclick=()=>{
 const nav=b.dataset.topnav;
 document.querySelectorAll("[data-topnav]").forEach(x=>x.classList.toggle("on",x===b));
 if(nav==="home"){homeFilter="all";switchTab("home");setActiveNav("home");
 document.querySelector(".main-col").scrollTo({top:0,behavior:"smooth"})}
 else if(nav==="series"){switchTab("library");scrollToEl($("featMount"))}
 else if(nav==="documentaries"){homeFilter="documentaries";switchTab("home");
 scrollToEl(document.querySelector(".library-section"))}
 else if(nav==="collections"){switchTab("lists");scrollToEl($("featMount"))}
 else if(nav==="live"){document.querySelector(".main-col").scrollTo({top:0,behavior:"smooth"});
 const r=$("resumeBtn");if(r)setTimeout(()=>r.click(),300)}
 else if(nav==="mylibrary"){switchTab("library");scrollToEl($("featMount"))}
});
/* hero transport extras */
const heroPP=$("heroPlayPause");
if(heroPP)heroPP.onclick=()=>{
 if(video()||document.querySelector("#screen webview")){togglePlay();return}
 const r=$("resumeBtn");if(r){r.click();return}
 const a=$("heroAddBtn");if(a)a.click();
};
const heroVol=$("heroVol");
if(heroVol)heroVol.addEventListener("input",()=>{const v=video();if(v)v.volume=heroVol.value/100;else guestCmd("volume",heroVol.value/100)});
const seekBack=$("seekBackBtn"),seekFwd=$("seekFwdBtn");
if(seekBack)seekBack.onclick=()=>seekBy(-10);
if(seekFwd)seekFwd.onclick=()=>seekBy(10);
/* Guest fullscreen + idle auto-hide (mouse over webview reaches us via main) */
if(window.halqat&&halqat.onGuestFullscreen)halqat.onGuestFullscreen(on=>{
 document.body.classList.toggle("guest-fs",!!on);
 const stage=document.getElementById("stage");
 if(stage&&on)stage.classList.remove("controls-hidden");
});
if(window.halqat&&halqat.onGuestActivity)halqat.onGuestActivity(t=>{
 const stage=document.getElementById("stage");if(!stage)return;
 if(t==="idle"){if(stage.classList.contains("playing"))stage.classList.add("controls-hidden");}
 else{stage.classList.remove("controls-hidden");
  clearTimeout(window._guestIdleT);
  window._guestIdleT=setTimeout(()=>{if(stage.classList.contains("playing"))stage.classList.add("controls-hidden")},2500);}
});
const heroCC=$("heroCC"),heroSubs=$("heroSubs"),heroSettings=$("heroSettings");
if(heroCC)heroCC.onclick=()=>{switchTab("tools");scrollToEl($("featMount"))};
if(heroSubs)heroSubs.onclick=()=>{switchTab("tools");scrollToEl($("featMount"));
 setTimeout(()=>{const sb=$("srtBtn");if(sb)sb.focus()},350)};
if(heroSettings)heroSettings.onclick=()=>{switchTab("tools");scrollToEl($("featMount"))};
const viewQueueBtn=$("viewQueueBtn");
if(viewQueueBtn)viewQueueBtn.onclick=()=>{scrollToEl(document.getElementById("queuePanel"));
 const l=$("links");if(l)setTimeout(()=>l.focus(),350)};
function libraryFilter(q){switchTab("library");const s=$("libSearch");
 if(s){s.value=q;s.dispatchEvent(new Event("input",{bubbles:true}))}scrollToEl($("featMount"))}
const topSearch=document.getElementById("topSearch");
if(topSearch)topSearch.addEventListener("input",()=>{
 const q=topSearch.value.trim();
 if(curTab!=="library"){switchTab("library")}
 const s=$("libSearch");if(s){s.value=q;s.dispatchEvent(new Event("input",{bubbles:true}))}
});
document.addEventListener("keydown",e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();if(topSearch)topSearch.focus()}
});
function syncChrome(){
 // profile chip
 const prof=P()||{};
 const pn=document.getElementById("profileName"),pa=document.getElementById("profileAvatar");
 if(pn)pn.textContent=DB.current;
 if(pa){pa.textContent=(DB.current||"V").trim().charAt(0).toUpperCase();pa.style.fontWeight="800";pa.style.color="#e8c96a";pa.style.borderColor=prof.color||"#d4af37";pa.style.background="linear-gradient(180deg,#241b0d,#14100a)"}
 // collections (real lists + genres from this profile's library)
 const lib=(P().library||[]).filter(s=>!DB.kidsMode||s.kids);
 const box=document.getElementById("collectionsBox");
 if(box){
 const icons=["<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><polygon points=\"12 2 2 7 12 12 22 7 12 2\"/><polyline points=\"2 17 12 22 22 17\"/><polyline points=\"2 12 12 17 22 12\"/></svg>", "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/></svg>", "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z\"/></svg>", "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><polygon points=\"6 3 20 12 6 21 6 3\"/></svg>"];
 const genres=[...new Set(lib.map(s=>(s.genre||"").trim()).filter(Boolean))];
 const entries=genres.slice(0,4).map(g=>({kind:"genre",key:g,label:g,n:lib.filter(x=>x.genre===g).length}));
 const lists=[["want","Want to Watch"],["fav","Favorites"],["done","Finished"]];
 for(const [k,label] of lists){
 if(entries.length>=4)break;
 entries.push({kind:"list",key:k,label,n:lib.filter(x=>x.list===k).length});
 }
 box.innerHTML=entries.map((e,i)=>
 `<button class="collection-item${i===0?" on":""}" type="button" data-col-${e.kind}="${esc(e.key)}"><span class="nav-ico">${icons[i%icons.length]}</span><span class="nav-label">${esc(e.label)}</span>${i===0?'<span class="col-dot"></span>':`<span class="col-count">${e.n||""}</span>`}</button>`).join("");
 box.querySelectorAll("[data-col-list]").forEach(el=>el.onclick=()=>{switchTab("lists");scrollToEl($("featMount"))});
 box.querySelectorAll("[data-col-genre]").forEach(el=>el.onclick=()=>{
 if(/document/i.test(el.dataset.colGenre)){homeFilter="documentaries";switchTab("home");
 scrollToEl(document.querySelector(".library-section"))}
 else libraryFilter(el.dataset.colGenre)});
 }
 // filter pills above the Episode Library
 const pills=document.getElementById("genrePills");
 if(pills){
 const defs=[["All","all"],["Season 1","season1"],["Documentaries","documentaries"],["Most Watched","most"],["Newest","newest"]];
 pills.innerHTML=defs.map(([label,key])=>
 `<button class="pill${homeFilter===key&&curTab==="home"?" on":""}" type="button" data-pill="${key}">${label}</button>`).join("")
 +`<button class="pill grid-toggle" type="button" id="gridToggle" title="Toggle card size" aria-label="Toggle card size">▦</button>`;
 pills.querySelectorAll("[data-pill]").forEach(el=>el.onclick=()=>{
 homeFilter=el.dataset.pill;switchTab("home")});
 const gt=document.getElementById("gridToggle");
 if(gt)gt.onclick=()=>{
 const rows=document.querySelectorAll(".poster-row");
 rows.forEach(r=>{r.style.gridTemplateColumns=r.style.gridTemplateColumns?"":"repeat(auto-fill,minmax(172px,1fr))"});
 };
 }
 // rail library box
 const sub=document.getElementById("railLibSub"),fill=document.getElementById("railLibFill");
 if(sub)sub.textContent=lib.length?lib.length+" series · "+lib.reduce((a,s)=>a+(s.episodes||"").split("\n").filter(Boolean).length,0)+" episodes saved":"No series saved yet";
 if(fill)fill.style.width=Math.min(100,lib.length*10)+"%";
 syncQueueChrome();
}
function syncQueueChrome(){
 const st=playerState(),items=st.items||[],i=(typeof st.index==="number"?st.index:-1);
 const badge=document.getElementById("queueBadge");
 if(badge){badge.textContent=items.length;badge.style.display=items.length?"":"none"}
 const epName=(it,idx)=>(it&&it.title)||("Episode "+(idx+1));
 /* right UP NEXT panel: real queue rows after the current episode */
 const rowsEl=document.getElementById("upNextRows");
 const countEl=document.getElementById("upNextCount");
 if(countEl)countEl.textContent=items.length?(Math.max(0,items.length-i-1)+" in queue"):"";
 if(rowsEl){
 const start=i>=0?i+1:0;
 const rows=items.slice(start,start+4);
 const durSec=((parseFloat(($("durationInput")||{}).value)||45)*60);
 rowsEl.innerHTML=rows.length?rows.map((it,k)=>{
 const idx=start+k;
 const pos=(st.positions||{})[it.url]||0;
 const pct=(st.watched||{})[it.url]?100:(pos?Math.min(100,Math.round(pos/durSec*100)):0);
 const servers=(it.servers&&it.servers.length>1)?" · "+it.servers.length+" servers":"";
 return `<button type="button" class="un-row${k===0?" first":""}" data-un-play="${idx}" title="Play ${esc(epName(it,idx))}">
 <span class="un-thumb2">${posterArtSvg(idx)}<span class="un-ep">EP ${idx+1}</span></span>
 <span class="un-row-meta"><span class="un-row-title" style="display:block">${esc(epName(it,idx))}</span>
 <span class="un-row-sub" style="display:block">Episode ${idx+1} of ${items.length} · ${esc(it.host||"")}${servers}</span>
 <span class="un-row-bar" style="display:block"><span class="un-row-fill" style="display:block;width:${pct}%"></span></span></span>
 <span class="un-row-act">${k===0?"▶":"+"}</span></button>`;
 }).join(""):`<div class="un-empty">Nothing queued yet.<br>Paste episode links in the queue panel below and they will line up here.</div>`;
 rowsEl.querySelectorAll("[data-un-play]").forEach(el=>el.onclick=()=>{
 const li=document.querySelectorAll("#episodes li")[+el.dataset.unPlay];
 const main=li&&li.querySelector(".ep-main");
 if(main)main.click();
 document.querySelector(".main-col").scrollTo({top:0,behavior:"smooth"});
 });
 }
 /* status bar left: real queue/library state */
 const statusLeft=document.getElementById("statusLeft");
 if(statusLeft){
 const libN=(P().library||[]).length;
 statusLeft.textContent=items.length
 ?("Queue ready · episode "+(i+1)+" of "+items.length)
 :(libN?("Local Vault · "+libN+" series saved"):"Local library ready");
 }
 const title=document.getElementById("upNextTitle"),sub=document.getElementById("upNextSub"),btn=document.getElementById("upNextBtn");
 if(!title)return;
 if(items.length&&i>=0&&i<items.length-1){
 title.textContent=epName(items[i+1],i+1);
 sub.textContent="After "+epName(items[i],i)+" · episode "+(i+2)+" of "+items.length;
 if(btn)btn.disabled=false;
 }else if(items.length&&i>=items.length-1){
 title.textContent="Last episode in the queue";
 sub.textContent=epName(items[i],i)+" · episode "+items.length+" of "+items.length;
 if(btn)btn.disabled=true;
 }else{
 title.textContent="Nothing queued yet";
 sub.textContent="Paste episode links to build your queue";
 if(btn)btn.disabled=true;
 }
}
setInterval(syncQueueChrome,900);
const unBtn=document.getElementById("upNextBtn");
if(unBtn)unBtn.onclick=()=>$("nextBtn").click();
const unSkip=document.getElementById("upNextSkip");
if(unSkip)unSkip.onclick=()=>{const s=seriesById(currentSeriesId);
 if(!seekBy((s&&s.skipIntro)||S().skipIntro||85)){switchTab("tools");scrollToEl($("featMount"))}};
const unTools=document.getElementById("upNextTools");
if(unTools)unTools.onclick=()=>{switchTab("tools");scrollToEl($("featMount"))};
const unList=document.getElementById("upNextList");
if(unList)unList.onclick=()=>{switchTab("lists");scrollToEl($("featMount"))};

/* ---------- create / edit profile ---------- */
const AVATARS=["★","☀","◆","▲","●","■","✦","♛"];
const COLORS=["#d4af37","#2dd4bf","#f87171","#a78bfa","#60a5fa","#4ade80","#fb923c","#f472b6"];
function showProfileModal(mode){
 document.querySelectorAll(".profile-modal").forEach(m=>m.remove());
 const editing=mode==="edit"||mode==="rename";
 let avatar=(editing&&P().avatar)||"", color=(editing&&P().color)||"#d4af37";
 const modal=document.createElement("div");modal.className="profile-modal";
 modal.innerHTML=`<div class="profile-card" role="dialog" aria-modal="true" aria-label="Create your profile">
 <div class="pc-glyphs" aria-hidden="true">𓂀 𓋹 𓆣 𓋹 𓂀</div>
 <h2>${mode==="rename"?"Welcome back":editing?"Edit your profile":mode==="add"?"Add a profile":"Create your profile"}</h2>
 <p>${mode==="rename"?"Your library and progress are saved on this device and stay exactly as they are. Pick the name and avatar you want shown in Scarab Player.":
 "Your name, avatar, library and progress live on this device. No account, no sign-up — online sync is optional and uses your own token."}</p>
 <input type="text" id="pcName" maxlength="40" placeholder="Your name" autocomplete="off"
 value="${editing&&mode==="edit"?esc(DB.current):""}">
 <div class="avatar-row">${AVATARS.map(a=>`<button type="button" class="avatar-opt${a===avatar?" on":""}" data-avatar="${a}" aria-label="Avatar ${a}">${a}</button>`).join("")}</div>
 <div class="color-row">${COLORS.map(c=>`<button type="button" class="color-opt${c===color?" on":""}" data-color="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join("")}</div>
 <div class="pc-actions">
 <button type="button" class="fbtn on" id="pcSave" style="padding:12px 26px;font-size:15px">${mode==="rename"?"Save my profile":editing?"Save changes":"Create profile"}</button>
 ${mode==="create"?'<button type="button" class="fbtn" id="pcSkip">Skip for now</button>':""}
 ${mode==="rename"?'<button type="button" class="fbtn" id="pcKeep">Keep current name</button>':""}
 ${editing||mode==="add"?'<button type="button" class="fbtn" id="pcCancel">Cancel</button>':""}
 </div>
 <div class="pc-note">Saved on this device only · optional Gist sync in Settings</div>
 </div>`;
 document.body.appendChild(modal);
 const nameInput=modal.querySelector("#pcName");nameInput.focus();
 modal.querySelectorAll("[data-avatar]").forEach(el=>el.onclick=()=>{avatar=el.dataset.avatar;
 modal.querySelectorAll("[data-avatar]").forEach(x=>x.classList.toggle("on",x===el))});
 modal.querySelectorAll("[data-color]").forEach(el=>el.onclick=()=>{color=el.dataset.color;
 modal.querySelectorAll("[data-color]").forEach(x=>x.classList.toggle("on",x===el))});
 const finish=name=>{
 name=(name||"").trim().slice(0,40)||"Viewer";
 if(mode==="add"){
 if(DB.profiles[name]){alert("A profile with that name already exists.");return}
 DB.profiles[name]=newProfile(avatar,color);DB.profiles[name].settings={...S()};
 }else{
 const old=DB.current,prof=P();
 prof.avatar=avatar;prof.color=color;
 if(name!==old){
 if(DB.profiles[name]){alert("A profile with that name already exists.");return}
 DB.profiles[name]=prof;delete DB.profiles[old];
 }
 }
 DB.current=name;DB.profilePromptDone=true;needsProfile=false;renamePrompt=false;
 save();modal.remove();renderProfiles();renderBody(curTab);syncChrome();
 };
 modal.querySelector("#pcSave").onclick=()=>finish(nameInput.value);
 nameInput.addEventListener("keydown",e=>{if(e.key==="Enter")finish(nameInput.value)});
 const skip=modal.querySelector("#pcSkip");if(skip)skip.onclick=()=>finish("Viewer");
 const keep=modal.querySelector("#pcKeep");
 if(keep)keep.onclick=()=>{DB.profilePromptDone=true;renamePrompt=false;save();modal.remove();syncChrome()};
 const cancel=modal.querySelector("#pcCancel");if(cancel)cancel.onclick=()=>modal.remove();
}

/* init */
document.body.classList.toggle("light",S().theme==="light");
S().lang="en";
renderProfiles();renderBody("home");syncChrome();
if(needsProfile)showProfileModal("create");
else if(renamePrompt)showProfileModal("rename");
})();

/* Remote header button opens the pairing dialog (index.html). */
