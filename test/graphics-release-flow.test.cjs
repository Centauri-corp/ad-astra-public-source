'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {CANONICAL_TARGET}=require('../lib/graphics-deployment-target.cjs');
const root=path.resolve(__dirname,'..');
const preview={VERCEL:'1',VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview',
  VERCEL_PROJECT_ID:CANONICAL_TARGET.projectId,VERCEL_ORG_ID:CANONICAL_TARGET.teamId};

function check(overrides={},args=[],preload){
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('VERCEL')));
  const command=preload?['-e',preload]:['scripts/check-release.cjs',...args];
  return spawnSync(process.execPath,command,{cwd:root,env:{...env,...overrides},encoding:'utf8',timeout:30000});
}
function denied(result,code){
  assert.equal(result.error,undefined);
  assert.equal(result.status,1,result.stdout+result.stderr);
  assert.ok(result.stderr.includes(code),result.stderr);
  assert.doesNotMatch(result.stdout,/CHECK_PASS|RELEASE_PASS/);
}

test('real release command passes local and canonical preview integrity without claiming production acceptance',()=>{
  for(const [env,mode] of [[{},'local'],[preview,'preview']]){
    const result=check(env);
    assert.equal(result.error,undefined);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/AD_ASTRA_STATIC_PREVIEW_CHECK_PASS/);
    assert.match(result.stdout,/graphicsAssets=18 graphicsDigest=[a-f0-9]{64} publicOutputDigest=[a-f0-9]{64}/);
    assert.ok(result.stdout.includes('target='+mode));
    assert.match(result.stdout,/productionAccepted=false/);
  }
});

test('release command refuses missing, stale and contradictory deployment bindings',()=>{
  const missing={...preview}; delete missing.VERCEL_ORG_ID;
  denied(check(missing),'GRAPHICS_DEPLOYMENT_TEAM_MISMATCH');
  denied(check({...preview,VERCEL_PROJECT_ID:'prj_p5ZKa0UsRpxtNU6hdNzvHvhZuOOc'}),'GRAPHICS_DEPLOYMENT_PROJECT_MISMATCH');
  denied(check({...preview,VERCEL_TARGET_ENV:'production'}),'GRAPHICS_DEPLOYMENT_TARGET_CONFLICT');
});

test('production build and explicit production check cannot accept local approval flags',()=>{
  const claimedApproval={GRAPHICS_PRODUCTION_ACCEPTED:'true',PUBLIC_PRIVACY_APPROVED:'true',AD_ASTRA_RELEASE_APPROVED:'true'};
  denied(check({...preview,...claimedApproval,VERCEL_ENV:'production',VERCEL_TARGET_ENV:'production'}),'GRAPHICS_PRODUCTION_ACCEPTANCE_UNVERIFIED');
  denied(check(claimedApproval,['--production']),'GRAPHICS_PRODUCTION_ACCEPTANCE_UNVERIFIED');
});

test('actual build rejects the previously accepted empty visual manifest and tampered media',()=>{
  // Change reads only in a subprocess: do not mutate the checkout during concurrent tests.
  for(const [target,expression,code] of [
    ['public/assets/visual-manifest.json','Buffer.from(JSON.stringify({assets:[]}))','GRAPHICS_PUBLIC_MANIFEST_HASH_MISMATCH'],
    ['public'+require('../config/graphics-artifacts.json').assets[0].path,'Buffer.concat([bytes,Buffer.from("tampered")])','GRAPHICS_ARTIFACT_HASH_MISMATCH']
  ]){
    const preload=`const fs=require('node:fs'),path=require('node:path');
      const read=fs.readFileSync;const target=path.resolve(${JSON.stringify(target)});
      fs.readFileSync=function(file,...rest){const bytes=read.call(this,file,...rest);
        return typeof file==='string'&&path.resolve(file)===target?${expression}:bytes;};
      require('./scripts/check-release.cjs');`;
    denied(check(preview,[],preload),code);
  }
});
