import {number,delay,checkAbort} from './data-quality.js';
import {alignSeries,requestJson,SourceError,normalizeDirectCams as normalizeDirectCams330} from './sources-v330.js';
export * from './sources-v330.js';

export const CAMS_SO2_AUTO_URL='https://global-marine-corrosion-direct-v332.vercel.app/api/so2';
const CAMS_FIELDS=['so2','ss1','ss2','ss3'];

function configuredUrl(explicit){
  if(explicit)return explicit;
  try{const saved=globalThis.localStorage?.getItem('marineCamsSo2Url');if(saved)return saved}catch{}
  return globalThis.__MARINE_CAMS_SO2_URL__||CAMS_SO2_AUTO_URL;
}

function monthlyToHourly(data,baseTimes){
  const expectedMonths=new Set(baseTimes.map(t=>new Date(t).toISOString().slice(0,7))),out={time:[...baseTimes],flags:{},fieldMeta:{}};
  for(const field of CAMS_FIELDS){
    const valuesByMonth=new Map(),seenMonths=new Set(),duplicateMonths=new Set();
    let sourceSampleCount=0;
    for(let i=0;i<(data.time||[]).length;i++){
      const d=new Date(data.time[i]);if(!Number.isFinite(d.getTime()))continue;
      const key=d.toISOString().slice(0,7);if(!expectedMonths.has(key))continue;
      sourceSampleCount++;
      if(seenMonths.has(key)){duplicateMonths.add(key);valuesByMonth.delete(key);continue}
      seenMonths.add(key);
      const v=number(data[field]?.[i]);if(v!==null)valuesByMonth.set(key,v);
    }
    for(const key of duplicateMonths)valuesByMonth.delete(key);
    const series=baseTimes.map(t=>{const d=new Date(t);return Number.isFinite(d.getTime())?valuesByMonth.get(d.toISOString().slice(0,7))??null:null});
    const missingMonths=[...expectedMonths].filter(key=>!valuesByMonth.has(key)).sort();
    const validSampleCount=valuesByMonth.size,expectedSampleCount=expectedMonths.size;
    const sourceCoveragePercent=expectedSampleCount?100*validSampleCount/expectedSampleCount:0;
    const effectiveTimeCoveragePercent=series.length?100*series.filter(v=>number(v)!==null).length/series.length:0;
    out[field]=series;out.flags[field]=series.map(v=>v===null?'MISSING':'DATA');
    out.fieldMeta[field]={
      source:'CAMS EAC4 monthly reanalysis',unit:'kg/kg',
      originalUnit:data.units?.upstreamByField?.[field]||data.units?.upstream||'kg kg**-1',
      unitBasis:'CAMS ADS NetCDF variable metadata',resolution:data.resolution||'0.75° monthly mean',
      sourceTemporalResolution:'monthly',sourceSampleCount,validSampleCount,expectedSampleCount,
      sourceCoveragePercent,effectiveTimeCoveragePercent,missingMonths,
      duplicateMonthCount:duplicateMonths.size,
      temporalHandling:'monthly mean aligned to each UTC hour of the matching YYYY-MM; hourly expansion is not an hourly observation',
      ...(field.startsWith('ss')?{referenceRhPercent:80,massBasis:'wet sea-salt mass at RH80; model converts /4.3 to dry salt',sizeBasis:'CAMS bin boundaries defined at RH80',dryMassFactor:4.3,radiusRatio80ToDry:1.99}:{})
    };
  }
  out.provenance={
    type:'DATA/REANALYSIS',source:'CAMS EAC4 monthly reanalysis',dataset:data.dataset,
    modelLevel:data.modelLevel,grid:data.grid||null,resolution:data.resolution,
    retrievedAt:data.retrievedAt||null,sourceTemporalResolution:'monthly',
    seaSaltMassBasis:'RH80',
    sourceCoverageByField:Object.fromEntries(CAMS_FIELDS.map(f=>[f,out.fieldMeta[f].sourceCoveragePercent])),
    autoCams:true
  };
  return out;
}

