'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../qa/final-visual-baseline/site/graphics');
const publicRoot=path.resolve(__dirname,'../public/graphics');
const load=f=>import(pathToFileURL(path.join(root,f)).href);
const shared=['scene-atlas.js','profile-budgets.js','runtime.js','adapters/design-b-webgl2.js','adapters/gtx-webgl2.js','adapters/webgl2-scene-renderer.js','realism-geometry.js','realism-shaders.js'];
test('all eight shared graphics components byte-identical across canonical and Earth-to-Stars QA',()=>{const fs=require('node:fs');for(const f of shared)assert.deepEqual(fs.readFileSync(path.join(publicRoot,f)),fs.readFileSync(path.join(root,f)),f);});
test('both surfaces apply a conservative shared mobile cutoff and fail closed on missing dimensions',async()=>{for(const surface of [root,publicRoot]){const {isMobileGraphicsViewport:f,chooseBrowserGraphicsProfile:choose}=await import(pathToFileURL(path.join(surface,'runtime.js')).href);for(const v of [undefined,NaN,600,601,767]){assert.equal(f(v),true);assert.equal(choose({mobile:f(v),webgl2:true,explicit3DConsent:true,experience:'gtx'}).renderer,'static');assert.equal(choose({mobile:f(v),webgl2:true,explicit3DConsent:true,experience:'design-b'}).profile,'mobile');}assert.equal(f(768),false);assert.equal(choose({mobile:f(768),webgl2:true,explicit3DConsent:true,experience:'gtx',highPerformance:true}).profile,'cinematic');}});
async function fixture(hz,profile,gap=0){
 const {createWebGL2SceneRenderer}=await load('adapters/webgl2-scene-renderer.js'),{PROFILES}=await load('profile-budgets.js');
 const old={requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame,devicePixelRatio:global.devicePixelRatio};
 let cb,draws=0,clock=0,perCallback=0,maxDraws=0,scheduled=0;
 const gl=new Proxy({NO_ERROR:0,MAX_VIEWPORT_DIMS:1,getParameter:()=>[8192,8192],getError:()=>0,drawArrays(){draws++;perCallback++;}},{
  get(t,k){return k in t?t[k]:()=>true;}
 });
 try{
  global.requestAnimationFrame=f=>{scheduled++;cb=f;return scheduled;};global.cancelAnimationFrame=()=>{cb=null;};global.devicePixelRatio=1;
  const canvas={getContext:()=>gl,getBoundingClientRect:()=>({width:900,height:600}),dataset:{},width:1,height:1};
  const renderer=createWebGL2SceneRenderer({canvas,scene:{system:'neural-field'},budget:PROFILES[profile]});
  renderer.start();
  const tick=t=>{clock=t;assert.ok(cb);const f=cb;cb=null;perCallback=0;f(clock);maxDraws=Math.max(maxDraws,perCallback);};
  for(let i=1;i<=hz;i++)tick(i*1000/hz);
  const before=draws;
  for(let i=hz+1;i<=31*hz;i++)tick(i*1000/hz);
  const rate=(draws-before)/30;
  const prior=draws;tick(clock+gap+1000/hz);assert.ok(draws-prior<=1);assert.equal(maxDraws,1);
  assert.equal(canvas.dataset.firstFrame,'submitted'); // no claim of visible content from a no-op GL stub
  renderer.stop();assert.equal(cb,null);renderer.start();tick(clock+1000/hz);renderer.dispose();assert.equal(cb,null);
  return {hz,profile,rate};
 }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete global[k];else global[k]=v;}}
}
test('QA WebGL2 preserves target cadence across real monitor refresh rates without GPU proof',async()=>{
 const results=[];
 for(const hz of [60,75,90,99,120,144,165,240])for(const profile of ['balanced','cinematic','mobile']){
  const r=await fixture(hz,profile,5000); const target=profile==='mobile'?30:60;
  assert.ok(Math.abs(r.rate-target)<=.1,JSON.stringify(r));results.push(r);
 }
 console.log(JSON.stringify({classification:'deterministic callback and draw-submission fixture only; not presented FPS or hardware',results}));
});
test('a sustained 1Hz submission stream downgrades then fails closed without a physical FPS claim',async()=>{
 const {createSubmissionPacingGuard:make}=await load('adapters/webgl2-scene-renderer.js');
 const g=make(55);let result,seen=[];
 for(let i=0;i<=30;i++){result=g.observe(i*1000);seen.push(result);if(result.terminal)break;}
 assert.equal(result.rate,1);assert.equal(result.quality,.5);assert.equal(result.terminal,true);assert.ok(seen.some(x=>x.quality===.75));
 const stable=make(55);for(let i=0;i<=600;i++)result=stable.observe(i*1000/60);assert.equal(result.terminal,false);assert.equal(result.quality,1);assert.ok(result.rate>=55);
});
test('fallback actually stops the shared renderer and releases its GPU resources exactly once',async()=>{
 const {createWebGL2SceneRenderer}=await load('adapters/webgl2-scene-renderer.js'),{PROFILES}=await load('profile-budgets.js');
 const old={requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame,devicePixelRatio:global.devicePixelRatio};
 let cb=null,draws=0,disposals=0,reasons=[];
 const gl=new Proxy({NO_ERROR:0,MAX_VIEWPORT_DIMS:1,getParameter:()=>[8192,8192],getError:()=>0,drawArrays(){draws++;},deleteBuffer(){disposals++;},deleteProgram(){disposals++;},deleteShader(){disposals++;}},{get(t,k){return k in t?t[k]:()=>true;}});
 try{
  global.requestAnimationFrame=f=>{cb=f;return 1;};global.cancelAnimationFrame=()=>{cb=null;};global.devicePixelRatio=1;
  const canvas={getContext:()=>gl,getBoundingClientRect:()=>({width:900,height:600}),dataset:{},width:1,height:1};
  const renderer=createWebGL2SceneRenderer({canvas,scene:{system:'neural-field'},budget:PROFILES.cinematic,onFallback:r=>reasons.push(r)});
  renderer.start();for(let i=0;i<=30&&cb;i++){const f=cb;cb=null;f(i*1000);}
  assert.deepEqual(reasons,['FRAME_BUDGET_UNMET']);assert.equal(cb,null);assert.equal(disposals,4);assert.equal(canvas.dataset.submissionRate,'1.00');assert.equal(canvas.dataset.qualityScale,'0.5');
  const completed=draws;renderer.dispose();renderer.start();assert.equal(cb,null);assert.equal(draws,completed);assert.equal(disposals,4);
 }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete global[k];else global[k]=v;}}
});