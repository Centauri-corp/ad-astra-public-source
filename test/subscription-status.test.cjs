'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const handler=require('../api/subscription-status');
const gates=require('../lib/release-gates');
const fixture=handler.createSubscriptionStatusHandler(()=>({environment:'production',base:'https://synthetic-subscriptions.invalid/astra-subscriptions-production'}),()=>true);

async function responseFor(environment,upstream,target=handler){
 const oldFetch=global.fetch,oldEnvironment=process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT;
 let body='',status=200;
 global.fetch=async(url)=>{assert.equal(url,"https://synthetic-subscriptions.invalid/astra-subscriptions-production/status");return Response.json(upstream);};
 process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT=environment==='production'?'production':'development';
 try{
  const response={setHeader(){},set statusCode(value){status=value;},end(value){body=value;}};
  await target({method:'GET'},response);
  return {status,body:JSON.parse(body)};
 }finally{global.fetch=oldFetch;if(oldEnvironment===undefined)delete process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT;else process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT=oldEnvironment;}
}
test('sandbox availability cannot be advertised as live subscription availability',async()=>{
 const result=await responseFor('preview',{environment:'development',checkoutEnabled:true,activationEnabled:true,frameworkDeployed:true});
 assert.equal(result.body.available,false);
});
test('public status strips provider configuration and requires complete production availability',async()=>{
 const result=await responseFor('production',{environment:'production',checkoutEnabled:true,activationEnabled:false,frameworkDeployed:true,
  blockers:['private-receipt'],stripe_key:'private-fixture'},fixture);
 assert.equal(result.body.available,false);
 assert.ok(!JSON.stringify(result.body).includes('private'));
 const onboardingOnly=await responseFor('production',{environment:'production',checkoutEnabled:true,activationEnabled:true,frameworkDeployed:true},fixture);
 assert.equal(onboardingOnly.body.available,false);
 const upstreamReady={environment:'production',checkoutEnabled:true,activationEnabled:true,frameworkDeployed:true,productAvailable:true};
 const held=await responseFor('production',upstreamReady);assert.equal(held.body.available,false,'An unaccepted customer usage bridge must prevent availability claims');
 const original=gates.workspaceReady;try{gates.workspaceReady=()=>true;const heldEvenWithFlags=await responseFor('production',upstreamReady);assert.equal(heldEvenWithFlags.body.available,false);assert.equal(heldEvenWithFlags.status,503);const ready=await responseFor('production',upstreamReady,fixture);assert.equal(ready.body.available,true);}finally{gates.workspaceReady=original;}
});

test('preview and held runtime never contact the subscription provider',async()=>{
 const original={fetch:global.fetch,gate:gates.workspaceReady,environment:process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT};
 let calls=0;
 global.fetch=async()=>{calls++;throw Error('unexpected provider access');};
 try{
  for(const [selector,ready] of [['development',true],['production',false],['production',true]]){
   process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT=selector;
   gates.workspaceReady=()=>ready;
   let status,body;
   await handler({method:'GET'},{setHeader(){},set statusCode(x){status=x;},end(x){body=JSON.parse(x);}});
   assert.equal(status,503);
   assert.deepEqual(body,{market:'US-CA',available:false});
  }
  assert.equal(calls,0,'held routes must not attempt an upstream request');
 }finally{
  global.fetch=original.fetch;gates.workspaceReady=original.gate;
  if(original.environment===undefined)delete process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT;
  else process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT=original.environment;
 }
});
