'use strict';
// Explicit operator invocation only; no cron, customer writes or provider spend.
const {fetchPower}=require('../lib/nasa-power.cjs');
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==4||args.slice(0,2).some(x=>!x.trim()))throw Error('usage: node scripts/nasa-power-evidence.cjs latitude longitude YYYYMMDD YYYYMMDD');
 const [latitude,longitude,start,end]=args;
 const evidence=await fetchPower({latitude:Number(latitude),longitude:Number(longitude),start,end});
 if(!evidence.observations.some(x=>x.solar!==null&&x.temperature!==null))throw Error('no_complete_observations');
 console.log(JSON.stringify(evidence));
}
main().catch(()=>{console.error('NASA POWER evidence retrieval failed; no pass recorded');process.exitCode=1;});
