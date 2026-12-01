'use strict';
// Internal science source adapter. Not a public route or model execution authority.
const {createHash}=require('node:crypto');
const ENDPOINT='https://power.larc.nasa.gov/api/temporal/daily/point';
const PARAMETERS=['ALLSKY_SFC_SW_DWN','T2M'];
const MAX_BYTES=256*1024;
function day(value) {
  if(typeof value!=='string'||!/^\d{8}$/.test(value)) throw Error('invalid_date');
  const iso=value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6,8);
  const t=Date.parse(iso+'T00:00:00Z');
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==iso) throw Error('invalid_date');
  return t;
}
function buildRequest({latitude,longitude,start,end}) {
  if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180) throw Error('invalid_coordinates');
  const first=day(start),last=day(end);
  if(first>last||last-first>30*86400000||last>=Date.now()) throw Error('invalid_date_range');
  const url=new URL(ENDPOINT);
  url.search=new URLSearchParams({parameters:PARAMETERS.join(','),community:'RE',latitude:String(latitude),longitude:String(longitude),start,end,format:'JSON', 'time-standard':'UTC'});
  const dates=[];
  for(let t=first;t<=last;t+=86400000) dates.push(new Date(t).toISOString().slice(0,10).replaceAll('-',''));
  return {url,dates};
}
async function read(response) {
  if(!response.ok||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')||Number(response.headers.get('content-length'))>MAX_BYTES||!response.body) throw Error('nasa_source_unavailable');
  const reader=response.body.getReader(); let size=0;const chunks=[];
  try {for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();throw Error('nasa_source_unavailable');}chunks.push(value);}}finally{reader.releaseLock();}
  return Buffer.concat(chunks);
}
async function fetchPower(input,{fetchImpl=fetch}={}) {
  const {url,dates}=buildRequest(input);
  const response=await fetchImpl(url,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  const bytes=await read(response);
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const fill=data.header?.fill_value;
  const series=data.properties?.parameter;
  if(!series||!Number.isFinite(fill))throw Error('invalid_nasa_payload');
  const units={};
  for(const p of PARAMETERS){
    const unit=data.parameters?.[p]?.units;
    if(typeof unit!=='string'||!unit.trim()||unit.length>80||!series[p]||typeof series[p]!=='object')throw Error('invalid_nasa_payload');
    units[p]=unit;
  }
  function measurement(p,date){
    if(!Object.hasOwn(series[p],date))throw Error('invalid_nasa_payload');
    const n=series[p][date];
    if(!Number.isFinite(n))throw Error('invalid_nasa_payload');
    if(n===fill)return null;
    if(p==='ALLSKY_SFC_SW_DWN'&&n<0)throw Error('invalid_nasa_payload');
    return n;
  }
  const observations=dates.map(date=>({date,solar:measurement(PARAMETERS[0],date),temperature:measurement(PARAMETERS[1],date)}));
  return {source:'NASA POWER',sourceUrl:url.href,retrievedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),units,observations,notice:'Historical gridded estimates; not a site survey, live forecast, bankable yield estimate or NASA endorsement.'};
}
module.exports={buildRequest,fetchPower,MAX_BYTES};
