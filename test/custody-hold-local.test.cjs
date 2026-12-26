'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const {generateKeyPairSync,sign}=require('node:crypto');
const bridge=require('../lib/customer-workspace');const qa=require('../lib/qa-workspace-boundary');const gates=require('../lib/release-gates');const {createHandler}=require('../lib/workspace-handler');
test('public signed proxy cannot forward customer or quota to an unbound operating receiver even with flags set',async()=>{
 const prev={...process.env},original=global.fetch;const issuer='https://clerk.adastra.global';
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),kid:'synthetic-proxy',use:'sig',alg:'RS256'};
 const now=Math.floor(Date.now()/1000),claims={iss:issuer,aud:'ad-astra-workspace',azp:'https://adastra.global',sub:'user_synthetic',sid:'sess_synthetic',iat:now,nbf:now,exp:now+240};
 const h=Buffer.from(JSON.stringify({typ:'JWT',alg:'RS256',kid:jwk.kid})).toString('base64url'),p=Buffer.from(JSON.stringify(claims)).toString('base64url');const token=h+'.'+p+'.'+sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url');
 const calls=[];
 try{
  for(const k of Object.keys(process.env))if(k.startsWith('AD_ASTRA_')||k.startsWith('VERCEL'))delete process.env[k];
  Object.assign(process.env,{AD_ASTRA_ACCESS_MODE:'authenticated',AD_ASTRA_AUTH_ISSUER:issuer,AD_ASTRA_AUTH_AUDIENCE:'ad-astra-workspace',AD_ASTRA_AUTH_JWKS_URL:issuer+'/.well-known/jwks.json',AD_ASTRA_SUBSCRIPTION_ENVIRONMENT:'production',AD_ASTRA_CUSTOMER_WORKSPACE_SECRET:'synthetic-local-bridge-secret-only-00000',AD_ASTRA_CUSTOMER_RUNTIME_ENABLED:'true',AD_ASTRA_ENABLE_LIVE_AI:'true',AD_ASTRA_SPEND_BUDGET_VERIFIED:'true',AD_ASTRA_DURABLE_RATE_LIMIT_VERIFIED:'true',AD_ASTRA_RUNTIME_AUTH_REVIEWED:'true',AD_ASTRA_SECURITY_REVIEW_APPROVED:'true',AD_ASTRA_DAILY_BUDGET_MICRO_USD:'10000000',KV_REST_API_URL:'https://synthetic-quota.invalid',KV_REST_API_TOKEN:'synthetic-quota-secret'});
  global.fetch=async(input)=>{calls.push(String(input));assert.equal(String(input),issuer+'/.well-known/jwks.json');return Response.json({keys:[jwk]});};
  assert.equal(gates.workspaceReady(),false);
  const handler=createHandler();
  for(const body of [{action:'status'},{action:'run',productId:'day',input:{goal:'Fixture only',minutes:25}}]){
   const req={method:'POST',headers:{host:'adastra.global',origin:'https://adastra.global','sec-fetch-site':'same-origin','x-ad-astra-request':'public-v1','content-type':'application/json',authorization:'Bearer '+token,'idempotency-key':'synthetic-request-001'},body};
   const response={statusCode:0,headers:{},setHeader(n,v){this.headers[n]=v},end(v){this.body=JSON.parse(v)}};
   await handler(req,response);assert.equal(response.statusCode,503);assert.equal(response.body.error,'workspace_unavailable');
  }
  assert.ok(calls.length>=1);assert.ok(calls.every(c=>c===issuer+'/.well-known/jwks.json'));
  assert.throws(()=>bridge.configuration(),/workspace_unavailable/);
  console.log(JSON.stringify({actualPublicProxyNewRunHeld:true,actualPublicStatusHeld:true,stubJwksCalls:calls.length,quotaCalls:0,customerReceiverCalls:0,externalNetworkCalls:0}));
 }finally{global.fetch=original;for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev)}
});
test('every historical, reserved and arbitrary QA ref denies before reading bridge credentials',()=>{
 const ids=['wewznejqpnsmiwkbozgw','weloxwusdqegxtltjphf','swnrptgxtejdlkfpsmtg','kkhnczalxgkjysuhfpmh','fndhppjfqbqtugyivlmt','bbbbbbbbbbbbbbbbbbbb'];
 let reads=0;
 for(const ref of ids){const env=new Proxy({AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF:ref},{get(t,k){if(k==='AD_ASTRA_STAGING_WORKSPACE_BRIDGE_SECRET')reads++;return t[k]}});assert.throws(()=>qa.configuration(env),/qa_configuration/)}
 assert.equal(reads,0);
});
