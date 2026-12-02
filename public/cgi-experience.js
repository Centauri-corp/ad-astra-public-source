/* Conceptual time-dependent orbital artwork. No network calls or customer data. */
(()=>{'use strict';
for(const stage of document.querySelectorAll('[data-aa-cgi]')){
 const canvas=stage.querySelector('canvas'),button=stage.querySelector('button'),status=stage.querySelector('[data-aa-status]'),field=stage.querySelector('.aa-cgi-field');
 if(!canvas||!button||!status||!field||!canvas.getContext||!window.matchMedia)continue;
 let ctx;try{ctx=canvas.getContext('2d');}catch{continue;}if(!ctx)continue;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');let w=0,h=0,ratio=0,raf=0,active=false,visible=false,start=0,last=0,elapsed=0;
 const seed=Number(stage.dataset.seed)||1;
 const points=Array.from({length:240},(_,i)=>{const a=i*2.39996323,b=Math.acos(1-2*(i+.5)/240);return [Math.sin(b)*Math.cos(a),Math.cos(b),Math.sin(b)*Math.sin(a)]});
 // Deterministic composition: a small fixed star field, one material sphere,
 // 240 shell points and three 96-segment orbits. No blur filters or extra canvas.
 const stars=Array.from({length:32},(_,i)=>{
  const fract=n=>n-Math.floor(n);
  return{x:fract(Math.sin(i*127.1+seed*17.3)*43758.5453),y:fract(Math.sin(i*311.7+seed*41.9)*19463.745),size:i%7===0?1.2:.55};
 });
 const circle=(x,y,r,fill)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();};
 function radial(x,y,inner,outer,stops){
  const gradient=ctx.createRadialGradient(x,y,inner,x,y,outer);
  for(const [offset,color] of stops)gradient.addColorStop(offset,color);
  return gradient;
 }
 function draw(t){
  if(!w||!h)return;
  ctx.clearRect(0,0,w,h);
  const cx=w*.5,cy=h*.5,r=Math.min(w,h)*.34,core=r*.64;
  const phase=t*.00012+seed*.36,tilt=.4+seed*.03,c=Math.cos(phase),s=Math.sin(phase),ct=Math.cos(tilt),st=Math.sin(tilt);
  const project=(x,y,z)=>{const k=2.8/(3.1-z);return{x:cx+x*r*k,y:cy+y*r*k,z};};
  for(const star of stars)circle(star.x*w,star.y*h,star.size,'rgba(178,215,234,.23)');
  circle(cx,cy,r*1.65,radial(cx,cy,0,r*1.65,[[0,'rgba(104,203,238,.14)'],[.42,'rgba(60,135,182,.07)'],[1,'rgba(26,69,101,0)']]));
  const p=points.map(([x,y,z],i)=>{
   const x1=x*c-z*s,z1=x*s+z*c,y1=y*ct-z1*st,z2=y*st+z1*ct;
   return{...project(x1,y1,z2),i};
  });
  const orbits=Array.from({length:3},(_,j)=>{
   const turn=.22+j*.94,ca=Math.cos(turn),sa=Math.sin(turn),inclination=.3+j*.35,ci=Math.cos(inclination),si=Math.sin(inclination);
   return Array.from({length:97},(_,i)=>{
    const angle=i/96*Math.PI*2+phase*.22,rx=Math.cos(angle)*(1.21+j*.13),ry=Math.sin(angle)*(1.21+j*.13)*ci,z=Math.sin(angle)*si*.88;
    return project(rx*ca-ry*sa,rx*sa+ry*ca,z);
   });
  });
  function rings(front){
   for(let j=0;j<orbits.length;j++){
    const ring=orbits[j];ctx.beginPath();
    for(let i=1;i<ring.length;i++){
     const a=ring[i-1],b=ring[i];if(((a.z+b.z)>=0)!==front)continue;
     ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    }
    ctx.lineWidth=front?1.05:.65;
    ctx.strokeStyle=j===1?(front?'rgba(232,203,155,.66)':'rgba(204,174,125,.17)'):(front?'rgba(170,225,240,.5)':'rgba(128,187,210,.13)');
    ctx.stroke();
   }
  }
  function network(front){
   for(let i=0;i<p.length;i++){
    const a=p[i],b=p[(i+13)%p.length];
    if((a.z>=0)!==front||Math.hypot(a.x-b.x,a.y-b.y)>r*.48)continue;
    ctx.lineWidth=.55;ctx.strokeStyle='rgba(133,209,234,'+(front?.11+(a.z+1)*.055:.045)+')';
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   }
   const sorted=p.filter(a=>(a.z>=0)===front).sort((a,b)=>a.z-b.z);
   for(const a of sorted){
    const depth=(a.z+1)*.5,alpha=front?.2+depth*.49:.13;
    circle(a.x,a.y,.45+depth*1.05,a.i%17===0?'rgba(236,207,161,'+alpha+')':'rgba(159,221,235,'+alpha+')');
   }
  }
  // Back geometry is drawn first so the solid core naturally occludes it.
  rings(false);network(false);
  const material=ctx.createRadialGradient(cx-core*.45,cy-core*.5,core*.03,cx,cy,core);
  for(const [at,color] of [[0,'#e5f4f6'],[.12,'#b0d0dc'],[.3,'#517e99'],[.55,'#1d3e58'],[.8,'#0b1e32'],[1,'#030c17']])material.addColorStop(at,color);
  circle(cx,cy,core,material);
  // Fresnel-like edge light and restrained internal reflection suggest glass.
  circle(cx,cy,core,radial(cx,cy,core*.2,core,[[0,'rgba(125,215,239,0)'],[.76,'rgba(125,215,239,0)'],[.95,'rgba(125,215,239,.15)'],[1,'rgba(190,238,246,.36)']]));
  ctx.beginPath();ctx.arc(cx,cy,core*.985,Math.PI*.98,Math.PI*1.83);ctx.lineWidth=1.1;ctx.strokeStyle='rgba(212,244,251,.68)';ctx.stroke();
  ctx.beginPath();ctx.ellipse(cx-core*.12,cy-core*.12,core*.79,core*.28,-.72,Math.PI,Math.PI*1.88);ctx.lineWidth=.7;ctx.strokeStyle='rgba(223,237,243,.2)';ctx.stroke();
  circle(cx-core*.35,cy-core*.4,core*.48,radial(cx-core*.35,cy-core*.4,0,core*.48,[[0,'rgba(245,250,239,.22)'],[.35,'rgba(205,231,236,.04)'],[1,'rgba(205,231,236,0)']]));
  network(true);rings(true);
  for(let j=0;j<orbits.length;j++){
   const orbit=orbits[j],index=Math.floor(((t*.000025*(j+1)+seed*.11+j*.27)%1)*96),a=orbit[index];
   if(a.z<0&&Math.hypot(a.x-cx,a.y-cy)<core)continue;
   circle(a.x,a.y,7,radial(a.x,a.y,0,7,[[0,j===1?'rgba(248,223,177,.55)':'rgba(189,238,248,.55)'],[1,'rgba(151,214,236,0)']]));
   circle(a.x,a.y,1.5,j===1?'#f5dfb5':'#d8f5fa');
  }
 }
 function size(){const b=field.getBoundingClientRect(),nw=Math.round(b.width),nh=Math.round(b.height),d=Math.min(window.devicePixelRatio||1,1.5);if(!nw||!nh){w=0;h=0;if(active)stop();button.disabled=true;return;}if(nw===w&&nh===h&&d===ratio)return;w=nw;h=nh;ratio=d;canvas.width=Math.max(1,Math.round(w*d));canvas.height=Math.max(1,Math.round(h*d));ctx.setTransform(d,0,0,d,0,0);draw(elapsed);availability();}
 function availability(){button.disabled=!visible||!w||!h||document.hidden;}
 function stop(message,reset=true){if(raf)cancelAnimationFrame(raf);raf=0;active=false;button.setAttribute('aria-pressed','false');button.textContent='Play orbital study';status.textContent=message||'Static artwork · motion is optional';if(reset){elapsed=0;draw(0);}}
 function frame(now){if(!active)return;if(document.hidden||reduced.matches||!visible||now-start>12000){stop();return;}if(now-last>=33){elapsed=now-start;draw(elapsed);last=now;}raf=requestAnimationFrame(frame);}
 button.addEventListener('click',()=>{if(active){stop('Paused · play to continue',false);return;}if(reduced.matches||document.hidden||!visible||!w||!h)return;active=true;start=performance.now()-elapsed;last=0;button.setAttribute('aria-pressed','true');button.textContent='Pause orbital study';status.textContent='Playing a 12-second conceptual motion study';raf=requestAnimationFrame(frame);});
 function sync(){stop(reduced.matches?'Reduced motion enabled · static artwork':'Static artwork · motion is optional');button.hidden=reduced.matches;availability();}
 if(reduced.addEventListener)reduced.addEventListener('change',sync);else if(reduced.addListener)reduced.addListener(sync);
 if('IntersectionObserver' in window){new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);if(!visible&&active)stop();availability();},{threshold:0}).observe(stage);}else visible=true;
 if('ResizeObserver' in window)new ResizeObserver(size).observe(field);else window.addEventListener('resize',size,{passive:true});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();availability();});window.addEventListener('pagehide',()=>stop());window.addEventListener('pageshow',availability);size();sync();
}})();
