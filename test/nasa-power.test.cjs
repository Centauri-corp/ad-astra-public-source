'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildRequest,fetchPower,MAX_BYTES}=require('../lib/nasa-power.cjs');
const input={latitude:38.68,longitude:-121.08,start:'20240101',end:'20240102'};
const sample={header:{fill_value:-999},parameters:{ALLSKY_SFC_SW_DWN:{units:'kWh/m^2/day'},T2M:{units:'C'}},properties:{parameter:{ALLSKY_SFC_SW_DWN:{20240101:4,20240102:-999},T2M:{20240101:15,20240102:16}}}};
const mock=(value=sample)=>async()=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('fixed NASA endpoint and bounded dates',()=>{
 const {url,dates}=buildRequest(input);assert.equal(url.hostname,'power.larc.nasa.gov');assert.equal(url.searchParams.get('time-standard'),'UTC');assert.deepEqual(dates,['20240101','20240102']);
 for(const bad of [{latitude:91},{longitude:Infinity},{latitude:'38'},{start:'20240230'},{end:'20240301'},{end:'20230101'}])assert.throws(()=>buildRequest({...input,...bad}));
});
test('returns attributed evidence, units, checksum and explicit missing value',async()=>{
 const result=await fetchPower(input,{fetchImpl:mock()});
 assert.equal(result.source,'NASA POWER');assert.match(result.sha256,/^[a-f0-9]{64}$/);
 assert.equal(result.units.T2M,'C');assert.deepEqual(result.observations,[{date:'20240101',solar:4,temperature:15},{date:'20240102',solar:null,temperature:16}]);
});
test('fails closed on malformed, missing or negative solar observations',async()=>{
 const bad=structuredClone(sample);delete bad.properties.parameter.T2M['20240101'];await assert.rejects(fetchPower(input,{fetchImpl:mock(bad)}));
 bad.properties.parameter.T2M['20240101']=15;bad.properties.parameter.ALLSKY_SFC_SW_DWN['20240101']=-4;await assert.rejects(fetchPower(input,{fetchImpl:mock(bad)}));
 await assert.rejects(fetchPower(input,{fetchImpl:async()=>new Response('unavailable',{status:429})}));
});
test('rejects non-JSON or oversized body and forbids redirects',async()=>{
 await assert.rejects(fetchPower(input,{fetchImpl:async()=>new Response('x')}));
 await assert.rejects(fetchPower(input,{fetchImpl:async(url,opts)=>{assert.equal(opts.redirect,'error');return new Response('x'.repeat(MAX_BYTES+1),{headers:{'content-type':'application/json'}})}}));
});
