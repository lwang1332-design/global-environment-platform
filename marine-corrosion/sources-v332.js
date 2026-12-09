import {number,delay,checkAbort} from './data-quality.js';
import {alignSeries,requestJson,SourceError,normalizeDirectCams as normalizeDirectCams330} from './sources-v330.js';
export * from './sources-v330.js';

export const CAMS_SO2_AUTO_URL='https://global-marine-corrosion-direct-v332.vercel.app/api/so2';

function configuredUrl(explicit){
  if(explicit)return explicit;
  try{const saved=globalThis.localStorage?.getItem('marineCamsSo2Url');if(saved)return saved}catch{}
  return globalThis.__MARINE_CAMS_SO2_URL__||CAMS_SO2_AUTO_URL;
}

function monthlyToHourly(data,baseTimes){
  const fields=['so2','ss1','ss2','ss3'],out={time:[...baseTimes],flags:{},fieldMeta:{}},byField={};
  for(const field of fields){
    const byMonth=new Map();
    for(let i=0;i<(data.time||[]).length;i++){
      const d=new Date(data.time[i]),v=number(data[field]?.[i]);
      if(Number.isFinite(d.getTime())&&v!==null)byMonth.set(d.getUTCMonth()+1,v);
    }
    byField[field]=baseTimes.map(t=>{const d=new Date(t);return Number.isFinite(d.getTime())?byMonth.get(d.getUTCMonth()+1)??null:null});
    out[field]=byField[field];
    out.flags[field]=out[field].map(v=>v===null?'MISSING':'DATA');
    out.fieldMeta[field]=field==='so2'
      ?{source:'CAMS EAC4 monthly reanalysis',unit:'kg/kg',originalUnit:data.units?.upstream||'kg kg**-1',unitBasis:'ADS API / lowest model level 60',resolution:data.resolution||'0.75° monthly mean',temporalHandling:'monthly mean expanded to each UTC hour of the same month'}
      :{source:'CAMS EAC4 monthly reanalysis',unit:'kg/kg',originalUnit:data.units?.[field]||data.units?.upstream||'kg kg**-1',unitBasis:'CAMS sea-salt mixing ratio at RH80',massBasis:'RH80 wet mass; dry-mass conversion factor 4.3 is applied once in the science model',sizeBin:field==='ss1'?'0.03–0.5 μm':field==='ss2'?'0.5–5 μm':'5–20 μm',resolution:data.resolution||'0.75° monthly mean',temporalHandling:'monthly mean expanded to each UTC hour of the same month'};
  }
  out.provenance={type:'DATA/REANALYSIS',source:'CAMS EAC4 monthly reanalysis',dataset:data.dataset,modelLevel:data.modelLevel,grid:data.grid||null,resolution:data.resolution,retrievedAt:data.retrievedAt,autoSo2:true,autoSeaSalt:true,seaSaltMassBasis:'RH80'};
  return out;
}

function forecastToHourly(data,baseTimes){
  const fields=['so2','ss1','ss2','ss3'],raw={time:data.time||[]};
  for(const field of fields)raw[field]=(data[field]||[]).map(v=>number(v));
  const a=alignSeries(baseTimes,raw,fields,{maxGapHours:6});
  a.fieldMeta={};
  for(const field of fields)a.fieldMeta[field]=field==='so2'
    ?{source:'CAMS Global atmospheric composition forecast',unit:'kg/kg',originalUnit:data.units?.upstream||'kg kg**-1',unitBasis:'ADS API / lowest model level 137',resolution:data.resolution||'~0.4° / 3 h',temporalHandling:'3 h CAMS forecast linearly aligned to platform hourly axis within bounded gaps'}
    :{source:'CAMS Global atmospheric composition forecast',unit:'kg/kg',originalUnit:data.units?.[field]||data.units?.upstream||'kg kg**-1',unitBasis:'CAMS sea-salt mixing ratio at RH80',massBasis:'RH80 wet mass; dry-mass conversion factor 4.3 is applied once in the science model',sizeBin:field==='ss1'?'0.03–0.5 μm':field==='ss2'?'0.5–5 μm':'5–20 μm',resolution:data.resolution||'~0.4° / 3 h',temporalHandling:'3 h CAMS forecast linearly aligned to platform hourly axis within bounded gaps'};
  a.provenance={type:'DATA/FORECAST',source:'CAMS Global atmospheric composition forecast',dataset:data.dataset,modelLevel:data.modelLevel,cycle:data.cycle,grid:data.grid||null,resolution:data.resolution,retrievedAt:data.retrievedAt,autoSo2:true,autoSeaSalt:true,seaSaltMassBasis:'RH80'};
  return a;
}