function forecastToHourly(data,baseTimes){
  const raw={time:data.time||[]};
  for(const field of CAMS_FIELDS)raw[field]=(Array.isArray(data[field])?data[field]:Array(raw.time.length).fill(null)).map(v=>number(v));
  const a=alignSeries(baseTimes,raw,CAMS_FIELDS,{maxGapHours:6});
  const expectedSampleCount=41;
  a.fieldMeta={};
  for(const field of CAMS_FIELDS){
    const validSampleCount=raw[field].filter(v=>number(v)!==null).length;
    const sourceCoveragePercent=Math.min(100,100*validSampleCount/expectedSampleCount);
    const effectiveTimeCoveragePercent=a[field]?.length?100*a[field].filter(v=>number(v)!==null).length/a[field].length:0;
    a.fieldMeta[field]={
      source:'CAMS Global atmospheric composition forecast',unit:'kg/kg',
      originalUnit:data.units?.upstreamByField?.[field]||data.units?.upstream||'kg kg**-1',
      unitBasis:'CAMS ADS NetCDF variable metadata',resolution:data.resolution||'~0.4° / 3 h',
      sourceTemporalResolution:'3-hour',sourceSampleCount:raw.time.length,validSampleCount,
      expectedSampleCount,sourceCoveragePercent,effectiveTimeCoveragePercent,
      expectedForecastHours:120,expectedIntervalHours:3,
      temporalHandling:'3 h CAMS forecast aligned to platform hourly axis within bounded gaps; no extrapolation',
      ...(field.startsWith('ss')?{referenceRhPercent:80,massBasis:'wet sea-salt mass at RH80; model converts /4.3 to dry salt',sizeBasis:'CAMS bin boundaries defined at RH80',dryMassFactor:4.3,radiusRatio80ToDry:1.99}:{})
    };
  }
  a.provenance={
    type:'DATA/FORECAST',source:'CAMS Global atmospheric composition forecast',
    dataset:data.dataset,modelLevel:data.modelLevel,cycle:data.cycle,grid:data.grid||null,
    resolution:data.resolution,retrievedAt:data.retrievedAt,sourceTemporalResolution:'3-hour',
    sourceCoverageByField:Object.fromEntries(CAMS_FIELDS.map(f=>[f,a.fieldMeta[f].sourceCoveragePercent])),
    seaSaltMassBasis:'RH80',autoCams:true
  };
  return a;
}

