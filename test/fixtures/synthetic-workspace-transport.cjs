'use strict';
// Test-process-only transports. Never imported by api/, lib/, or public/.
// All fixture destinations are RFC-reserved .invalid hosts; fetch is mocked
// by each caller. No real project or environment override can bind production.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const bridge=require('../../lib/customer-workspace'),qa=require('../../lib/qa-workspace-boundary');
const PROD_URL='https://synthetic-workspace.invalid/functions/v1/astra-customer-workspace-production';
const QA_URL='https://synthetic-qa.invalid/functions/v1/astra-customer-workspace-development';
const fixtureRef='aaaaaaaaaaaaaaaaaaaa';
function installBridge(resolveConfiguration){
 const old={configuration:bridge.configuration,call:bridge.call};
 bridge.configuration=resolveConfiguration;
 bridge.call=bridge.createWorkspaceTransport(resolveConfiguration);
 return ()=>Object.assign(bridge,old);
}
function installSyntheticProduction(){
 return installBridge(()=>{
  const environment=process.env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT,secret=process.env.AD_ASTRA_CUSTOMER_WORKSPACE_SECRET;
  if(environment!=='production'||typeof secret!=='string'||secret.length<32||secret.length>512||/[\s\x00-\x1f]/.test(secret))throw Error('workspace_unavailable');
  return {environment,secret,url:PROD_URL};
 });
}
function installSyntheticQa(){
 // Execute the same candidate guard in a separate VM using exactly one explicit
 // synthetic source constant. The deployed module remains null and cannot
 // reach this fixture. All other negative guard checks are unchanged.
 const source=fs.readFileSync(path.resolve(__dirname,'../../lib/qa-workspace-boundary.js'),'utf8');
 const marker='const APPROVED_CUSTOMER_QA_PROJECT_REF = null;';
 assert.equal(source.split(marker).length,2,'expected exactly one held source binding');
 const module={exports:{}};
 vm.runInNewContext(source.replace(marker,'const APPROVED_CUSTOMER_QA_PROJECT_REF = '+JSON.stringify(fixtureRef)+';'),{module,process},{filename:'synthetic-qa-boundary-fixture'});
 const old=qa.configuration;
 qa.configuration=(env=process.env)=>{
  const accepted=module.exports.configuration(env);
  assert.equal(accepted.url,'https://'+fixtureRef+'.supabase.co/functions/v1/astra-customer-workspace-development');
  return {...accepted,url:QA_URL};
 };
 const restoreBridge=installBridge(()=>{const {environment,secret,url}=qa.configuration();return {environment,secret,url,staging:true};});
 return ()=>{restoreBridge();qa.configuration=old;};
}
module.exports={PROD_URL,QA_URL,fixtureRef,installSyntheticProduction,installSyntheticQa};
