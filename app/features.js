/* Scarab Player features layer v1.4.0 — library, profiles, stats, remote, etc. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const KEY="halqat-features-v1";
let DB;
try{DB=JSON.parse(localStorage.getItem(KEY))||null}catch(e){}
if(!DB||!DB.profiles)DB={current:"أحمد",profiles:{"أحمد":{library:[],stats:{seconds:0,bySeries:{},days:{}},settings:{theme:"dark",lang:"ar",skipIntro:85,credits:30,sleepMin:0,marathon:true,dataSaver:false,notifyNew:true,kidsPass:"",tmdbKey:"",gistToken:"",gistId:""}}},quotes:[],clips:[],markers:{},recaps:{},subs:{}};
const P=()=>DB.profiles[DB.current];
const S=()=>P().settings;
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(DB))}catch(e){}};
let currentSeriesId=null, sleepTimer=null, cinemaTimer=null, subsCues=[], watchTick=null, lastTick=Date.now();

/* ---------- styles + panel ---------- */
const css=document.createElement("style");
css.textContent=`
#feat{max-width:1560px;margin:12px auto 0;padding:0 20px}
.feat-card{background:var(--card,#111827);border:1px solid var(--line,#263244);border-radius:14px;padding:14px;margin-bottom:12px}
.feat-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
.fbtn{background:#1e293b;color:#e8eef7;border:1px solid #334155;border-radius:10px;padding:8px 12px;cursor:pointer;font-weight:700}
.fbtn:hover{background:#0ea5e9;color:#fff}
.fbtn.on{background:#0ea5e9;color:#fff}
.finput{background:#0b0f17;color:#e8eef7;border:1px solid #334155;border-radius:10px;padding:8px 10px}
.poster-row{display:flex;gap:12px;overflow-x:auto;padding:6px 2px}
.poster{min-width:130px;max-width:130px;cursor:pointer;text-align:center}
.poster img{width:130px;height:180px;object-fit:cover;border-radius:12px;background:#1e293b}
.poster div{font-size:13px;margin-top:5px}
.lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.lib-item{border:1px solid var(--line,#263244);border-radius:12px;padding:10px}
.lib-item img{width:100%;height:150px;object-fit:cover;border-radius:10px;background:#1e293b}
body.light{--card:#ffffff;--line:#cbd5e1;background:#f1f5f9;color:#0f172a}
body.light .fbtn{background:#e2e8f0;color:#0f172a}
body.cinema header,body.cinema aside,body.cinema .hint,body.cinema #feat{opacity:0;pointer-events:none;transition:opacity .4s}
body.cinema.show-ui header,body.cinema.show-ui aside,body.cinema.show-ui .hint,body.cinema.show-ui #feat{opacity:1;pointer-events:auto}
body.audio-only #screen video,body.audio-only #screen iframe{visibility:hidden}
#subOverlay{position:absolute;inset-inline:0;bottom:64px;text-align:center;font-size:24px;font-weight:800;color:#fff;text-shadow:0 2px 8px #000;pointer-events:none;z-index:5;padding:0 30px}
#nextOverlay{position:absolute;inset-inline-end:18px;bottom:84px;z-index:6;background:rgba(2,6,23,.88);border:1px solid #0ea5e9;border-radius:14px;padding:14px;color:#fff;display:none}
#stage{position:relative}
small.dim{color:#94a3b8}`;
document.head.appendChild(css);

const panel=document.createElement("div");panel.id="feat";
panel.innerHTML=`
<div class="feat-card">
 <div class="feat-row" id="featTabs">
  ${[["home","🏠 أكمل المشاهدة"],["library","📚 المكتبة"],["lists","🗂 قوائمي"],["stats","📊 إحصائيات"],["tools","🧰 أدوات"],["settings","⚙️ إعدادات"]].map(([k,t])=>`<button class="fbtn" data-tab="${k}">${t}</button>`).join("")}
  <span style="margin-inline-start:auto"></span>
  <select id="profileSel" class="finput"></select>
  <button class="fbtn" id="addProfile">+ بروفايل</button>
  <button class="fbtn" id="kidsBtn">🧒 وضع الأطفال</button>
  <button class="fbtn" id="langBtn">EN</button>
  <button class="fbtn" id="themeBtn">🌙/☀️</button>
 </div>
 <div id="featBody"></div>
</div>`;
const wrap=document.querySelector(".wrap");
wrap.parentNode.insertBefore(panel,wrap);