export async function fetchCamsSo2Auto({lat,lon,mode,year,baseTimes,signal,url,onProgress=()=>{},resumeJob=null}={}){
  if(!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||!['historical','current'].includes(mode)||!Array.isArray(baseTimes)||!baseTimes.length)throw new SourceError('INPUT','CAMS Auto 输入无效');
  const endpoint=configuredUrl(url),payload={lat:Number(lat),lon:Number(lon),mode,...(mode==='historical'?{year:Number(year)}:{})};
  const firstUrl=resumeJob?endpoint+'?job='+encodeURIComponent(resumeJob):endpoint;
  let response=await requestJson(firstUrl,{method:resumeJob?'GET':'POST',...(!resumeJob?{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{}),signal,timeout:30000,retries:0});
  const started=Date.now();
  while(response.status===202||['accepted','queued','running'].includes(String(response.data?.status||'').toLowerCase())){
    checkAbort(signal);
    const job=String(response.data?.jobId||'');
    if(!/^[A-Za-z0-9_-]{8,4096}$/.test(job))throw new SourceError('INVALID_RESPONSE','CAMS Auto任务缺少有效编号');
    onProgress({status:response.data?.status||'running',jobId:job,cycle:response.data?.cycle||null,detail:'CAMS ADS正在准备SO₂与海盐三粒径数据'});
    if(Date.now()-started>300000){const e=new SourceError('PENDING','CAMS任务仍在准备，可重试继续');e.jobId=job;throw e}
    await delay(Math.max(2000,Math.min(10000,Number(response.data?.retryAfterSeconds||5)*1000)),signal);
    response=await requestJson(endpoint+'?job='+encodeURIComponent(job),{signal,timeout:30000,retries:0});
  }
  const data=response.data;
  if(!data?.configured)throw new SourceError('NOT_CONFIGURED',data?.error?.message||'CAMS ADS服务未配置');
  if(!Array.isArray(data.time)||!Array.isArray(data.so2)||!data.time.length||data.time.length!==data.so2.length)throw new SourceError('INVALID_RESPONSE','CAMS Auto未返回有效SO₂时间序列');
  const normalized={...data};
  for(const field of CAMS_FIELDS){
    if(normalized[field]===undefined)normalized[field]=Array(data.time.length).fill(null);
    if(!Array.isArray(normalized[field])||normalized[field].length!==data.time.length)throw new SourceError('INVALID_RESPONSE','CAMS '+field+'时间和值数量不一致');
  }
  return mode==='historical'?monthlyToHourly(normalized,baseTimes):forecastToHourly(normalized,baseTimes);
}

export function mergeAutoSo2(cams,auto){
  if(!auto?.time?.length)return cams;
  const n=auto.time.length,base=cams&&cams.time?.length===n?cams:{time:[...auto.time],flags:{},fieldMeta:{},provenance:{type:'EST',source:'Sea-salt Proxy (CAMS Auto fields pending)'}};
  const fields=CAMS_FIELDS.filter(field=>Array.isArray(auto[field]));
  const mergedFlags={...(base.flags||{})},mergedMeta={...(base.fieldMeta||{})},merged={...base,time:[...auto.time]};
  for(const field of fields){
    const autoValues=auto[field],baseValues=Array.isArray(base[field])?base[field]:Array(n).fill(null);
    const autoHasAny=autoValues.some(v=>number(v)!==null);
    if(!autoHasAny&&Array.isArray(base[field]))continue;
    merged[field]=autoValues.map((v,i)=>number(v)!==null?v:(number(baseValues[i])!==null?baseValues[i]:null));
    mergedFlags[field]=merged[field].map((v,i)=>number(autoValues[i])!==null?(auto.flags?.[field]?.[i]||'DATA'):(number(baseValues[i])!==null?(base.flags?.[field]?.[i]||'RAW'):'MISSING'));
    const baseMeta=base.fieldMeta?.[field]||{},autoMeta=auto.fieldMeta?.[field]||{};
    mergedMeta[field]={
      ...baseMeta,...autoMeta,
      source:[baseMeta.source,autoMeta.source].filter(Boolean).join(' + ')||auto.provenance?.source||'CAMS Auto',
      effectiveTimeCoveragePercent:merged[field].length?100*merged[field].filter(v=>number(v)!==null).length/merged[field].length:0,
      sourceCoverageBySource:{...(baseMeta.sourceCoverageBySource||{}),...(autoMeta.sourceCoveragePercent!==undefined?{camsAuto: autoMeta.sourceCoveragePercent}:{})}
    };
  }
  merged.flags=mergedFlags;merged.fieldMeta=mergedMeta;
  merged.provenance={...(base.provenance||{}),type:'MIXED',source:[base.provenance?.source,auto.provenance?.source].filter(Boolean).join(' + '),camsAuto:auto.provenance};
  merged.sourceByIndex={...(base.sourceByIndex||{})};
  for(const field of fields){const baseValues=Array.isArray(base[field])?base[field]:Array(n).fill(null);merged.sourceByIndex[field]=merged[field].map((v,i)=>number(v)===null?'MISSING':number(auto[field][i])!==null?(auto.provenance?.source||'CAMS Auto'):(base.sourceByIndex?.[field]?.[i]||base.provenance?.source||'Direct'))}
  merged.autoCams=auto.provenance;
  return merged;
}

export function normalizeDirectCams(c,t){return normalizeDirectCams330(c,t);}