export async function fetchCamsSo2Auto({lat,lon,mode,year,baseTimes,signal,url,onProgress=()=>{},resumeJob=null}={}){
  if(!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||!['historical','current'].includes(mode)||!Array.isArray(baseTimes)||!baseTimes.length)throw new SourceError('INPUT','CAMS SO₂ Auto 输入无效');
  const endpoint=configuredUrl(url),payload={lat:Number(lat),lon:Number(lon),mode,...(mode==='historical'?{year:Number(year)}:{})};
  let response=await requestJson(resumeJob?`${endpoint}?job=${encodeURIComponent(resumeJob)}`:endpoint,{method:resumeJob?'GET':'POST',...(!resumeJob?{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{}),signal,timeout:30000,retries:0});
  const started=Date.now();
  while(response.status===202||['accepted','queued','running'].includes(String(response.data?.status||'').toLowerCase())){
    checkAbort(signal);
    const job=String(response.data?.jobId||'');
    if(!/^[A-Za-z0-9_-]{8,4096}$/.test(job))throw new SourceError('INVALID_RESPONSE','CAMS SO₂ Auto任务缺少有效编号');
    onProgress({status:response.data?.status||'running',jobId:job,cycle:response.data?.cycle||null,detail:'CAMS ADS正在准备SO₂数据'});
    if(Date.now()-started>300000){const e=new SourceError('PENDING','CAMS SO₂任务仍在准备，可重试继续');e.jobId=job;throw e}
    await delay(Math.max(2000,Math.min(10000,Number(response.data?.retryAfterSeconds||5)*1000)),signal);
    response=await requestJson(`${endpoint}?job=${encodeURIComponent(job)}`,{signal,timeout:30000,retries:0});
  }
  const data=response.data;
  if(!data?.configured)throw new SourceError('NOT_CONFIGURED',data?.error?.message||'CAMS SO₂ Auto服务未配置');
  if(!Array.isArray(data.time)||!Array.isArray(data.so2)||!data.time.length||data.time.length!==data.so2.length)throw new SourceError('INVALID_RESPONSE','CAMS SO₂ Auto未返回有效时间序列');
  for(const field of ['ss1','ss2','ss3'])if(data[field]!==undefined&&(!Array.isArray(data[field])||data[field].length!==data.time.length))throw new SourceError('INVALID_RESPONSE',`CAMS海盐${field}时间序列长度不一致`);
  return mode==='historical'?monthlyToHourly(data,baseTimes):forecastToHourly(data,baseTimes);
}

export function mergeAutoSo2(cams,auto){
  if(!auto?.time?.length)return cams;
  const n=auto.time.length,base=cams&&cams.time?.length===n?cams:{time:[...auto.time],flags:{},fieldMeta:{},provenance:{type:'EST',source:'Sea-salt Proxy'}};
  const out={...base,time:[...auto.time],flags:{...(base.flags||{})},fieldMeta:{...(base.fieldMeta||{})},provenance:{...(base.provenance||{}),type:'MIXED',source:[base.provenance?.source,auto.provenance?.source].filter(Boolean).join(' + '),autoCams: auto.provenance}};
  out.sourceByIndex={...(base.sourceByIndex||{})};
  for(const field of ['so2','ss1','ss2','ss3']){
    const autoValues=auto[field]||Array(n).fill(null),baseValues=base[field]?.length===n?base[field]:Array(n).fill(null);
    out[field]=autoValues.map((v,i)=>number(baseValues[i])!==null?baseValues[i]:v);
    out.flags[field]=out[field].map((v,i)=>number(v)===null?'MISSING':number(baseValues[i])!==null?(base.flags?.[field]?.[i]||'DATA'):(auto.flags?.[field]?.[i]||'DATA'));
    out.fieldMeta[field]={...(auto.fieldMeta?.[field]||base.fieldMeta?.[field]||{})};
    out.sourceByIndex[field]=out[field].map((v,i)=>number(v)===null?'MISSING':number(baseValues[i])!==null?(base.sourceByIndex?.[field]?.[i]||base.provenance?.source||'Direct'):(auto.provenance?.source||'CAMS ADS Auto'));
  }
  out.autoSo2=auto.provenance;
  out.autoSeaSalt=auto.provenance;
  return out;
}

export const CMEMS_AUTO_URL='https://global-marine-corrosion-direct-v332.vercel.app/api/cmems';

export async function fetchCmemsOcean({lat,lon,mode,year,baseTimes,signal,url=CMEMS_AUTO_URL}={}){
  if(!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||!['historical','current'].includes(mode)||!Array.isArray(baseTimes)||!baseTimes.length)throw new SourceError('INPUT','CMEMS输入无效');
  const payload={lat:Number(lat),lon:Number(lon),mode,...(mode==='historical'?{year:Number(year)}:{})};
  const {data}=await requestJson(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal,timeout:240000,retries:0});
  if(data?.configured!==true)throw new SourceError(data?.error?.code||'NOT_CONFIGURED',data?.error?.message||'CMEMS服务未配置');
  if(!Array.isArray(data.time)||!data.time.length)throw new SourceError('INVALID_RESPONSE','CMEMS未返回时间轴');
  for(const field of ['salinity','sst'])if(!Array.isArray(data[field])||data[field].length!==data.time.length)throw new SourceError('INVALID_RESPONSE',`CMEMS ${field}时间序列无效`);
  const aligned=alignSeries(baseTimes,{time:data.time,salinity:data.salinity,sst:data.sst},['salinity','sst'],{maxGapHours:36,fieldGapHours:{salinity:36,sst:36}});
  aligned.fieldMeta={
    salinity:{source:data.source||'Copernicus Marine',unit:'PSU',originalUnit:data.units?.salinity||'上游元数据未提供',resolution:data.temporalResolution||'daily',grid:data.grid||null,temporalHandling:'daily values aligned to hourly axis within 36 h; no extrapolation'},
    sst:{source:data.source||'Copernicus Marine',unit:'°C',originalUnit:data.units?.sst||'上游元数据未提供',resolution:data.temporalResolution||'daily',grid:data.grid||null,temporalHandling:data.surfaceTemperatureBasis||'uppermost model-layer temperature'}
  };
  aligned.provenance={type:mode==='historical'?'REANALYSIS':'FORECAST',source:data.source||'Copernicus Marine',product:data.product,dataset:data.dataset,grid:data.grid||null,resolution:data.temporalResolution||'daily',depthM:data.grid?.depthM??null,retrievedAt:data.retrievedAt,surfaceTemperatureBasis:data.surfaceTemperatureBasis||null};
  aligned.originalData={time:data.time,values:{salinity:data.salinity,sst:data.sst},units:data.units};
  return aligned;
}

export function normalizeDirectCams(c,t){return normalizeDirectCams330(c,t);}
