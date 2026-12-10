/* V8 workspace: responsive navigation, real input summaries and animated neural geometry. */
(() => {
  const root = document.documentElement;
  const byId = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motionButton = byId('motion-toggle');
  const canvas = byId('neural-canvas');
  const ctx = canvas?.getContext('2d');
  let preferred = true;
  let frame = 0;
  let visible = true;
  let width = 400, height = 390;
  let rotation = 0;
  let lastFrame = 0;
  let tiltX = 0, tiltY = 0;
  let palette;
  try { preferred = localStorage.getItem('constraint-motion') !== 'off'; } catch {}

  function updatePalette() {
    const dark = root.dataset.theme === 'dark';
    palette = dark ? { orange:'255,155,112', blue:'133,204,245', line:'117,145,183', white:'221,236,253' }
                   : { orange:'185,72,35', blue:'35,111,152', line:'81,106,134', white:'43,69,99' };
  }
  function setMotion() {
    const enabled = preferred && !reduced.matches;
    root.dataset.motion = enabled ? 'on' : 'off';
    motionButton?.setAttribute('aria-pressed', String(enabled));
    if (motionButton) motionButton.textContent = enabled ? 'Motion on' : 'Motion off';
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw();
    if (enabled && visible && !document.hidden && ctx) frame = requestAnimationFrame(animate);
  }
  motionButton?.addEventListener('click', () => {
    preferred = !preferred;
    try { localStorage.setItem('constraint-motion', preferred ? 'on' : 'off'); } catch {}
    setMotion();
  });
  reduced.addEventListener('change', setMotion);

  // Continuous page sections retain calculator and chart anchor behavior.
  const navButton = byId('nav-toggle');
  const sidebar = byId('workspace-sidebar');
  function setNavigation(open) {
    document.body.classList.toggle('nav-open', open);
    navButton?.setAttribute('aria-expanded', String(open));
    navButton?.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    if (open) sidebar?.querySelector('a')?.focus();
  }
  navButton?.addEventListener('click', () => setNavigation(!document.body.classList.contains('nav-open')));
  byId('nav-backdrop')?.addEventListener('click', () => setNavigation(false));
  sidebar?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setNavigation(false)));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.body.classList.contains('nav-open')) {
      setNavigation(false); navButton?.focus();
    }
  });

  const format = value => Number.isFinite(value) ? value.toLocaleString('en-US', {maximumFractionDigits:2}) : '—';
  function updateOverview() {
    if (byId('overview-budget')) byId('overview-budget').textContent = '$' + format(byId('budget')?.valueAsNumber);
    if (byId('overview-quality')) byId('overview-quality').textContent = format(byId('quality')?.valueAsNumber);
    if (byId('overview-latency')) byId('overview-latency').textContent = format(byId('maxLatency')?.valueAsNumber);
    const evidence = window.constraintEvidence?.();
    if (byId('overview-models')) byId('overview-models').textContent = evidence?.candidates ? String(evidence.candidates.length).padStart(2,'0') : '—';
    if (byId('overview-scope')) byId('overview-scope').textContent = evidence?.candidates?.some(m => m.demo) ? 'Includes fictional demo data' : 'Complete calculator evidence';
  }
  byId('calculator-form')?.addEventListener('input', updateOverview);
  window.addEventListener('constraint:analysis', updateOverview);
  window.addEventListener('constraint:ready', updateOverview);
  updateOverview();

  // A new filename and visible version make a missed stylesheet detectable.
  if (getComputedStyle(root).getPropertyValue('--ui-version').trim() !== '8') {
    const warning = byId('ui-status');
    if (warning) { warning.hidden = false; warning.textContent = 'The V8 stylesheet has not loaded. Copy interface-v8.css and lab-v8.css beside this index.html, then refresh.'; }
  }

  // Small perspective renderer. Geometry is decorative; it does not represent benchmark data.
  const points = [];
  const edges = [];
  for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    points.push({x:(x-1.5)*.43,y:(y-1.5)*.43,z:(z-1.5)*.43,layer:z,hot:(x+y+z)%4===0});
  }
  points.forEach((p,index) => {
    points.forEach((q,j) => {
      if (j <= index) return;
      const distance = Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);
      if (distance < .45) edges.push([index,j]);
    });
  });
  const stars = Array.from({length:52},(_,i) => ({x:((i*73+19)%503)/503,y:((i*97+71)%397)/397,r:i%7===0?1.2:.65}));
  function project(p, turn = rotation) {
    const ry = turn*.23+.65+tiltX, rx = -.35+Math.sin(turn*.09)*.12+tiltY;
    const x = p.x*Math.cos(ry) + p.z*Math.sin(ry);
    const depth = -p.x*Math.sin(ry) + p.z*Math.cos(ry);
    const y = p.y*Math.cos(rx) - depth*Math.sin(rx);
    const z = p.y*Math.sin(rx) + depth*Math.cos(rx);
    const perspective = 3.5/(3.5-z);
    const scale = Math.min(width*.29,height*.32);
    return {x:width*.51+x*scale*perspective,y:height*.49+y*scale*perspective,z,scale:perspective};
  }
  function path(a,b,color,alpha,lineWidth=1) {
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    ctx.strokeStyle=`rgba(${color},${alpha})`;ctx.lineWidth=lineWidth;ctx.stroke();
  }
  function draw() {
    if (!ctx || !palette) return;
    ctx.clearRect(0,0,width,height);
    stars.forEach((s,i) => {
      ctx.beginPath();ctx.arc(s.x*width,s.y*height,s.r,0,Math.PI*2);
      ctx.fillStyle=`rgba(${palette.line},${.14+(i%3)*.08})`;ctx.fill();
    });
    // Quiet perspective floor under the compute lattice.
    for (let n=-4;n<=4;n++) {
      path(project({x:n*.3,y:1.06,z:-1.2}),project({x:n*.3,y:1.06,z:1.2}),palette.line,.13,.7);
      path(project({x:-1.2,y:1.06,z:n*.3}),project({x:1.2,y:1.06,z:n*.3}),palette.line,.13,.7);
    }
    const projected = points.map(p => project(p));
    // Floating glass planes visibly read as three dimensional layers.
    for (const layer of [-.66,0,.66]) {
      const corners=[{x:-.68,y:-.68,z:layer},{x:.68,y:-.68,z:layer},{x:.68,y:.68,z:layer},{x:-.68,y:.68,z:layer}].map(p=>project(p));
      ctx.beginPath();corners.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
      ctx.fillStyle=`rgba(${palette.blue},.035)`;ctx.fill();ctx.strokeStyle=`rgba(${palette.blue},.2)`;ctx.lineWidth=.8;ctx.stroke();
    }
    edges.forEach(([a,b],i) => {
      const depth=(projected[a].z+projected[b].z)/2;
      path(projected[a],projected[b],i%4===0?palette.orange:palette.blue,Math.max(.07,.16+depth*.08),.75);
      if(i%19===0) {
        const step=(rotation*.32+i*.07)%1;
        const p={x:projected[a].x+(projected[b].x-projected[a].x)*step,y:projected[a].y+(projected[b].y-projected[a].y)*step};
        ctx.beginPath();ctx.arc(p.x,p.y,1.8,0,Math.PI*2);ctx.fillStyle=`rgba(${palette.orange},.9)`;ctx.fill();
      }
    });
    projected.map((p,i)=>({...p,i})).sort((a,b)=>a.z-b.z).forEach(p => {
      const hot=points[p.i].hot;
      if(hot) {
        const glow=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,9*p.scale);
        glow.addColorStop(0,`rgba(${palette.orange},.14)`);glow.addColorStop(1,`rgba(${palette.orange},0)`);
        ctx.fillStyle=glow;ctx.beginPath();ctx.arc(p.x,p.y,9*p.scale,0,Math.PI*2);ctx.fill();
      }
      ctx.beginPath();ctx.arc(p.x,p.y,(hot?2.6:1.5)*p.scale,0,Math.PI*2);
      ctx.fillStyle=`rgba(${hot?palette.orange:palette.blue},${Math.min(.95,.57+p.z*.2)})`;ctx.fill();
    });
    // One crisp orbit traces the outside of the neural structure.
    let previous;
    for(let i=0;i<=96;i++) {
      const angle=i/96*Math.PI*2;
      const p=project({x:Math.cos(angle)*1.13,y:Math.sin(angle)*.22,z:Math.sin(angle)*1.13});
      if(previous)path(previous,p,palette.orange,.2,.75);
      previous=p;
    }
  }
  function animate(time) {
    frame=0;
    if(root.dataset.motion !== 'on'||!visible||document.hidden)return;
    const delta=Math.min(50,lastFrame?time-lastFrame:16);lastFrame=time;rotation+=delta/1000;
    draw();frame=requestAnimationFrame(animate);
  }
  function resizeCanvas() {
    if(!ctx)return;
    const rect=canvas.getBoundingClientRect();width=rect.width||400;height=rect.height||390;
    const ratio=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);draw();
  }
  if(canvas&&ctx) {
    new ResizeObserver(resizeCanvas).observe(canvas);
    new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;lastFrame=0;setMotion()},{rootMargin:'80px'}).observe(canvas);
    canvas.parentElement.addEventListener('pointermove',event=>{
      if(root.dataset.motion!=='on'||event.pointerType==='touch')return;
      const rect=canvas.getBoundingClientRect();tiltX=(event.clientX-rect.left-rect.width/2)/rect.width*.16;tiltY=(event.clientY-rect.top-rect.height/2)/rect.height*.12;
    },{passive:true});
    canvas.parentElement.addEventListener('pointerleave',()=>{tiltX=0;tiltY=0});
  }
  new MutationObserver(records=>{
    if(records.some(record=>record.attributeName==='data-theme')){updatePalette();draw()}
  }).observe(root,{attributes:true,attributeFilter:['data-theme']});
  document.addEventListener('visibilitychange',()=>{lastFrame=0;setMotion()});
  updatePalette();resizeCanvas();setMotion();

  if('IntersectionObserver' in window) {
    document.body.classList.add('observatory-ready');
    const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('in-view');observer.unobserve(entry.target)}}),{rootMargin:'0px 0px 45px 0px',threshold:0});
    document.querySelectorAll('.shell>.panel,.shell>.section-block,.shell>.ai-workspace,.shell>.ai-surface').forEach(section=>{section.classList.add('reveal-section');observer.observe(section)});
  }
})();
