// Transport control for the episode <video> inside a website guest page.
// main.js runs scriptFor() in the guest's main frame AND every subframe
// (webFrameMain.framesInSubtree), so a cross-origin player iframe's video is
// reachable even though page JS could never touch it. Each frame reports its
// best video; main picks the largest/playing one.
function scriptFor(action, arg) {
  const a = JSON.stringify(String(action || 'state'));
  const n = Number(arg) || 0;
  return `(function(){
    var ADSRC=/(1x-?bet|melbet|mostbet|linebet|betwinner|parimatch|888starz|megapari|doubleclick|popads|propellerads|exoclick|adsterra)/i;
    var vs=[].slice.call(document.querySelectorAll('video')).filter(function(v){
      return !ADSRC.test((v.currentSrc||'')+' '+(v.src||''));
    });
    if(!vs.length) return {found:false};
    vs.sort(function(x,y){
      var s=function(v){var r=v.getBoundingClientRect();
        return r.width*r.height+(!v.paused?1e10:0)+((v.duration&&v.duration>300)?1e9:0);};
      return s(y)-s(x);
    });
    var v=vs[0], action=${a}, arg=${n};
    try{
      if(action==='toggle'){ v.paused?v.play():v.pause(); }
      else if(action==='play'){ v.play(); }
      else if(action==='pause'){ v.pause(); }
      else if(action==='seek'){ v.currentTime=Math.max(0,(v.currentTime||0)+arg); }
      else if(action==='volume'){ v.volume=Math.min(1,Math.max(0,arg)); v.muted=v.volume===0; }
      else if(action==='volstep'){ v.volume=Math.min(1,Math.max(0,v.volume+arg)); v.muted=false; }
      else if(action==='fullscreen'){
        var t=v.closest('[class*="player" i],#player,.player')||v;
        if(document.fullscreenElement) document.exitFullscreen();
        else if(t.requestFullscreen) t.requestFullscreen();
      }
    }catch(e){}
    var r=v.getBoundingClientRect();
    return {found:true,paused:!!v.paused,time:v.currentTime||0,
      duration:(v.duration&&isFinite(v.duration))?v.duration:0,
      volume:v.volume,muted:!!v.muted,area:r.width*r.height,
      fullscreen:!!document.fullscreenElement};
  })()`;
}
module.exports = { scriptFor };