const stage=$("stage");
const subOv=document.createElement("div");subOv.id="subOverlay";stage.appendChild(subOv);
const nextOv=document.createElement("div");nextOv.id="nextOverlay";
nextOv.innerHTML=`<div style="margin-bottom:8px">الحلقة الجاية جاهزة</div><button class="fbtn on" id="nextNowBtn">▶ شغّلها دلوقتي</button> <button class="fbtn" id="nextHideBtn">استنى</button>`;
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
  if(recap&&confirm("📜 ملخص اللي فات:\n"+recap+"\n\nتشغّل الحلقات؟")===false)return;
  $("links").value=text;$("loadBtn").click();
  renderBody(curTab);
}
function seriesById(id){return P().library.find(s=>s.id===id)}

/* ---------- tabs ---------- */
let curTab="home";
document.querySelectorAll("#featTabs [data-tab]").forEach(b=>b.onclick=()=>{curTab=b.dataset.tab;renderBody(curTab)});
function renderProfiles(){
  const sel=$("profileSel");sel.innerHTML=Object.keys(DB.profiles).map(n=>`<option ${n===DB.current?"selected":""}>${esc(n)}</option>`).join("");
}
$("profileSel").onchange=e=>{DB.current=e.target.value;save();renderBody(curTab)};
$("addProfile").onclick=()=>{const n=prompt("اسم البروفايل الجديد");if(!n)return;
  DB.profiles[n]={library:[],stats:{seconds:0,bySeries:{},days:{}},settings:{...S()}};DB.current=n;save();renderProfiles();renderBody(curTab)};
$("themeBtn").onclick=()=>{S().theme=S().theme==="dark"?"light":"dark";document.body.classList.toggle("light",S().theme==="light");save()};
$("langBtn").onclick=()=>{S().lang=S().lang==="ar"?"en":"ar";document.documentElement.lang=S().lang;document.documentElement.dir=S().lang==="ar"?"rtl":"ltr";save();alert(S().lang==="en"?"UI direction switched to English (main labels stay Arabic in this version)":"رجعنا عربي")};
$("kidsBtn").onclick=()=>{
  if(!S().kidsPass){const p=prompt("حط باسورد وضع الأطفال");if(p){S().kidsPass=p;save();alert("اتحفظ. علّم على المسلسلات المسموحة للأطفال من المكتبة.")}return}
  const p=prompt("باسورد وضع الأطفال عشان تفعّله/تلغيه");if(p!==S().kidsPass){alert("باسورد غلط");return}
  DB.kidsMode=!DB.kidsMode;save();renderBody("library");alert(DB.kidsMode?"وضع الأطفال شغال: المسلسلات المسموحة بس":"وضع الأطفال اتلغى");
};

