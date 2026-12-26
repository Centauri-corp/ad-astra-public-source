'use strict';
const gates=require('../lib/release-gates');
const subscriptions=require('../lib/subscriptions');

// Public availability only; tenant records, credentials and internal gates stay private.
function createSubscriptionStatusHandler(resolveConfiguration,workspaceReady){
 return async function subscriptionStatus(req,res){
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.method!=='GET'){res.statusCode=405;res.end(JSON.stringify({available:false}));return;}
  const environment=process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT;
  // The public status path may not contact the provider while customer runtime is held.
  if(environment!=='production'||!workspaceReady()){
    res.statusCode=503;res.end(JSON.stringify({market:'US-CA',available:false}));return;
  }
  try {
    const bound=resolveConfiguration();
    if(bound.environment!==environment)throw Error('unavailable');
    const upstream=await fetch(bound.base+'/status',{
      headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4000)
    });
    if(!upstream.ok)throw new Error('unavailable');
    const status=await upstream.json();
    const available=environment==='production' && status.environment===environment && status.frameworkDeployed===true
      && status.checkoutEnabled===true && status.activationEnabled===true && status.productAvailable===true
      && workspaceReady();
    res.statusCode=200;
    res.end(JSON.stringify({market:'US-CA',environment,available,frameworkDeployed:status.frameworkDeployed===true}));
  } catch {res.statusCode=503;res.end(JSON.stringify({market:'US-CA',available:false}));}
 };
}
module.exports=createSubscriptionStatusHandler(()=>subscriptions.configuration(),()=>gates.workspaceReady());
module.exports.createSubscriptionStatusHandler=createSubscriptionStatusHandler;
