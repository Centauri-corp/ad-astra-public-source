'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CANONICAL_TARGET,inspectDeploymentTarget,validateDeploymentTarget}=require('../lib/graphics-deployment-target.cjs');

const deployed=(mode='preview')=>({VERCEL:'1',VERCEL_ENV:mode,VERCEL_TARGET_ENV:mode,
  VERCEL_PROJECT_ID:CANONICAL_TARGET.projectId,VERCEL_ORG_ID:CANONICAL_TARGET.teamId});

test('local source validation establishes no deployment identity or release authority',()=>{
  const result=validateDeploymentTarget({});
  assert.equal(result.mode,'local');
  assert.equal(result.providerContext,false);
  assert.equal(result.projectId,null);
  assert.equal(result.teamId,null);
  assert.equal(result.requireProductionAcceptance,false);
  assert.equal(result.providerVerified,false);
  assert.equal(result.releaseAuthorized,false);
});

test('canonical provider environments require their exact project and team',()=>{
  for(const mode of ['development','preview','production']){
    const result=validateDeploymentTarget(deployed(mode));
    assert.equal(result.mode,mode);
    assert.equal(result.projectId,'prj_FX8QO3TIqUNAfFR4enz0bALmjeg1');
    assert.equal(result.teamId,'team_j6Kvrl9GUNuookVpgitad5ER');
    assert.equal(result.domain,'adastra.global');
    assert.equal(result.requireProductionAcceptance,mode==='production');
    assert.equal(result.providerVerified,false);
    assert.equal(result.releaseAuthorized,false);
  }
  const legacy=deployed();delete legacy.VERCEL_TARGET_ENV;
  assert.equal(validateDeploymentTarget(legacy).mode,'preview');
});

test('missing or stale provider bindings cannot fall back to local validation',()=>{
  const missing=[{VERCEL:'1'},{VERCEL_URL:'candidate.vercel.app'},
    {VERCEL_DEPLOYMENT_ID:'dpl_candidate'},{VERCEL_DEPLOYMENT_URL:'candidate.vercel.app'},
    {VERCEL_ENV:'preview'},{VERCEL_TARGET_ENV:'production'},
    {VERCEL_PROJECT_ID:CANONICAL_TARGET.projectId},{VERCEL_ORG_ID:CANONICAL_TARGET.teamId}];
  for(const env of missing){
    assert.equal(inspectDeploymentTarget(env).providerContext,true);
    assert.equal(inspectDeploymentTarget(env).ok,false);
    assert.throws(()=>validateDeploymentTarget(env),/GRAPHICS_DEPLOYMENT_/);
  }
  for(const key of ['VERCEL_ENV','VERCEL_PROJECT_ID','VERCEL_ORG_ID']){
    const env=deployed();delete env[key];
    assert.throws(()=>validateDeploymentTarget(env),/GRAPHICS_DEPLOYMENT_/);
  }
  assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL_PROJECT_ID:'prj_p5ZKa0UsRpxtNU6hdNzvHvhZuOOc'}),/PROJECT_MISMATCH/);
  assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL_ORG_ID:'team_Sth5QRQV27xdek3gwROdfjSJ'}),/TEAM_MISMATCH/);
});

test('conflicting or unknown targets cannot downgrade a production build',()=>{
  for(const [environment,target] of [['preview','production'],['production','preview'],['development','production']]){
    const env={...deployed(),VERCEL_ENV:environment,VERCEL_TARGET_ENV:target};
    const result=inspectDeploymentTarget(env);
    assert.equal(result.ok,false);
    assert.equal(result.requireProductionAcceptance,true);
    assert.equal(result.code,'GRAPHICS_DEPLOYMENT_TARGET_CONFLICT');
    assert.throws(()=>validateDeploymentTarget(env),/TARGET_CONFLICT/);
  }
  for(const value of ['staging','',null,'Production',' production ']){
    assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL_ENV:value}),/ENV_REQUIRED/);
    assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL_TARGET_ENV:value}),/TARGET_INVALID/);
  }
  assert.equal(inspectDeploymentTarget({...deployed(),VERCEL_TARGET_ENV:' Production '}).requireProductionAcceptance,true);
});

test('invalid provider markers and malformed inputs fail closed without echoing values',()=>{
  for(const value of ['0','false','true','',true,null]){
    assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL:value}),/MARKER_INVALID/);
  }
  for(const env of [null,[],42,'production']){
    assert.equal(inspectDeploymentTarget(env).ok,false);
    assert.throws(()=>validateDeploymentTarget(env),/CONTEXT_INVALID/);
  }
  assert.throws(()=>validateDeploymentTarget({...deployed(),VERCEL_ORG_ID:'secret-value'}),error=>
    error.code==='GRAPHICS_DEPLOYMENT_TEAM_MISMATCH'&&!error.message.includes('secret-value'));
});
