import {number,stableStringify,checkAbort} from './data-quality.js';
import {RunCoordinator as RunCoordinator330,DataCache,abortable,computeInWorker,mergeEnvironments} from './run-controller-v330.js';
import {fetchCamsSo2Auto,mergeAutoSo2,fetchCmemsOcean} from './sources-v332.js';

export {DataCache,abortable,computeInWorker,mergeEnvironments};
export const DATA_VERSION='3.3.3';

function coverage(series){
  if(!series?.time?.length)return 0;
  return (series.so2||[]).filter(v=>number(v)!==null).length/series.time.length;
}
function seaSaltCoverage(series){
  if(!series?.time?.length)return 0;
  const ratios=['ss1','ss2','ss3'].map(k=>(series[k]||[]).filter(v=>number(v)!==null).length/series.time.length);
  return Math.min(...ratios);
}
function mergeCmemsOcean(base,cmems){
  if(!cmems?.time?.length)return base;
  const n=cmems.time.length,out={...(base||{}),time:[...cmems.time],salinity:[...(cmems.salinity||Array(n).fill(null))],sst:[...(cmems.sst||Array(n).fill(null))]};
  out.flags={...(base?.flags||{}),salinity:[...(cmems.flags?.salinity||Array(n).fill('MISSING'))],sst:[...(cmems.flags?.sst||Array(n).fill('MISSING'))]};
  out.fieldMeta={...(base?.fieldMeta||{}),...(cmems.fieldMeta||{})};
  out.sourceByIndex={...(base?.sourceByIndex||{}),salinity:[...(cmems.salinity||Array(n).fill(null))].map(v=>number(v)===null?'MISSING':cmems.provenance?.source||'CMEMS'),sst:[...(cmems.sst||Array(n).fill(null))].map(v=>number(v)===null?'MISSING':cmems.provenance?.source||'CMEMS')};
  out.provenance={...(base?.provenance||{}),type:'MIXED',source:[base?.provenance?.source,cmems.provenance?.source].filter(Boolean).join(' + '),cmems:cmems.provenance};
  out.cmems=cmems.provenance;
  return out;
}

export class RunCoordinator extends RunCoordinator330{
  constructor(options={}){
    const {camsSo2Auto,cmemsAuto,...base}=options;
    super(base);
    this.camsSo2Auto=camsSo2Auto||fetchCamsSo2Auto;\n    this.cmemsAuto=cmemsAuto||fetchCmemsOcean;
  }