function renderBody(tab){
  document.querySelectorAll("#featTabs [data-tab]").forEach(b=>b.classList.toggle("on",b.dataset.tab===tab));
  const body=$("featBody");const lib=P().library.filter(s=>!DB.kidsMode||s.kids);
  if(tab==="home"){
    const cont=[...lib].sort((a,b)=>(b.updated||0)-(a.updated||0));
    const recs=recommend();
    body.innerHTML=`<h3>▶ أكمل المشاهدة</h3><div class="poster-row">${cont.length?cont.map(s=>`
      <div class="poster" data-play="${s.id}"><img src="${esc(s.poster||"")}" onerror="this.style.opacity=.25"><div>${esc(s.name)}<br><small class="dim">${"★".repeat(s.stars||0)}</small></div></div>`).join(""):'<small class="dim">لسه مفيش مسلسلات في المكتبة. ضيف من تبويب المكتبة.</small>'}</div>
      <h3>💡 مقترح ليك</h3><div class="poster-row">${recs.map(s=>`<div class="poster" data-play="${s.id}"><img src="${esc(s.poster||"")}"><div>${esc(s.name)}</div></div>`).join("")||'<small class="dim">قيّم مسلسلاتك بالنجوم وهنقترح على أساسها.</small>'}</div>`;
  }
  else if(tab==="library"){
    body.innerHTML=`
    <div class="feat-row">
      <input class="finput" id="libSearch" placeholder="🔍 دور في المكتبة" style="flex:1">
      <input class="finput" id="newName" placeholder="اسم المسلسل">
      <input class="finput" id="newPoster" placeholder="لينك البوستر (اختياري)" style="direction:ltr">
      <input class="finput" id="newGenre" placeholder="النوع (دراما/رعب...)">
      <button class="fbtn on" id="addSeries">+ ضيف المسلسل الحالي</button>
      <button class="fbtn" id="metaBtn">🎞 هات بوستر/نبذة</button>
    </div>
    <small class="dim">«ضيف المسلسل الحالي» بيحفظ قائمة الحلقات اللي في خانة الروابط دلوقتي كمسلسل في مكتبة بروفايل ${esc(DB.current)}.</small>
    <div class="lib-grid" id="libGrid" style="margin-top:10px"></div>`;
    const draw=q=>{
      $("libGrid").innerHTML=lib.filter(s=>!q||s.name.includes(q)||(s.genre||"").includes(q)).map(s=>`
      <div class="lib-item"><img src="${esc(s.poster||"")}" onerror="this.style.opacity=.25">
        <div style="font-weight:800;margin:6px 0">${esc(s.name)} <small class="dim">${esc(s.genre||"")}</small></div>
        <div>${[1,2,3,4,5].map(n=>`<span data-star="${s.id}:${n}" style="cursor:pointer;font-size:18px;color:${n<=(s.stars||0)?"#f59e0b":"#475569"}">★</span>`).join("")}</div>
        <div class="feat-row">
          <button class="fbtn on" data-play="${s.id}">▶ شغّل</button>
          <select class="finput" data-list="${s.id}">
            ${[["","بدون قائمة"],["want","عايز أشوفه"],["fav","المفضلة"],["done","خلصته"]].map(([v,t])=>`<option value="${v}" ${s.list===v?"selected":""}>${t}</option>`).join("")}
          </select>
          <label><input type="checkbox" data-kids="${s.id}" ${s.kids?"checked":""}> أطفال</label>
          <button class="fbtn" data-del="${s.id}">🗑</button>
        </div>
        <div class="feat-row">
          <label><small class="dim">تخطي مقدمة (ث)</small> <input class="finput" type="number" style="width:70px" data-skip="${s.id}" value="${s.skipIntro??S().skipIntro}"></label>
          <label><small class="dim">تخطي تتر (ث قبل النهاية)</small> <input class="finput" type="number" style="width:70px" data-credits="${s.id}" value="${s.credits??S().credits}"></label>
        </div>
        <div class="feat-row"><button class="fbtn" data-recap="${s.id}">📜 ملخص</button>
        <button class="fbtn" data-remind="${s.id}">⏰ تذكير أسبوعي</button>
        <small class="dim">${s.remindDay!=null?"يوم "+["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"][s.remindDay]:""}</small></div>
        ${s.overview?`<small class="dim">${esc(s.overview)}</small>`:""}
      </div>`).join("")||'<small class="dim">المكتبة فاضية.</small>';
      bindLib();
    };
    draw("");
    $("libSearch").oninput=e=>draw(e.target.value.trim());
    $("addSeries").onclick=()=>{
      const name=$("newName").value.trim()||prompt("اسم المسلسل؟");if(!name)return;
      P().library.push({id:"s"+Date.now(),name,poster:$("newPoster").value.trim(),genre:$("newGenre").value.trim(),
        episodes:$("links").value,stars:0,list:"",kids:false,updated:Date.now()});
      save();renderBody("library");
    };
    $("metaBtn").onclick=async()=>{
      const name=$("newName").value.trim();if(!name){alert("اكتب اسم المسلسل الأول");return}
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
        alert(overview?("النبذة: "+overview.slice(0,400)):"ملقتش بيانات، جرّب الاسم بالإنجليزي أو حط مفتاح TMDB في الإعدادات.");
        if(overview){const s=P().library.find(x=>x.name===name);if(s){s.overview=overview;s.poster=poster||s.poster;save()}}
      }catch(e){alert("معرفتش أجيب البيانات دلوقتي (نت؟)")}
    };
  }
  else if(tab==="lists"){
    body.innerHTML=["want","fav","done"].map(k=>`<h3>${{want:"📌 عايز أشوفه",fav:"❤️ المفضلة",done:"✅ خلصته"}[k]}</h3>
      <div id="list-${k}">${lib.filter(s=>s.list===k).map(s=>`<div class="feat-row" draggable="true" data-drag="${s.id}" style="border:1px solid var(--line,#263244);border-radius:10px;padding:8px">
        <span>⠿</span><b>${esc(s.name)}</b><button class="fbtn on" data-play="${s.id}">▶</button></div>`).join("")||'<small class="dim">فاضية</small>'}</div>`).join("")
      +'<small class="dim">اسحب العناصر عشان ترتبها يدويًا.</small>';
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
      <span>⏱ ساعات مشاهدة: <b>${(st.seconds/3600).toFixed(1)}</b></span>
      <span>🏆 أكتر مسلسل: <b>${esc(top?top[0]:"—")}</b></span>
      <span>🔥 أيام متتالية: <b>${streak}</b></span></div>
      <h3>💬 اقتباسات محفوظة</h3>${DB.quotes.map(q=>`<div>“${esc(q.text)}” <small class="dim">${esc(q.title)} @ ${fmtT(q.time)}</small></div>`).join("")||'<small class="dim">مفيش لسه</small>'}
      <h3>🎬 مشاهد مفضلة</h3>${DB.clips.map(c=>`<div>${esc(c.title)} <small class="dim">${fmtT(c.start)} ← ${fmtT(c.end)}</small></div>`).join("")||'<small class="dim">مفيش لسه</small>'}`;
  }
  else if(tab==="tools"){
    body.innerHTML=`
    <div class="feat-row">
      <button class="fbtn" id="skipIntroBtn">⏩ تخطي المقدمة</button>
      <button class="fbtn" id="cinemaBtn">🎦 وضع السينما</button>
      <button class="fbtn" id="audioBtn">🎧 صوت بس</button>
      <button class="fbtn" id="shotBtn">📸 سكرين شوت</button>
      <button class="fbtn" id="quoteBtn">💬 احفظ اقتباس</button>
      <button class="fbtn" id="clipBtn">🎬 احفظ مشهد</button>
      <button class="fbtn" id="markerBtn">⚠️ علامة مشهد صعب</button>
      <button class="fbtn" id="topBtn">📌 فوق الكل</button>
      <button class="fbtn" id="miniBtn">🪟 نافذة صغيرة</button>
      <button class="fbtn" id="secondBtn">🖥 شاشة تانية</button>
      <button class="fbtn" id="remoteBtn">📱 ريموت الموبايل</button>
      <button class="fbtn" id="togetherBtn">👥 نتفرج سوا</button>
    </div>
    <div class="feat-row">
      <label>سرعة التشغيل <select class="finput" id="speedSel">${[0.75,1,1.25,1.5,2].map(v=>`<option ${v===1?"selected":""}>${v}</option>`).join("")}</select></label>
      <label>مؤقّت نوم (دقايق، 0=مقفول) <input class="finput" id="sleepInput" type="number" style="width:80px" value="${S().sleepMin||0}"></label>
      <button class="fbtn" id="sleepBtn">😴 فعّل</button>
      <label><input type="checkbox" id="marathonChk" ${S().marathon?"checked":""}> 🏃 ماراثون (عدّاد 10 ثواني بين الحلقات)</label>
      <label><input type="checkbox" id="dataSaverChk" ${S().dataSaver?"checked":""}> 📉 توفير بيانات (آخر سيرفر)</label>
    </div>
    <div class="feat-row">
      <button class="fbtn" id="localBtn">📁 ضيف ملفات فيديو من الجهاز</button>
      <input type="file" id="localFiles" accept="video/*" multiple hidden>
      <button class="fbtn" id="srtBtn">💬 ترجمة .srt</button>
      <input type="file" id="srtFile" accept=".srt" hidden>
      <input class="finput" id="dlgSearch" placeholder="🔍 دور في الحوار/الملاحظات" style="flex:1">
      <button class="fbtn" id="dlgBtn">دور</button>
    </div>
    <div class="feat-row">
      <label>تقييم الحلقة الحالية ${[1,2,3,4,5].map(n=>`<span data-eprate="${n}" style="cursor:pointer;font-size:18px;color:#475569">★</span>`).join("")}</label>
      <input class="finput" id="epNote" placeholder="ملاحظة على الحلقة" style="flex:1">
      <button class="fbtn" id="epNoteBtn">احفظ</button>
    </div>
    <div id="toolMsg"></div>
    <small class="dim">اختصارات: مسافة تشغيل/إيقاف، الأسهم تقديم/ترجيع 10 ثواني، N اللي بعدها، P اللي قبلها، F ملء شاشة، Ctrl+Shift+Space من أي مكان. التحكم الكامل في ملفات الفيديو المباشرة والمحلية؛ إطارات المواقع التانية المتصفح بيمنع التحكم فيها من برّه.</small>`;
    bindTools();
  }
  else if(tab==="settings"){
    body.innerHTML=`
    <div class="feat-row"><label>تخطي مقدمة افتراضي (ث) <input class="finput" id="setSkip" type="number" value="${S().skipIntro}"></label>
    <label>تخطي تتر (ث) <input class="finput" id="setCredits" type="number" value="${S().credits}"></label>
    <label><input type="checkbox" id="setNotify" ${S().notifyNew?"checked":""}> تنبيه حلقة جديدة</label></div>
    <div class="feat-row"><input class="finput" id="tmdbKey" placeholder="مفتاح TMDB (اختياري)" value="${esc(S().tmdbKey||"")}" style="flex:1;direction:ltr">
    <input class="finput" id="gistToken" placeholder="GitHub Gist token للمزامنة (اختياري)" value="${esc(S().gistToken||"")}" style="flex:1;direction:ltr">
    <input class="finput" id="gistId" placeholder="Gist ID" value="${esc(S().gistId||"")}" style="direction:ltr"></div>
    <div class="feat-row">
      <button class="fbtn on" id="saveSettings">احفظ الإعدادات</button>
      <button class="fbtn" id="exportBtn">⬇ تصدير نسخة احتياطية JSON</button>
      <button class="fbtn" id="importBtn">⬆ استيراد</button><input type="file" id="importFile" accept=".json" hidden>
      <button class="fbtn" id="gistUp">☁ ارفع مزامنة Gist</button>
      <button class="fbtn" id="gistDown">☁ نزّل مزامنة Gist</button>
    </div><div id="setMsg"></div>`;
    $("saveSettings").onclick=()=>{S().skipIntro=+$("setSkip").value||85;S().credits=+$("setCredits").value||0;
      S().notifyNew=$("setNotify").checked;S().tmdbKey=$("tmdbKey").value.trim();
      S().gistToken=$("gistToken").value.trim();S().gistId=$("gistId").value.trim();save();$("setMsg").textContent="✅ اتحفظ"};
    $("exportBtn").onclick=()=>{
      const blob=new Blob([JSON.stringify({features:DB,player:playerState()},null,2)],{type:"application/json"});
      const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="halqat-backup.json";a.click();};
    $("importBtn").onclick=()=>$("importFile").click();
    $("importFile").onchange=async e=>{const f=e.target.files[0];if(!f)return;
      const d=JSON.parse(await f.text());if(d.features){DB=d.features;save();renderProfiles();renderBody("settings");alert("✅ استوردنا النسخة")}};
    const gist=async(up)=>{
      if(!S().gistToken){alert("حط Gist token الأول");return}
      const headers={Authorization:"Bearer "+S().gistToken,"Content-Type":"application/json"};
      if(up){
        const payload={description:"Scarab Player sync",public:false,files:{"halqat-sync.json":{content:JSON.stringify(DB)}}};
        const r=await fetch(S().gistId?"https://api.github.com/gists/"+S().gistId:"https://api.github.com/gists",
          {method:S().gistId?"PATCH":"POST",headers,body:JSON.stringify(payload)});
        const d=await r.json();if(d.id){S().gistId=d.id;save();$("gistId").value=d.id;alert("✅ اترفعت المزامنة")}
        else alert("فشلت المزامنة");
      }else{
        if(!S().gistId){alert("حط Gist ID");return}
        const r=await fetch("https://api.github.com/gists/"+S().gistId,{headers});
        const d=await r.json();const c=d.files&&d.files["halqat-sync.json"]&&d.files["halqat-sync.json"].content;
        if(c){DB=JSON.parse(c);save();renderProfiles();alert("✅ نزلت المزامنة")}else alert("ملقتش ملف المزامنة");
      }};
    $("gistUp").onclick=()=>gist(true);$("gistDown").onclick=()=>gist(false);
  }
  body.querySelectorAll("[data-play]").forEach(el=>el.onclick=()=>{const s=seriesById(el.dataset.play);if(s)playSeries(s)});
}
function bindLib(){
  document.querySelectorAll("[data-star]").forEach(el=>el.onclick=()=>{
    const [id,n]=el.dataset.star.split(":");const s=seriesById(id);if(s){s.stars=+n;save();renderBody("library")}});
  document.querySelectorAll("[data-list]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.list);if(s){s.list=el.value;save()}});
  document.querySelectorAll("[data-kids]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.kids);if(s){s.kids=el.checked;save()}});
  document.querySelectorAll("[data-del]").forEach(el=>el.onclick=()=>{if(confirm("تمسح المسلسل من المكتبة؟")){
    P().library=P().library.filter(s=>s.id!==el.dataset.del);save();renderBody("library")}});
  document.querySelectorAll("[data-skip]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.skip);if(s){s.skipIntro=+el.value;save()}});
  document.querySelectorAll("[data-credits]").forEach(el=>el.onchange=()=>{const s=seriesById(el.dataset.credits);if(s){s.credits=+el.value;save()}});
  document.querySelectorAll("[data-recap]").forEach(el=>el.onclick=()=>{
    const t=prompt("ملخص الحلقة اللي فاتت (هيظهر قبل التشغيل):",DB.recaps[el.dataset.recap]||"");
    if(t!=null){DB.recaps[el.dataset.recap]=t;save()}});
  document.querySelectorAll("[data-remind]").forEach(el=>el.onclick=()=>{
    const d=prompt("يوم التذكير الأسبوعي (0=الأحد ... 6=السبت)");if(d==null)return;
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
function seekBy(sec){const v=video();if(v){v.currentTime=Math.max(0,v.currentTime+sec);return true}return false}
function togglePlay(){const v=video();if(v){v.paused?v.play():v.pause();return true}return false}
function bindTools(){
  const msg=t=>{$("toolMsg").innerHTML=t};
  $("skipIntroBtn").onclick=()=>{const s=seriesById(currentSeriesId);
    if(!seekBy((s&&s.skipIntro)||S().skipIntro||85))msg("التخطي بيشتغل مع ملفات الفيديو المباشرة والمحلية بس.")};
  $("cinemaBtn").onclick=()=>{document.body.classList.toggle("cinema");document.body.classList.add("show-ui");
    clearTimeout(cinemaTimer);cinemaTimer=setTimeout(()=>document.body.classList.remove("show-ui"),2500)};
  $("audioBtn").onclick=()=>document.body.classList.toggle("audio-only");
  $("shotBtn").onclick=async()=>{const v=video();if(!v){msg("السكرين شوت لملفات الفيديو المباشرة والمحلية بس، إطارات المواقع ممنوعة.");return}
    const c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;
    try{c.getContext("2d").drawImage(v,0,0);const url=c.toDataURL("image/png");
      if(window.halqat)msg("📸 اتحفظت في: "+await halqat.saveScreenshot(url));
      else{const a=document.createElement("a");a.href=url;a.download="halqat-shot.png";a.click()}
    }catch(e){msg("المصدر مانع التقاط الصورة (CORS).")}};
  $("quoteBtn").onclick=()=>{const v=video();const text=subOv.textContent||prompt("اكتب الاقتباس");
    if(!text)return;DB.quotes.push({text,title:curTitle(),time:v?v.currentTime:0});save();msg("💬 اتحفظ الاقتباس")};
  $("clipBtn").onclick=()=>{const v=video();if(!v){msg("المشاهد المفضلة لملفات الفيديو المباشرة/المحلية.");return}
    if(!window._clipStart){window._clipStart=v.currentTime;msg("🎬 بداية المشهد "+fmtT(v.currentTime)+" — دوس تاني عند النهاية")}
    else{DB.clips.push({title:curTitle(),start:window._clipStart,end:v.currentTime});window._clipStart=null;save();msg("🎬 اتحفظ المشهد")}};
  $("markerBtn").onclick=()=>{const v=video();if(!v){msg("العلامات لملفات الفيديو المباشرة/المحلية.");return}
    const key=curTitle();(DB.markers[key]=DB.markers[key]||[]).push({time:v.currentTime,label:prompt("اسم المشهد الصعب")||"مشهد صعب"});
    save();msg("⚠️ اتحفظت العلامة عند "+fmtT(v.currentTime)+" — هتظهر زرار تخطي لما تقرب منها")};
  $("topBtn").onclick=async()=>{if(window.halqat)msg(await halqat.toggleTop()?"📌 فوق الكل شغال":"📌 فوق الكل اتلغى")};
  $("miniBtn").onclick=()=>{if(window.halqat)halqat.mini()};
  $("secondBtn").onclick=async()=>{if(window.halqat){const r=await halqat.secondScreen();
    msg(r.displays>1?"🖥 فتحنا نافذة عرض على الشاشة التانية":"🖥 عندك شاشة واحدة بس، فتحنا نافذة عرض عليها")}};
  $("remoteBtn").onclick=async()=>{if(!window.halqat){msg("الريموت بيشتغل في برنامج الـPC.");return}
    const r=await halqat.remoteStart();
    msg(`📱 افتح من موبايلك (نفس الواي فاي): <b dir="ltr">${esc(r.url)}</b><br>
      <img alt="QR" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(r.url)}">`)};
  $("togetherBtn").onclick=()=>{
    const st=playerState();const code=btoa(unescape(encodeURIComponent(JSON.stringify(
      {title:curTitle(),index:st.index,time:video()?Math.floor(video().currentTime):0,at:Date.now()}))));
    msg(`👥 كود المشاهدة سوا (ابعته لصاحبك يلزقه هنا):<br><textarea class="finput" style="width:100%;direction:ltr" rows="2">${code}</textarea>
      <div class="feat-row"><input class="finput" id="joinCode" placeholder="الزق كود صاحبك" style="flex:1;direction:ltr">
      <button class="fbtn" id="joinBtn">زامن</button></div>
      <small class="dim">مزامنة يدوية بالكود: بتظبط الحلقة والوقت لحظة اللزق، من غير سيرفر وسيط.</small>`);
    $("joinBtn").onclick=()=>{try{const d=JSON.parse(decodeURIComponent(escape(atob($("joinCode").value.trim()))));
      const drift=Math.floor((Date.now()-d.at)/1000);const v=video();
      if(v)v.currentTime=(d.time||0)+drift;msg("👥 اتزامنا على "+esc(d.title||"")+" عند "+fmtT((d.time||0)+drift));
    }catch(e){msg("الكود مش صالح")}};
  };
  $("speedSel").onchange=e=>{const v=video();if(v)v.playbackRate=+e.target.value;else msg("السرعة لملفات الفيديو المباشرة/المحلية.")};
  $("sleepBtn").onclick=()=>{const m=+$("sleepInput").value||0;S().sleepMin=m;save();
    clearTimeout(sleepTimer);
    if(m>0){sleepTimer=setTimeout(()=>{const v=video();if(v)v.pause();notify("Scarab Player","مؤقّت النوم وقّف التشغيل 😴")},m*60000);
      msg("😴 هيوقف بعد "+m+" دقيقة")}else msg("مؤقّت النوم مقفول")};
  $("marathonChk").onchange=e=>{S().marathon=e.target.checked;save()};
  $("dataSaverChk").onchange=e=>{S().dataSaver=e.target.checked;save()};
  $("localBtn").onclick=()=>$("localFiles").click();
  $("localFiles").onchange=e=>{
    const lines=[...e.target.files].map(f=>{
      const p=window.halqat?halqat.getPath(f):"";
      return f.name.replace(/\.[^.]+$/,"")+" | "+(p?"file:///"+p.replace(/\\/g,"/"):URL.createObjectURL(f));
    });
    $("links").value=($("links").value.trim()?$("links").value.trim()+"\n":"")+lines.join("\n");
    msg("📁 اتضافت "+lines.length+" ملف للقائمة. دوس «شغّل القائمة».")};
  $("srtBtn").onclick=()=>$("srtFile").click();
  $("srtFile").onchange=async e=>{const f=e.target.files[0];if(!f)return;
    const text=await f.text();subsCues=parseSrt(text);DB.subs[curTitle()]=text;save();
    msg("💬 اتحمّلت الترجمة ("+subsCues.length+" سطر)")};
  $("dlgBtn").onclick=()=>{
    const q=$("dlgSearch").value.trim();if(!q)return;const hits=[];
    Object.entries(DB.subs).forEach(([title,text])=>parseSrt(text).forEach(c=>{
      if(c.text.includes(q))hits.push({title,time:c.start,text:c.text})}));
    DB.quotes.filter(x=>x.text.includes(q)).forEach(x=>hits.push(x));
    msg(hits.length?hits.slice(0,20).map(h=>`<div>“${esc(h.text)}” <small class="dim">${esc(h.title)} @ ${fmtT(h.time)}</small>
      <button class="fbtn" data-jump="${h.time}">اقفز</button></div>`).join(""):"ملقتش حاجة.");
    document.querySelectorAll("[data-jump]").forEach(b=>b.onclick=()=>{const v=video();if(v)v.currentTime=+b.dataset.jump});
  };
  document.querySelectorAll("[data-eprate]").forEach(el=>el.onclick=()=>{
    const s=seriesById(currentSeriesId);if(s){(s.ratings=s.ratings||{})[curTitle()]=+el.dataset.eprate;save()}
    el.style.color="#f59e0b";msg("⭐ اتحفظ تقييم الحلقة")});
  $("epNoteBtn").onclick=()=>{const s=seriesById(currentSeriesId);
    if(s){(s.notes=s.notes||{})[curTitle()]=$("epNote").value;save();msg("📝 اتحفظت الملاحظة")}
    else msg("شغّل مسلسل من المكتبة الأول عشان الملاحظة تتحفظ عليه.")};
}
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
    const name=(seriesById(currentSeriesId)||{}).name||curTitle()||"غير معروف";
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
      if(confirm("⚠️ مشهد صعب جاي: "+near.label+"\nتخطيه؟"))v.currentTime=near.time+30;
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
  if(window.halqat)halqat.reportStatus({title:curTitle(),playing:!!(v&&!v.paused),
    time:v?Math.floor(v.currentTime):0,duration:v&&isFinite(v.duration)?Math.floor(v.duration):0,
    volume:v?v.volume:null,series:(seriesById(currentSeriesId)||{}).name||null});
},1000);

let marathonBusy=false;
function marathonCountdown(){
  if(marathonBusy)return;marathonBusy=true;
  let n=10;nextOv.style.display="block";
  nextOv.querySelector("div").textContent="🏃 ماراثون: الحلقة الجاية بعد "+n;
  const iv=setInterval(()=>{n--;
    if(n<=0){clearInterval(iv);marathonBusy=false;nextOv.style.display="none";$("nextBtn").click()}
    else nextOv.querySelector("div").textContent="🏃 ماراثون: الحلقة الجاية بعد "+n;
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
  else if(cmd==="volup"){const v=video();if(v)v.volume=Math.min(1,v.volume+0.1)}
  else if(cmd==="voldown"){const v=video();if(v)v.volume=Math.max(0,v.volume-0.1)}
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
        notify("Scarab Player","⏰ تذكير: حلقة جديدة من "+s.name+" النهاردة؟")}}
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
      origBanner.textContent="⬇ بنزّل التحديث...";
      try{await halqat.downloadUpdate(a.href)}catch(err){origBanner.textContent="فشل تنزيل التحديث: "+err.message}
    })}
}).observe(origBanner,{childList:true,subtree:true});

/* init */
document.body.classList.toggle("light",S().theme==="light");
renderProfiles();renderBody("home");
})();
