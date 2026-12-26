'use strict';
const {test,beforeEach,afterEach,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const qa=require('../lib/qa-workspace-boundary'),bridge=require('../lib/customer-workspace'),auth=require('../lib/auth'),workspace=require('../api/workspace'),session=require('../api/session'),ask=require('../api/ask'),subscriptions=require('../api/subscriptions'),gates=require('../lib/release-gates');
const {installSyntheticQa,QA_URL,fixtureRef}=require('./fixtures/synthetic-workspace-transport.cjs');
let restoreTransport=()=>{};
const original={...process.env}, originalFetch=global.fetch, pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...pair.publicKey.export({format:'jwk'}),kid:'qa-fixture',alg:'RS256',use:'sig'};
const host='synthetic-qa.vercel.app',issuer='https://synthetic-qa.clerk.accounts.dev',ref=fixtureRef;
let calls=[],runtimeStatus=200,canExecute=false,bodyEnvironment='development';
function token(overrides={}) {
 const now=Math.floor(Date.now()/1000);
 const payload={iss:issuer,azp:'https://'+host,aud:'ad-astra-workspace-staging',sub:'user_fixture',sid:'sess_fixture',exp:now+60,iat:now,nbf:now-1,...overrides};
 const parts=[{alg:'RS256',kid:jwk.kid,typ:'JWT'},payload].map(o=>Buffer.from(JSON.stringify(o)).toString('base64url'));
 return parts.join('.')+'.'+crypto.sign('RSA-SHA256',Buffer.from(parts.join('.')),pair.privateKey).toString('base64url');
}
function restore(){for(const k of Object.keys(process.env))if(!(k in original))delete process.env[k];Object.assign(process.env,original);}
beforeEach(()=>{
 restoreTransport=installSyntheticQa();
 restore(); delete process.env.AD_ASTRA_STAGING_AUTH_ORIGIN; Object.assign(process.env,{AD_ASTRA_QA_WORKSPACE_STATUS_ONLY:'true',VERCEL:'1',VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'isolated-qa',VERCEL_URL:host,AD_ASTRA_SUBSCRIPTION_ENVIRONMENT:'development',AD_ASTRA_ACCESS_MODE:'authenticated',VERCEL_ORG_ID:'team_IfWG0oxCyAGP7Cg86T6aWFqX',VERCEL_PROJECT_ID:'prj_FX8QO3TIqUNAfFR4enz0bALmjeg1',AD_ASTRA_STAGING_AUTH_ISSUER:issuer,AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF:ref,AD_ASTRA_STAGING_WORKSPACE_BRIDGE_SECRET:'synthetic-qa-only-never-real-secret-length',AD_ASTRA_CUSTOMER_WORKSPACE_SECRET:'different-synthetic-production-secret'});
 for(const f of [...gates.FLAGS,'AD_ASTRA_CUSTOMER_RUNTIME_ENABLED'])process.env[f]='false';
 calls=[];runtimeStatus=200;canExecute=false;bodyEnvironment='development';
 global.fetch=async(url,opts)=>{
 calls.push({url:String(url),opts});
 if(url===issuer+'/.well-known/jwks.json')return Response.json({keys:[jwk]});
 if(url===QA_URL){
 if(runtimeStatus!==200)return Response.json({error:'customer_access_denied'},{status:runtimeStatus});
 return Response.json({protocol:bridge.PROTOCOL,environment:bodyEnvironment,market:'US-CA',canExecute,releaseId:null,privateExtra:'must-not-forward'});
 }
 throw Error('Unexpected external destination');
 };
});
afterEach(()=>restoreTransport());
after(()=>{restore();global.fetch=originalFetch;});
async function req(handler=workspace,body={action:'status'},headers={}) {
 const request={method:'POST',body,headers:{host,origin:'https://'+host,'content-type':'application/json','x-ad-astra-request':'public-v1',authorization:'Bearer '+token(),...headers}};
 const response={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},end(b){this.body=JSON.parse(b)}};
 await handler(request,response);return response;
}
const downstream=()=>calls.filter(c=>c.url===QA_URL);
test('synthetic admitted transport: only exact staged customer status crosses the dedicated development bridge',async()=>{
 const result=await req();assert.equal(result.statusCode,200);assert.equal(result.body.environment,'development');assert.equal(result.body.canExecute,false);
 assert.equal(downstream().length,1);const call=downstream()[0];assert.equal(call.opts.headers['x-ad-astra-bridge-secret'],process.env.AD_ASTRA_STAGING_WORKSPACE_BRIDGE_SECRET);
 assert.deepEqual(JSON.parse(call.opts.body),{protocol:bridge.PROTOCOL,action:'status'});assert.ok(!JSON.stringify(result.body).includes('privateExtra'));assert.equal(result.headers['cache-control'],'no-store');
});
test('missing QA config and environment or authority mismatches fail closed before egress',async()=>{
 for(const [key,value] of [['AD_ASTRA_QA_WORKSPACE_STATUS_ONLY',undefined],['VERCEL_TARGET_ENV','preview'],['VERCEL_TARGET_ENV','staging'],['VERCEL','0'],['VERCEL_URL','ados.invalid'],['VERCEL_URL','https://synthetic-qa.vercel.app'],['VERCEL_ENV','production'],['VERCEL_ORG_ID','wrong'],['VERCEL_PROJECT_ID','wrong'],['AD_ASTRA_SUBSCRIPTION_ENVIRONMENT','production'],['AD_ASTRA_STAGING_AUTH_ORIGIN','https://other.vercel.app'],['AD_ASTRA_STAGING_AUTH_ISSUER','https://clerk.adastra.global'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','wewznejqpnsmiwkbozgw'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','weloxwusdqegxtltjphf'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','swnrptgxtejdlkfpsmtg'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','kkhnczalxgkjysuhfpmh'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','fndhppjfqbqtugyivlmt'],['AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF','bbbbbbbbbbbbbbbbbbbb'],['AD_ASTRA_STAGING_WORKSPACE_BRIDGE_SECRET',process.env.AD_ASTRA_CUSTOMER_WORKSPACE_SECRET]]){
 const old=process.env[key];if(value===undefined)delete process.env[key];else process.env[key]=value;calls=[];const outcome=(await req()).statusCode;if(key==='VERCEL_URL')assert.ok([403,503].includes(outcome),key);else assert.equal(outcome,503,key);assert.equal(calls.length,0,key);if(old===undefined)delete process.env[key];else process.env[key]=old;
 }
});
test('each live flag is incompatible with the QA status lane',async()=>{
 for(const f of [...gates.FLAGS,'AD_ASTRA_CUSTOMER_RUNTIME_ENABLED']){process.env[f]='true';assert.equal((await req()).statusCode,503,f);assert.equal(calls.length,0);assert.equal(gates.workspaceReady(),false);process.env[f]='false'}
});
test('staging sign-in handshake and status require actual matching signed claims; nonmembers are denied by the authority',async()=>{
 const handshake=await req(session,undefined);assert.equal(handshake.statusCode,200);assert.equal(handshake.body.qaStatusOnly,true);assert.equal(downstream().length,0);
 for(const claims of [{iss:'https://clerk.adastra.global'},{aud:'ad-astra-workspace'},{aud:undefined},{azp:'https://adastra.global'},{sid:undefined},{exp:1}]){
 calls=[];assert.equal((await req(workspace,{action:'status'},{authorization:'Bearer '+token(claims)})).statusCode,401);assert.equal(downstream().length,0)
 }
 runtimeStatus=403;assert.equal((await req()).statusCode,403);assert.ok(downstream().length>0);
});
test('public domains, mismatched origins, unsigned or cross-site requests cannot access QA status',async()=>{
 for(const headers of [{host:'adastra.global',origin:'https://adastra.global'},{origin:'https://other.vercel.app'},{'sec-fetch-site':'cross-site'},{authorization:''}]){
 calls=[];assert.ok([401,403].includes((await req(workspace,{action:'status'},headers)).statusCode));assert.equal(downstream().length,0);}
});
test('every nonstatus action, model execution, subscription call and direct bridge bypass are denied without database or provider access',async()=>{
 const bodies=[{action:'list'},{action:'get',sessionId:'11111111-1111-4111-8111-111111111111'},{action:'run',productId:'day',input:{goal:'fixture',minutes:5}},{action:'recover',productId:'day',input:{goal:'fixture',minutes:5}}];
 for(const b of bodies){assert.equal((await req(workspace,b)).statusCode,403);await assert.rejects(bridge.call(b,token(),'fixture-key'))}
 assert.equal((await req(ask,{productId:'day',input:{goal:'fixture',minutes:5}})).statusCode,403);
 assert.equal((await req(subscriptions,{action:'account'})).statusCode,503);assert.equal(calls.length,0);
});
test('contradictory upstream execution or wrong environment is rejected rather than hidden as acceptance',async()=>{
 canExecute=true;assert.equal((await req()).statusCode,503);canExecute=false;bodyEnvironment='production';assert.equal((await req()).statusCode,503);
});

test('each immutable deployment derives its own origin; signed cross-deployment tokens fail',async()=>{
 const a=host,b='synthetic-qa-b.vercel.app';
 assert.equal(qa.configuration().party,'https://'+a);
 const ta=token({azp:'https://'+a}),tb=token({azp:'https://'+b});
 assert.equal((await req(workspace,{action:'status'},{authorization:'Bearer '+ta})).statusCode,200);
 calls=[];assert.equal((await req(workspace,{action:'status'},{authorization:'Bearer '+tb})).statusCode,401);assert.equal(downstream().length,0);
 process.env.VERCEL_URL=b;
 assert.equal(qa.configuration().party,'https://'+b);
 const onB=(t)=>req(workspace,{action:'status'},{host:b,origin:'https://'+b,authorization:'Bearer '+t});
 calls=[];assert.equal((await onB(ta)).statusCode,401);assert.equal(downstream().length,0);
 assert.equal((await onB(tb)).statusCode,200);
 calls=[];assert.equal((await req(workspace,{action:'status'},{host:a,origin:'https://'+a,'x-forwarded-host':b,authorization:'Bearer '+tb})).statusCode,403);assert.equal(downstream().length,0);
});

test('actual candidate remains globally unbound under exact synthetic QA metadata, with no JWT lookup or receiver egress',async()=>{
 restoreTransport();restoreTransport=()=>{};
 assert.throws(()=>qa.configuration(),/qa_configuration/);
 assert.equal((await req()).statusCode,503);
 assert.equal((await req(session,undefined)).statusCode,503);
 assert.equal(downstream().length,0);
 assert.equal(calls.length,0);
 await assert.rejects(bridge.call({action:'status'},token()),/qa_configuration/);
});
