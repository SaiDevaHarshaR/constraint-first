const motionButton=document.getElementById('motion-toggle');
const root=document.documentElement;
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
let choice=null;
try {choice=localStorage.getItem('constraint-motion');} catch {}
function applyMotion(){
  const enabled=!reduced.matches&&choice!=='off';
  root.dataset.motion=enabled?'on':'off';
  if(motionButton){motionButton.setAttribute('aria-pressed',String(enabled));motionButton.textContent=enabled?'Motion on':'Motion off';motionButton.title=reduced.matches?'Your system requests reduced motion':'Toggle decorative motion';}
}
applyMotion();
motionButton?.addEventListener('click',()=>{choice=root.dataset.motion==='on'?'off':'on';try{localStorage.setItem('constraint-motion',choice);}catch{}applyMotion();});
reduced.addEventListener('change',applyMotion);
const visual=document.querySelector('.hero-visual');
if(visual&&matchMedia('(pointer:fine)').matches){
  let frame=0,x=0,y=0;
  visual.addEventListener('pointermove',e=>{
    if(root.dataset.motion==='off')return;
    const box=visual.getBoundingClientRect();
    x=((e.clientX-box.left)/box.width-.5)*11;y=((e.clientY-box.top)/box.height-.5)*-9;
    if(!frame)frame=requestAnimationFrame(()=>{visual.style.setProperty('--tilt-x',`${x}deg`);visual.style.setProperty('--tilt-y',`${y}deg`);frame=0;});
  },{passive:true});
  visual.addEventListener('pointerleave',()=>{visual.style.setProperty('--tilt-x','0deg');visual.style.setProperty('--tilt-y','0deg');});
}