  async environment(snapshot,year,signal,emit,options={}){
    const env=await super.environment(snapshot,year,signal,emit,options);
    checkAbort(signal);
    const {latitude:lat,longitude:lon,mode}=snapshot.cfg;
    const cacheKey='cams-so2|'+stableStringify({v:DATA_VERSION,lat,lon,mode,year:year||null,axisStart:env.weather.time[0],axisEnd:env.weather.time.at(-1)});
    const jobKey='cams-so2-job|'+cacheKey;
    let so2=!options.fresh&&await this.cache.get(cacheKey),so2Error=null;
    if(!so2){
      if(options.fresh){await this.cache.delete(cacheKey);await this.cache.delete(jobKey)}
      const resume=!options.fresh&&await this.cache.get(jobKey);
      emit({stage:'cams-so2',year,detail:resume?.jobId?'继续已有CAMS ADS SO₂任务':mode==='historical'?'CAMS EAC4：提交月平均SO₂任务':'CAMS Forecast：提交最低模式层SO₂任务'});
      try{
        so2=await this.camsSo2Auto({lat,lon,mode,year,baseTimes:env.weather.time,signal,resumeJob:resume?.jobId||null,onProgress:ev=>{emit({stage:'cams-so2',year,...ev});if(ev.jobId)this.cache.put(jobKey,{jobId:ev.jobId},86400000).catch(()=>{})}});
        const ttl=mode==='historical'?30*86400000:3*3600000;
        await this.cache.put(cacheKey,so2,ttl);await this.cache.delete(jobKey);
      }catch(e){
        if(e.name==='AbortError')throw e;
        if(e.jobId)await this.cache.put(jobKey,{jobId:e.jobId},86400000);
        so2Error={code:e.code||'CAMS_SO2_UNAVAILABLE',message:e.message,...(e.jobId?{jobId:e.jobId}:{})};
        emit({stage:'cams-so2',year,detail:e.code==='PENDING'?'CAMS SO₂任务仍在ADS队列；下次计算将继续该任务':'CAMS SO₂ Auto不可用；不制造Pd，保持L1并允许人工Pc/Pd',status:'warn'});
      }
    }else emit({stage:'cams-so2',year,detail:'已复用CAMS SO₂ Auto缓存',cached:true});

    if(so2){env.cams=mergeAutoSo2(env.cams,so2);env.revision+='|so2-'+(so2.provenance?.retrievedAt||Date.now());}
    const ratio=coverage(env.cams),saltRatio=seaSaltCoverage(env.cams);
    const saltFields=Object.fromEntries(['ss1','ss2','ss3'].map(k=>[k,env.cams?.time?.length?(env.cams[k]||[]).filter(v=>number(v)!==null).length/env.cams.time.length:0]));
    const saltError=saltRatio>=.95?null:{code:'CAMS_SEA_SALT_INCOMPLETE',message:'CAMS三粒径海盐Bin未全部达到95%有效覆盖；不得将SO₂成功等同于海盐数据成功'};
    env.services={...(env.services||{}),camsSeaSalt:{
      configured:env.cams?.time?.length?true:so2Error?.code==='NOT_CONFIGURED'?false:null,
      status:saltRatio>=.95?'valid_data':saltRatio>0?'partial_data':so2Error?.code==='PENDING'?'pending':'missing',
      dataAvailable:saltRatio>=.95,
      coveragePercent:100*saltRatio,
      fieldCoverage:Object.fromEntries(Object.entries(saltFields).map(([k,v])=>[k,100*v])),
      source:env.cams?.provenance?.source||'CAMS EAC4 / Forecast',
      dataset:env.cams?.provenance?.dataset||null,
      modelLevel:env.cams?.provenance?.modelLevel||null,
      retrievedAt:env.cams?.provenance?.retrievedAt||null,
      error:saltRatio>=.95?null:saltError,
      massBasis:'CAMS sea-salt mixing ratio at RH80; dry-mass conversion /4.3 remains in V3.3.0 science model'
    },camsSo2:{
      configured:env.cams?.time?.length?true:so2Error?.code==='NOT_CONFIGURED'?false:null,
      status:ratio>=.95?'valid_data':ratio>0?'partial_data':so2Error?.code==='PENDING'?'pending':'missing',
      dataAvailable:ratio>=.95,
      coveragePercent:100*ratio,
      source:env.cams?.provenance?.source||'CAMS SO₂ Auto',
      dataset:env.cams?.provenance?.dataset||null,
      modelLevel:env.cams?.provenance?.modelLevel||null,
      retrievedAt:env.cams?.provenance?.retrievedAt||null,
      error:ratio>=.95?null:so2Error,
      policy:'缺失时保持MISSING；不恢复Pd=1固定Fallback；ADS长任务可恢复续跑'
    }};
    const cmemsCacheKey='cmems|'+stableStringify({v:DATA_VERSION,lat,lon,mode,year:year||null,axisStart:env.weather.time[0],axisEnd:env.weather.time.at(-1)});
    let cmems=!options.fresh&&await this.cache.get(cmemsCacheKey),cmemsError=null;
    if(!cmems){
      if(options.fresh)await this.cache.delete(cmemsCacheKey);
      emit({stage:'cmems',year,detail:'CMEMS：获取海水盐度及近表层温度日数据'});
      try{
        cmems=await this.cmemsAuto({lat,lon,mode,year,baseTimes:env.weather.time,signal});
        await this.cache.put(cmemsCacheKey,cmems,mode==='historical'?30*86400000:3*3600000);
      }catch(e){
        if(e.name==='AbortError')throw e;
        cmemsError={code:e.code||'CMEMS_UNAVAILABLE',message:e.message};
        emit({stage:'cmems',year,detail:e.code==='NOT_CONFIGURED'?'CMEMS账号凭据未配置；保持MISSING': 'CMEMS数据不可用；保持MISSING，不以海浪预报代替盐度/海温',status:'warn'});
      }
    }else emit({stage:'cmems',year,detail:'已复用CMEMS数据缓存',cached:true});
    if(cmems){
      env.ocean=mergeCmemsOcean(env.ocean,cmems);
      env.revision+='|cmems-'+(cmems.provenance?.retrievedAt||Date.now());
    }
    const cmemsFields=['salinity','sst'];
    const cmemsFieldCoverage=Object.fromEntries(cmemsFields.map(k=>[k,cmems?.time?.length?(cmems[k]||[]).filter(v=>number(v)!==null).length/cmems.time.length:0]));
    const cmemsRatio=Math.min(...Object.values(cmemsFieldCoverage));
    const priorCmems=env.services?.cmems||{};
    env.services={...(env.services||{}),cmems:{
      configured:cmems?true:cmemsError?.code==='NOT_CONFIGURED'?false:null,
      status:cmemsRatio>=.95?'valid_data':cmemsRatio>0?'partial_data':'missing',
      dataAvailable:cmemsRatio>=.95,
      coveragePercent:100*cmemsRatio,
      fieldCoverage:Object.fromEntries(Object.entries(cmemsFieldCoverage).map(([k,v])=>[k,100*v])),
      directStatus:priorCmems.directStatus||priorCmems.status||'unavailable',
      route:cmems?'cmems-api':'missing',
      source:cmems?.provenance?.source||'CMEMS无有效数据',
      product:cmems?.provenance?.product||null,
      dataset:cmems?.provenance?.dataset||null,
      grid:cmems?.provenance?.grid||null,
      retrievedAt:cmems?.provenance?.retrievedAt||null,
      error:cmemsRatio>=.95?null:(cmemsError||{code:'CMEMS_INCOMPLETE',message:'盐度和近表层温度未同时达到95%有效覆盖'})
    }};
    env.retrievedAt=new Date().toISOString();
    return env;
  }
}
