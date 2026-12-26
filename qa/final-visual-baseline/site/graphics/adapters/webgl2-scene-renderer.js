import {buildRealismMesh} from '../realism-geometry.js';
import {vertexGL as V,fragmentGL as F} from '../realism-shaders.js';
export function computeRenderSize({width,height,dpr=1,budget,maxViewport}={}){
 if(!budget||!Number.isFinite(budget.maxDpr)||budget.maxDpr<=0)throw Error('graphics-budget-invalid');
 const sane=v=>Number.isFinite(v)&&v>0?v:1, ratio=Math.min(sane(dpr),budget.maxDpr,4);
 const w=Math.min(sane(width),1e9)*ratio,h=Math.min(sane(height),1e9)*ratio;
 const maxPixels=budget.minFps<=30?2073600:budget.minFps<=45?4147200:8294400;
 const x=Math.max(1,Math.min(8192,Math.floor(sane(maxViewport?.[0]??8192)))),y=Math.max(1,Math.min(8192,Math.floor(sane(maxViewport?.[1]??8192))));
 const s=Math.min(1,x/w,y/h,Math.sqrt(maxPixels/w/h)), ph=Math.min(y,Math.max(1,Math.floor(h*s)));
 return {width:Math.max(1,Math.min(x,Math.floor(w*s),Math.floor(maxPixels/ph))),height:ph,maxPixels};
}
// A submission-rate witness is not presentation telemetry or hardware acceptance.
export function createSubmissionPacingGuard(minFps){
 if(!Number.isFinite(minFps)||minFps<=0)throw Error('graphics-pacing-budget-invalid');
 let windowStart=null,previous=null,count=0,quality=1,rate=null,lowAtFloor=0,terminal=false;
 return {observe(now){
  if(terminal)return {quality,rate,terminal};
  if(!Number.isFinite(now)||(previous!==null&&now<previous)){terminal=true;return {quality,rate,terminal};}
  previous=now;
  if(windowStart===null){windowStart=now;return {quality,rate,terminal};}
  count++;const elapsed=now-windowStart;
  if(elapsed>=2000){
   rate=count*1000/elapsed;
   if(rate+.1<minFps){
    if(quality>.5){quality=Math.max(.5,quality*.75);lowAtFloor=0;}
    else if(++lowAtFloor>=2)terminal=true;
   }else lowAtFloor=0;
   windowStart=now;count=0;
  }
  return {quality,rate,terminal};
 }};
}
function shader(gl,type,source){const s=gl.createShader(type);if(!s)return null;gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null;}return s;}
export function createWebGL2SceneRenderer({canvas,scene,budget,powerPreference='low-power',onFallback=()=>{}}={}){
 if(!canvas||!scene||!budget)throw Error('graphics-renderer-input-required');
 const staticRenderer=reason=>{onFallback(reason);return{renderer:'static',start(){},stop(){},dispose(){}}};
 const gl=canvas.getContext?.('webgl2',{alpha:true,antialias:false,depth:true,powerPreference:powerPreference==='high-performance'?'high-performance':'low-power'});
 if(!gl)return staticRenderer('WEBGL2_UNAVAILABLE');
 const vs=shader(gl,gl.VERTEX_SHADER,V),fs=shader(gl,gl.FRAGMENT_SHADER,F),program=gl.createProgram();
 if(!vs||!fs||!program){if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);if(program)gl.deleteProgram(program);return staticRenderer('SHADER_UNAVAILABLE');}
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);return staticRenderer('PROGRAM_LINK_FAILED');}
 const mesh=buildRealismMesh(scene.system,budget.minFps<=30?'mobile':'balanced'),buffer=gl.createBuffer();
 if(!buffer){gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);return staticRenderer('BUFFER_UNAVAILABLE');}
 gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.STATIC_DRAW);
 const phase=gl.getUniformLocation(program,'phase'),ratio=gl.getUniformLocation(program,'ratio');
 let raf=0,alive=false,disposed=false,start=0,nextDue=null,frames=0,quality=1,pacing=createSubmissionPacingGuard(budget.minFps);const target=1000/(budget.minFps<=30?30:60),maxViewport=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
 function frame(now){if(!alive)return;if(nextDue===null||now+0.01>=nextDue){const box=canvas.getBoundingClientRect();const size=computeRenderSize({width:box.width*quality,height:box.height*quality,dpr:devicePixelRatio,budget,maxViewport});if(canvas.width!==size.width||canvas.height!==size.height){canvas.width=size.width;canvas.height=size.height;}gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(.021,.032,.048,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.uniform1f(phase,(now-start)/1000*(budget.postprocessing?1:.5));gl.uniform1f(ratio,canvas.width/canvas.height);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
 for(const [idx,count,offset] of [[0,3,0],[1,3,12],[2,3,24],[3,4,36]]){gl.enableVertexAttribArray(idx);gl.vertexAttribPointer(idx,count,gl.FLOAT,false,52,offset);}
 gl.drawArrays(gl.TRIANGLES,0,mesh.length/13);canvas.dataset.triangles=String(mesh.length/39);canvas.dataset.material='physically-inspired';
 if(!frames){canvas.dataset.firstFrame=gl.getError()===gl.NO_ERROR?'submitted':'error';}
 frames++;canvas.dataset.frames=String(frames);canvas.dataset.scene=scene.system;canvas.dataset.bufferPixels=String(canvas.width*canvas.height);
 const witness=pacing.observe(now);quality=witness.quality;
 canvas.dataset.qualityScale=String(quality);
 if(witness.rate!==null)canvas.dataset.submissionRate=String(witness.rate.toFixed(2));
 if(witness.terminal){dispose();onFallback('FRAME_BUDGET_UNMET');return;}
 // Preserve the cadence phase; skip missed deadlines and never issue catch-up draws.
 nextDue=nextDue===null?now+target:nextDue+Math.max(1,Math.floor((now+0.01-nextDue)/target)+1)*target;
 }raf=requestAnimationFrame(frame);}
 function dispose(){if(disposed)return;disposed=true;alive=false;if(raf)cancelAnimationFrame(raf);gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);}
 return{renderer:'webgl2',profileBudget:budget,start(){if(!alive&&!disposed){alive=true;start=performance.now();nextDue=null;quality=1;pacing=createSubmissionPacingGuard(budget.minFps);delete canvas.dataset.submissionRate;canvas.dataset.qualityScale='1';raf=requestAnimationFrame(frame);}},stop(){alive=false;if(raf)cancelAnimationFrame(raf);},dispose};
}
