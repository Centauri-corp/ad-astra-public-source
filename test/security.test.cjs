'use strict';
const {test,beforeEach,after}=require('node:test'), assert=require('node:assert/strict'), crypto=require('node:crypto'), vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ask=require('../api/ask'),status=require('../api/status'),auth=require('../lib/auth'),quota=require('../lib/quota'),gates=require('../lib/release-gates');
const models=require('../api/models'),catalog=require('../lib/model-catalog');
const sharedBudget=require('../lib/shared-budget'),originalBudgetClient=sharedBudget.createClient;
const originalEnv={...process.env},originalFetch=global.fetch;
const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...pair.publicKey.export({format:'jwk'}),kid:'test-key',use:'sig',alg:'RS256'};
let calls=[],redisResult=[1,11,3600],providerStatus=200,subscriptionAccess=true;
function token(overrides={},head={}){
 const now=Math.floor(Date.now()/1000);
 const claims={iss:'https://clerk.adastra.global',aud:'ad-astra-workspace',azp:'https://adastra.global',sub:'user_testA',sid:'sess_testA',iat:now,nbf:now-1,exp:now+60,...overrides};
 const parts=[{alg:'RS256',kid:jwk.kid,typ:'JWT',...head},claims].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url'));
 return parts.join('.')+'.'+crypto.sign('RSA-SHA256',Buffer.from(parts.join('.')),pair.privateKey).toString('base64url');
}
function response(){return {headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(v){this.body=v?JSON.parse(v):null;}};}
async function request(options={}){
 const req={method:'POST',headers:{host:'adastra.global',origin:'https://adastra.global','content-type':'application/json','x-ad-astra-request':'public-v1',authorization:'Bearer '+token(),...options.headers},body:{question:'Explain gravity simply.',mode:'ask'},...options};
 req.headers={host:'adastra.global',origin:'https://adastra.global','content-type':'application/json','x-ad-astra-request':'public-v1','idempotency-key':crypto.randomUUID(),authorization:'Bearer '+token(),...options.headers};
 const res=response(); await ask(req,res);return res;
}
beforeEach(()=>{
 for(const key of Object.keys(process.env))if(!(key in originalEnv))delete process.env[key];
 Object.assign(process.env,originalEnv,{AD_ASTRA_ACCESS_MODE:'authenticated',AD_ASTRA_AUTH_ISSUER:'https://clerk.adastra.global',AD_ASTRA_AUTH_JWKS_URL:'https://clerk.adastra.global/.well-known/jwks.json',AD_ASTRA_AUTH_AUDIENCE:'ad-astra-workspace',AD_ASTRA_DAILY_BUDGET_MICRO_USD:'10000000',KV_REST_API_URL:'https://redis.invalid',KV_REST_API_TOKEN:'synthetic-test-only',OPENAI_API_KEY:'synthetic-test-only',OPENAI_MODEL:'gpt-4.1-mini-2025-04-14',VERCEL_ENV:'production'});
 for(const flag of gates.FLAGS)process.env[flag]='true';
 process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT='production';
 calls=[];redisResult=[1,11,3600];providerStatus=200;subscriptionAccess=true;
 sharedBudget.createClient=()=>({productionAccepted:true});
 global.fetch=async(url,options)=>{
  calls.push({url,options});
  if(url.includes('/.well-known/jwks.json'))return {ok:true,json:async()=>({keys:[jwk]})};
  if(url.endsWith('/astra-subscriptions-production/access'))return subscriptionAccess==='outage'?Response.json({error:'unavailable'},{status:503}):Response.json({environment:subscriptionAccess==='wrong-environment'?'development':'production',market:'US-CA',allowed:subscriptionAccess===true});
  if(url==='https://redis.invalid')return {ok:true,json:async()=>({result:redisResult})};
  if(url==='https://api.openai.com/v1/chat/completions')return {ok:providerStatus===200,status:providerStatus,json:async()=>({choices:[{message:{content:'Synthetic fixture response'}}]})};
  throw Error('Unexpected external destination');
 };
});
after(()=>{sharedBudget.createClient=originalBudgetClient;global.fetch=originalFetch;for(const k of Object.keys(process.env))if(!(k in originalEnv))delete process.env[k];Object.assign(process.env,originalEnv);});
test('valid signed session reserves quota before one bounded provider request',async()=>{
 const r=await request();assert.equal(r.statusCode,200);assert.equal(r.headers['cache-control'],'no-store');
 const quotaIndex=calls.findIndex(c=>c.url==='https://redis.invalid'),modelIndex=calls.findIndex(c=>c.url.includes('/chat/completions'));assert.ok(quotaIndex<modelIndex);
 assert.ok(calls.findIndex(c=>c.url.endsWith('/access'))<quotaIndex,'Product admission must precede quota and provider spend');
 const payload=JSON.parse(calls[modelIndex].options.body);assert.equal(payload.max_tokens,700);assert.equal(payload.store,false);assert.equal(payload.model,'gpt-4.1-mini-2025-04-14');assert.ok(calls[modelIndex].options.signal);
});
test('missing entitlement, failed billing verification and wrong environments stop all model spend',async()=>{
 for(const [value,code]of [[false,403],['outage',503],['wrong-environment',503]]){
  subscriptionAccess=value;calls=[];const result=await request();assert.equal(result.statusCode,code);
  assert.ok(!calls.some(call=>call.url==='https://redis.invalid'||call.url.includes('/chat/completions')));
 }
});
test('unaccepted customer budget bridge blocks quota and provider spend even with accepted entitlement and release flags',async()=>{
 sharedBudget.createClient=originalBudgetClient;
 const result=await request();assert.equal(result.statusCode,503);assert.equal(result.body.error,'customer_budget_unavailable');
 assert.ok(!calls.some(call=>call.url==='https://redis.invalid'||call.url.includes('/chat/completions')));
 const health=response();status({method:'GET'},health);assert.equal(health.body.available,false);
});
test('every absent or false release flag prevents all quota and model calls',async()=>{
 for(const flag of gates.FLAGS){process.env[flag]='false';calls=[];const r=await request();assert.equal(r.statusCode,503);assert.equal(r.body.error,'release_not_ready');assert.ok(!calls.some(c=>c.url==='https://redis.invalid'||c.url.includes('/chat/completions')));process.env[flag]='true';}
 delete process.env.AD_ASTRA_SECURITY_REVIEW_APPROVED;assert.equal((await request()).statusCode,503);
});
test('auth mode cannot become public, absent auth configuration denies',async()=>{
 for(const value of ['public','disabled','']){process.env.AD_ASTRA_ACCESS_MODE=value;assert.equal((await request()).statusCode,503);}
 delete process.env.AD_ASTRA_ACCESS_MODE;assert.equal((await request()).statusCode,503);assert.equal(calls.length,0);
});
test('missing and forged bearer tokens never reach quota or model',async()=>{
 assert.equal((await request({headers:{authorization:''}})).statusCode,401);
 const parts=token().split('.');parts[2]=Buffer.alloc(256).toString('base64url');
 assert.equal((await request({headers:{authorization:'Bearer '+parts.join('.')}})).statusCode,401);
 assert.ok(!calls.some(c=>c.url.includes('/chat/completions')||c.url==='https://redis.invalid'));
});
test('JWT issuer audience azp subject session state and numeric date checks',async()=>{
 const now=Math.floor(Date.now()/1000);
 for(const claims of [{iss:'https://evil.example'},{aud:undefined},{aud:'wrong'},{azp:undefined},{azp:'https://evil.example'},{sub:''},{sid:undefined},{sts:'pending'},{exp:now-1},{exp:String(now+60)},{nbf:'not-a-date'},{nbf:now+60},{iat:now+60},{exp:now+3600}]){
  assert.equal((await request({headers:{authorization:'Bearer '+token(claims)}})).statusCode,401,JSON.stringify(claims));
 }
 for(const h of [{alg:'none'},{alg:'HS256'},{jku:'https://evil.example'},{kid:'unknown'},{crit:['b64']}])assert.equal((await request({headers:{authorization:'Bearer '+token({},h)}})).statusCode,401);
 assert.ok(!calls.some(c=>c.url.includes('/chat/completions')));
});
test('origin and method rejection cannot be bypassed with Host or proxy headers',async()=>{
 assert.equal((await request({method:'GET'})).statusCode,405);
 for(const headers of [{origin:'https://evil.example',host:'evil.example'},{origin:''},{'sec-fetch-site':'cross-site'},{'x-ad-astra-request':''},{host:'evil.example','x-forwarded-host':'adastra.global',origin:'https://adastra.global'}])assert.equal((await request({headers})).statusCode,403);
 assert.equal(calls.length,0);
});
test('body limits apply to parsed objects, strings, Unicode, and unknown fields',async()=>{
 assert.equal((await request({headers:{'content-type':'text/plain'}})).statusCode,415);
 assert.equal((await request({body:'{'})).statusCode,400);
 assert.equal((await request({body:[]})).statusCode,400);
 assert.equal((await request({body:{question:'x'.repeat(15000)}})).statusCode,413);
 assert.equal((await request({body:JSON.stringify({question:'x'.repeat(15000)})})).statusCode,413);
 assert.equal((await request({headers:{'content-length':'15000'}})).statusCode,413);
 for(const body of [{question:'tiny'},{question:'x'.repeat(4001)},{question:'A valid question',mode:'__proto__'},{question:'A valid question',references:[{title:'private'}]},{question:'A valid question',model:'unbounded-model'}])assert.equal((await request({body})).statusCode,422);
 assert.equal(calls.length,0);
});
test('quota outage and corrupt replies fail closed without memory fallback',async()=>{
 for(const result of [null,'1',[-1,0,60],[1,20,0],[1,'11',3600]]){redisResult=result;assert.equal((await request()).statusCode,503);}
 delete process.env.KV_REST_API_TOKEN;delete process.env.UPSTASH_REDIS_REST_TOKEN;assert.equal((await request()).statusCode,503);
 assert.ok(!calls.some(c=>c.url.includes('/chat/completions')));
});
test('user quota and global budget exhaustion stop model calls with Retry-After',async()=>{
 for(const [result,error] of [[[0,0,120],'rate_limit_reached'],[[2,0,3600],'daily_capacity_reached']]){redisResult=result;const r=await request();assert.equal(r.statusCode,429);assert.equal(r.body.error,error);assert.ok(Number(r.headers['retry-after'])>0);}
 assert.ok(!calls.some(c=>c.url.includes('/chat/completions')));
});
test('budget is required and never exceeds the owner-approved ceiling',async()=>{
 for(const value of ['', 'NaN','10000001','-1','1.5']){process.env.AD_ASTRA_DAILY_BUDGET_MICRO_USD=value;assert.equal((await request()).statusCode,503);}
 assert.ok(!calls.some(c=>c.url.includes('/chat/completions')));
});
test('quota keys use signed identity, ignore spoofed IP and survive module reload',async()=>{
 await request({headers:{'x-forwarded-for':'1.2.3.4'}});const first=JSON.parse(calls.find(c=>c.url==='https://redis.invalid').options.body);
 calls=[];await request({headers:{'x-forwarded-for':'9.8.7.6'}});const second=JSON.parse(calls.find(c=>c.url==='https://redis.invalid').options.body);
 assert.deepEqual(first.slice(3,5),second.slice(3,5));assert.ok(!first[3].includes('user_testA'));
 delete require.cache[require.resolve('../lib/quota')];calls=[];await require('../lib/quota').reserve({iss:'https://clerk.adastra.global',sub:'user_testA'});assert.equal(JSON.parse(calls[0].options.body)[3],first[3]);
});
test('provider 429 yields safe 503 without retry or refund',async()=>{
 providerStatus=429;const r=await request();assert.equal(r.statusCode,503);assert.equal(r.body.error,'ai_unavailable');assert.equal(calls.filter(c=>c.url.includes('/chat/completions')).length,1);assert.equal(calls.filter(c=>c.url==='https://redis.invalid').length,1);
 assert.ok(!JSON.stringify(r.body).includes('synthetic-test-only'));
});
test('status exposes availability only and requires actual release configuration',()=>{
 process.env.AD_ASTRA_SECURITY_REVIEW_APPROVED='false';const r=response();status({method:'GET'},r);assert.deepEqual(Object.keys(r.body).sort(),['available','message']);assert.equal(r.body.available,false);
});
test('public model catalog exposes stable names without provider details',()=>{
 const r=response();models({method:'GET'},r);assert.equal(r.statusCode,200);assert.equal(r.headers['cache-control'],'public, max-age=300, stale-while-revalidate=3600');
 const body=r.body;assert.equal(body.family,'Ad Astra');assert.equal(body.architecture,'one-connected-model-with-sector-profiles');assert.equal(body.models.length,1);assert.deepEqual(body.models.map(m=>m.id),catalog.MODELS.map(m=>m.id));assert.equal(body.profiles.length,catalog.MARKET_PROFILES.length);
 for(const model of body.models){assert.ok(model.name.startsWith('Astra '));assert.ok(!('provider' in model));assert.ok(!('apiKey' in model));}
 for(const profile of body.profiles){assert.ok(profile.name.startsWith('Astra '));assert.equal(profile.foundationModel,'astra-lumen');assert.ok(!('provider' in profile));assert.ok(!('apiKey' in profile));}
});
function legacyRedirectFor(url){
 const pathname=new URL(url,'https://adastra.global').pathname;
 const config=JSON.parse(fs.readFileSync(path.join(__dirname,'../vercel.json'),'utf8'));
 for(const rule of config.redirects){
  // Evaluate the two supported route forms without adding a runtime dependency.
  // The candidate is also checked with Vercel's sourceToRegex compiler before release.
  const wildcard=rule.source.match(/^(\/[^/:]+)\/:path\*$/);
  const scoped=rule.source.match(/^(\/[^/:]+)\/:path\((.*)\)\?$/);
  assert.ok(wildcard||scoped,'Unsupported legacy redirect syntax: '+rule.source);
  const prefix=(wildcard||scoped)[1];
  const pattern=wildcard?'[^/]+(?:/[^/]+)*':scoped[2];
  if(new RegExp('^'+prefix+'(?:/('+pattern+'))?$').test(pathname))return rule;
 }
 return null;
}
test('public agent surface preserves legacy navigation while sign-in is reachable',()=>{
 const agent=fs.readFileSync(path.join(__dirname,'../public/agent/index.html'),'utf8');
 assert.match(agent,/Astra\s*<br><em>Polaris\.<\/em>/);
 assert.match(agent,/Start with curiosity/);
 for(const [url,destination] of [
  ['/platform','/'],['/platform/legacy/customer','/'],['/platform/unlisted.js','/'],
  ['/knowledge','/agent/'],['/knowledge/legacy/topic','/agent/'],['/knowledge/unlisted.css','/agent/']
 ]){
  const rule=legacyRedirectFor(url);
  assert.ok(rule,'Missing legacy redirect: '+url);
  assert.equal(rule.destination,destination);
  assert.equal(rule.permanent,false);
 }
 for(const url of ['/platform/','/knowledge/','/sign-in/'])assert.equal(legacyRedirectFor(url),null,url);
});
test('existing authentication page scripts and styles are served instead of redirected',()=>{
 const publicRoot=path.join(__dirname,'../public');
 const assets=new Set(['/knowledge/experience-links.js']);
 for(const page of ['platform','knowledge','sign-in']){
  const html=fs.readFileSync(path.join(publicRoot,page,'index.html'),'utf8');
  for(const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^\"]+)"[^>]*>/g)){
   if(!match[1].startsWith('/')||!(/<script\b|rel="stylesheet"/.test(match[0])))continue;
   assets.add(match[1]);
  }
 }
 for(const asset of assets){
  assert.ok(fs.statSync(path.join(publicRoot,asset)).isFile(),'Missing static dependency: '+asset);
  for(const url of [asset,asset+'?v=regression'])assert.equal(legacyRedirectFor(url),null,'Static dependency redirected: '+url);
 }
 assert.ok(assets.has('/platform/app.js')&&assets.has('/knowledge/app.js')&&assets.has('/knowledge/style.css'));
});
async function runPlatformPreview(clerk,verifySession){
 const link={href:''};
 const elements={
  'platform-auth':{hidden:true,querySelector:()=>link},
  'platform-content':{hidden:true},
  'platform-auth-status':{textContent:''}
 };
 const context={
  window:{Clerk:clerk,adAstraReturnPath:()=>'/platform/',adAstraVerifySession:verifySession},
  document:{getElementById:id=>elements[id],body:{dataset:{}}},
  location:{search:''},URLSearchParams,console:{error:()=>{}}
 };
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/platform/app.js'),'utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 return {elements,link,context};
}
test('signed-out platform preview exposes sign-in and keeps workspace content hidden',async()=>{
 const {elements,link,context}=await runPlatformPreview({session:null,load:async()=>{}},()=>{throw new Error('unexpected verification');});
 assert.equal(elements['platform-auth'].hidden,false);
 assert.equal(elements['platform-content'].hidden,true);
 assert.match(elements['platform-auth-status'].textContent,/Sign in to enter/);
 assert.equal(link.href,'/sign-in/?return=%2Fplatform%2F');
 assert.equal(context.document.body.dataset.authenticated,undefined);
});
test('missing or rejected identity leaves a visible safe account entry instead of a blank platform',async()=>{
 for(const clerk of [undefined,{session:{},load:async()=>{}}]){
  const {elements,context}=await runPlatformPreview(clerk,async()=>{throw new Error('authentication_invalid');});
  assert.equal(elements['platform-auth'].hidden,false);
  assert.equal(elements['platform-content'].hidden,true);
  assert.match(elements['platform-auth-status'].textContent,/could not be verified/);
  assert.equal(context.document.body.dataset.authenticated,undefined);
 }
});
test('return paths reject external URLs and preserve approved mode navigation',()=>{
 const context={window:{},URL,location:{origin:'https://adastra.global'}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/auth-navigation.js'),'utf8'),context);
 const safe=context.window.adAstraReturnPath;
 for(const value of ['https://evil.example','//evil.example','/\\evil.example','javascript:alert(1)','/sign-in/','/%2f%2fevil.example'])assert.equal(safe(value),'/platform/');
 assert.equal(safe('/knowledge/?mode=learn#ask-ad-astra'),'/knowledge/?mode=learn#ask-ad-astra');
 assert.equal(safe('/account/billing/?return=https://evil.example'),'/account/billing/');
});
test('session handshake verifies identity without model or quota access',async()=>{
 const session=require('../api/session');
 for(const [authorization,code] of [['Bearer '+token(),200],['',401],['Bearer invalid.token.value',401]]){
  const res=response();await session({method:'POST',headers:{host:'adastra.global',origin:'https://adastra.global','x-ad-astra-request':'public-v1',authorization}},res);
  assert.equal(res.statusCode,code);assert.equal(res.body.authenticated,code===200);assert.deepEqual(Object.keys(res.body),['authenticated']);
 }
 assert.ok(!calls.some(c=>c.url==='https://redis.invalid'||c.url.includes('/chat/completions')));
});

function localIntelligenceFallback(failure) {
 class Element {
  constructor(tier) { this.dataset=tier?{tier:String(tier)}:{};this.value='';this.textContent='';this.hidden=false;this.handlers={};this.attributes={'aria-selected':String(tier===1)};this.classes=new Set(tier===1?['active']:[]);this.classList={toggle:(name,active)=>active?this.classes.add(name):this.classes.delete(name)}; }
  setAttribute(name,value) { this.attributes[name]=String(value); }
  addEventListener(name,handler) { (this.handlers[name]??=[]).push(handler); }
  emit(name,event={}) { for(const handler of this.handlers[name]||[])handler(event); }
 }
 const tabs=[1,2,3].map(tier=>new Element(tier)),nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 node('intelligence-layer').querySelectorAll=()=>tabs;
 const gl={VERTEX_SHADER:35633,FRAGMENT_SHADER:35632,COMPILE_STATUS:35713,LINK_STATUS:35714,createShader:()=>({}),shaderSource(){},compileShader(){},deleteShader(){},getShaderParameter:()=>failure!=='shader-compile-failed',createProgram:()=>({}),attachShader(){},linkProgram(){},getProgramParameter:()=>false};
 node('neural-field-canvas').getContext=()=>failure==='webgl-unavailable'?null:gl;
 const effects=[];
 const context={document:{getElementById:node},window:{},matchMedia:()=>({matches:true}),performance:{now:()=>0},setTimeout:()=>effects.push('timer'),fetch:()=>effects.push('network'),navigator:{mediaDevices:{getUserMedia:()=>effects.push('microphone')}}};
 const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
 const marker=app.indexOf('// Local-only neural field visualizer.');
 assert.ok(marker>=0,'Missing local visualizer entry point');
 vm.runInNewContext(app.slice(marker),context);
 return {tabs,node,effects};
}
for(const failure of ['webgl-unavailable','shader-compile-failed','shader-link-failed']){
 test('local intelligence controls retain state without navigation or network when '+failure,()=>{
  const {tabs,node,effects}=localIntelligenceFallback(failure);
  tabs[2].emit('click');
  assert.equal(node('intelligence-layer').dataset.tier,'3');
  assert.deepEqual(tabs.map(tab=>tab.attributes['aria-selected']),['false','false','true']);
  assert.equal(node('intelligence-readout-label').textContent,'ASI / HYPOTHETICAL HORIZON');
  assert.equal(tabs[2].classes.has('active'),true);
  const input=node('intelligence-input');input.value='Local fallback regression probe';input.emit('input');
  let prevented=false;node('intelligence-prompt').emit('submit',{preventDefault(){prevented=true;}});
  assert.equal(prevented,true,'The local form must prevent native GET navigation');
  assert.equal(input.value,'Local fallback regression probe');
  assert.equal(node('intelligence-layer').dataset.tier,'3');
  assert.equal(node('neural-field-canvas').hidden,true);
  const activity=node('intelligence-activity').textContent;
  assert.match(activity,/STATIC FALLBACK/);
  assert.match(activity,failure==='webgl-unavailable'?/WEBGL UNAVAILABLE/:/SHADER UNAVAILABLE/);
  assert.match(activity,/NO RIPPLE RENDERED/);
  assert.match(activity,/NO PROMPT IS SENT/);
  assert.deepEqual(effects,[]);
 });
}
