'use strict';

// This is build-target validation, not a release decision or provider readback.
// Production acceptance must still be verified by the canonical release flow.
const CANONICAL_TARGET=Object.freeze({
  projectId:'prj_FX8QO3TIqUNAfFR4enz0bALmjeg1',
  teamId:'team_j6Kvrl9GUNuookVpgitad5ER',
  domain:'adastra.global'
});
const TARGETS=new Set(['development','preview','production']);
const CONTEXT_KEYS=['VERCEL','VERCEL_ENV','VERCEL_TARGET_ENV','VERCEL_PROJECT_ID','VERCEL_ORG_ID',
  'VERCEL_DEPLOYMENT_ID','VERCEL_URL','VERCEL_DEPLOYMENT_URL'];
const owns=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const productionHint=value=>typeof value==='string'&&value.trim().toLowerCase()==='production';

function inspectDeploymentTarget(env=process.env){
  const input=env&&typeof env==='object'&&!Array.isArray(env)?env:null;
  const requireProductionAcceptance=Boolean(input&&
    (productionHint(input.VERCEL_ENV)||productionHint(input.VERCEL_TARGET_ENV)));
  const base={ok:false,code:null,mode:null,providerContext:Boolean(input&&CONTEXT_KEYS.some(key=>owns(input,key))),
    projectId:null,teamId:null,domain:CANONICAL_TARGET.domain,requireProductionAcceptance,
    providerVerified:false,releaseAuthorized:false};
  const reject=code=>({...base,code});
  if(!input)return reject('GRAPHICS_DEPLOYMENT_CONTEXT_INVALID');
  if(!base.providerContext)return {...base,ok:true,mode:'local'};
  if(owns(input,'VERCEL')&&input.VERCEL!=='1')return reject('GRAPHICS_DEPLOYMENT_MARKER_INVALID');
  if(!TARGETS.has(input.VERCEL_ENV))return reject('GRAPHICS_DEPLOYMENT_ENV_REQUIRED');
  if(owns(input,'VERCEL_TARGET_ENV')){
    if(!TARGETS.has(input.VERCEL_TARGET_ENV))return reject('GRAPHICS_DEPLOYMENT_TARGET_INVALID');
    if(input.VERCEL_TARGET_ENV!==input.VERCEL_ENV)return reject('GRAPHICS_DEPLOYMENT_TARGET_CONFLICT');
  }
  if(input.VERCEL_PROJECT_ID!==CANONICAL_TARGET.projectId)
    return reject('GRAPHICS_DEPLOYMENT_PROJECT_MISMATCH');
  if(input.VERCEL_ORG_ID!==CANONICAL_TARGET.teamId)
    return reject('GRAPHICS_DEPLOYMENT_TEAM_MISMATCH');
  return {...base,ok:true,mode:input.VERCEL_ENV,projectId:CANONICAL_TARGET.projectId,teamId:CANONICAL_TARGET.teamId};
}

function validateDeploymentTarget(env=process.env){
  const result=inspectDeploymentTarget(env);
  if(!result.ok){
    const error=new Error(result.code);
    error.code=result.code;
    throw error;
  }
  return result;
}

module.exports={CANONICAL_TARGET,inspectDeploymentTarget,validateDeploymentTarget};
