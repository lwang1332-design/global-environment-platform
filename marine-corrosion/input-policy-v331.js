import {DEFAULTS,doseResponse,corrosionClass,toTable2CorrosionRate} from './model-v330.js';

export const APP_VERSION='1.0.0';
export const SCIENCE_MODEL_VERSION='1.0.0';
export const INPUT_STORAGE_KEY='marineV1Inputs';
export const APPLIED_HASH_KEY='marineV1AppliedHash';

const num=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null};
const bool=v=>v===true||v==='true'||v===1||v==='1';
const evidenceDays=(start,end)=>{const a=Date.parse(start||''),b=Date.parse(end||'');return Number.isFinite(a)&&Number.isFinite(b)&&b>a?(b-a)/86400000:null};
const hasAny=(...values)=>values.some(v=>v!==null&&v!==undefined&&String(v).trim()!==''&&v!==false);

export function normalizeV331Inputs(raw={}){
  const mode=['auto','pc','pd'].includes(raw.so2Mode)?raw.so2Mode:'auto';
  return {
    so2Mode:mode,so2Pc:num(raw.so2Pc),so2Pd:num(raw.so2Pd),isoSd:num(raw.isoSd),
    so2EvidenceMethod:['ISO9225_PC','ISO9225_PD','OTHER_DOCUMENTED'].includes(raw.so2EvidenceMethod)?raw.so2EvidenceMethod:'',
    so2PeriodStart:String(raw.so2PeriodStart||''),so2PeriodEnd:String(raw.so2PeriodEnd||''),
    so2EvidenceRef:String(raw.so2EvidenceRef||''),so2EvidenceVerified:bool(raw.so2EvidenceVerified),
    sdEvidenceMethod:['ISO9225_WET_CANDLE','OTHER_DOCUMENTED'].includes(raw.sdEvidenceMethod)?raw.sdEvidenceMethod:'',
    sdPeriodStart:String(raw.sdPeriodStart||''),sdPeriodEnd:String(raw.sdPeriodEnd||''),
    sdEvidenceRef:String(raw.sdEvidenceRef||''),sdEvidenceVerified:bool(raw.sdEvidenceVerified),
    gisEnabled:bool(raw.gisEnabled),gisDistanceToCoastKm:num(raw.gisDistanceToCoastKm),
    gisUpwindSeaDistanceKm:num(raw.gisUpwindSeaDistanceKm),gisFetchKm:num(raw.gisFetchKm),
    wetEnabled:bool(raw.wetEnabled),wetRatePerMm:num(raw.wetRatePerMm),wetHeightM:num(raw.wetHeightM),initialSurfaceClMgM2:num(raw.initialSurfaceClMgM2)
  };
}

export function measurementEvidenceReady(evidence,kind){
  if(!evidence||evidence.verified!==true||!String(evidence.recordId||'').trim())return false;
  const days=evidenceDays(evidence.periodStart,evidence.periodEnd);
  if(days===null||days<365)return false;
  if(kind==='so2')return ['ISO9225_PC','ISO9225_PD'].includes(evidence.method);
  if(kind==='chloride')return evidence.method==='ISO9225_WET_CANDLE';
  return false;
}

export function validateV331Inputs(raw={}){
  const x=normalizeV331Inputs(raw),errors=[];
  const inRange=(v,a,b)=>v===null||(v>=a&&v<=b);
  const so2EvidenceEntered=hasAny(x.so2EvidenceMethod,x.so2PeriodStart,x.so2PeriodEnd,x.so2EvidenceRef,x.so2EvidenceVerified);
  const sdEvidenceEntered=hasAny(x.sdEvidenceMethod,x.sdPeriodStart,x.sdPeriodEnd,x.sdEvidenceRef,x.sdEvidenceVerified);
  if(x.so2Mode==='pc'&&!inRange(x.so2Pc,0,2000))errors.push('SO₂ Pc需为0～2000 μg/m³');
  if(x.so2Mode==='pc'&&x.so2Pc===null)errors.push('已选择SO₂ Pc人工输入，请填写浓度');
  if(x.so2Mode==='pd'&&!inRange(x.so2Pd,0,1000))errors.push('SO₂ Pd需为0～1000 mg/(m²·d)');
  if(x.so2Mode==='pd'&&x.so2Pd===null)errors.push('已选择SO₂ Pd人工输入，请填写沉降率');
  if(!inRange(x.isoSd,0,5000))errors.push('ISO 9225 Sd需为0～5000 mg/(m²·d)');
  if(so2EvidenceEntered){
    if(x.so2Mode==='auto')errors.push('CAMS模型数据不能作为现场SO₂实测证据；请改用人工Pc/Pd并填写检测记录');
    const expected=x.so2Mode==='pc'?'ISO9225_PC':x.so2Mode==='pd'?'ISO9225_PD':'';
    if(x.so2EvidenceMethod!==expected)errors.push('SO₂证据方法必须与输入方式一致（Pc或Pd）');
    const days=evidenceDays(x.so2PeriodStart,x.so2PeriodEnd);
    if(days===null||days<365)errors.push('SO₂实测统计期间应覆盖至少360天');
    if(!x.so2EvidenceRef.trim())errors.push('请填写SO₂原始检测报告编号或数据记录ID');
    if(!x.so2EvidenceVerified)errors.push('请确认已核对SO₂原始检测报告及单位');
  }
  if(sdEvidenceEntered){
    const days=evidenceDays(x.sdPeriodStart,x.sdPeriodEnd);
    if(!['ISO9225_WET_CANDLE','OTHER_DOCUMENTED'].includes(x.sdEvidenceMethod))errors.push('请选择Cl⁻检测方法');
    if(days===null||days<365)errors.push('Cl⁻实测统计期间应覆盖至少360天');
    if(!x.sdEvidenceRef.trim())errors.push('请填写Cl⁻原始检测报告编号或数据记录ID');
    if(!x.sdEvidenceVerified)errors.push('请确认已核对Cl⁻原始检测报告及单位');
  }
  if(x.gisEnabled){
    if(!inRange(x.gisUpwindSeaDistanceKm,0,2000)||x.gisUpwindSeaDistanceKm===null)errors.push('GIS上风向海距需为0～2000 km');
    if(!inRange(x.gisFetchKm,0,2000)||x.gisFetchKm===null)errors.push('GIS有效Fetch需为0～2000 km');
    if(!inRange(x.gisDistanceToCoastKm,0,2000))errors.push('GIS最近距海需为0～2000 km');
  }
  if(x.wetEnabled){
    if(!inRange(x.wetRatePerMm,1e-8,100)||x.wetRatePerMm===null)errors.push('Wet清除系数需为1e-8～100 mm⁻¹');
    if(!inRange(x.wetHeightM,.1,10000)||x.wetHeightM===null)errors.push('Wet有效气柱高度需为0.1～10000 m');
  }
  if(!inRange(x.initialSurfaceClMgM2,0,100000))errors.push('初始表面Cl⁻库存需为0～100000 mg/m²');
  return {inputs:x,errors,valid:errors.length===0};
}

export function deriveManagedOverrides(raw,current={}){
  const x=normalizeV331Inputs(raw),next={...current};
  delete next.so2Dep;delete next.isoChlorideDep;delete next.so2DepEvidence;delete next.isoChlorideEvidence;
  if(x.so2Mode==='pc'&&x.so2Pc!==null)next.so2Dep=x.so2Pc*(DEFAULTS.isoSo2ConcentrationFactor??0.8);
  if(x.so2Mode==='pd'&&x.so2Pd!==null)next.so2Dep=x.so2Pd;
  if(x.isoSd!==null)next.isoChlorideDep=x.isoSd;
  if(x.so2Mode!=='auto'&&hasAny(x.so2EvidenceMethod,x.so2PeriodStart,x.so2PeriodEnd,x.so2EvidenceRef,x.so2EvidenceVerified)){
    next.so2DepEvidence={method:x.so2EvidenceMethod,periodStart:x.so2PeriodStart,periodEnd:x.so2PeriodEnd,recordId:x.so2EvidenceRef,verified:x.so2EvidenceVerified,inputMode:x.so2Mode,conversionFactor:x.so2Mode==='pc'?(DEFAULTS.isoSo2ConcentrationFactor??0.8):1};
  }
  if(x.isoSd!==null&&hasAny(x.sdEvidenceMethod,x.sdPeriodStart,x.sdPeriodEnd,x.sdEvidenceRef,x.sdEvidenceVerified)){
    next.isoChlorideEvidence={method:x.sdEvidenceMethod,periodStart:x.sdPeriodStart,periodEnd:x.sdPeriodEnd,recordId:x.sdEvidenceRef,verified:x.sdEvidenceVerified};
  }
  return next;
}

export function deriveManagedModelParams(raw,current={}){
  const x=normalizeV331Inputs(raw),next={...current};
  delete next.wetScavengingRatePerMm;delete next.wetScavengingHeightM;delete next.initialSurfaceClMgM2;
  if(x.wetEnabled){next.wetScavengingRatePerMm=x.wetRatePerMm;next.wetScavengingHeightM=x.wetHeightM;}
  if(x.initialSurfaceClMgM2!==null)next.initialSurfaceClMgM2=x.initialSurfaceClMgM2;
  return next;
}

export function applyManualGisOverride(base,raw={}){
  const x=normalizeV331Inputs(raw);
  if(!x.gisEnabled||x.gisUpwindSeaDistanceKm===null||x.gisFetchKm===null)return base;
  const bins=[...Array(72)].map((_,i)=>({bearing:i*5,seaDistanceKm:x.gisUpwindSeaDistanceKm,fetchKm:x.gisFetchKm,directionalSpreadKm:0,fetchSpreadKm:0,manualOverride:true}));
  return {
    ...(base||{}),distanceToCoastKm:x.gisDistanceToCoastKm??base?.distanceToCoastKm??x.gisUpwindSeaDistanceKm,bearingBins:bins,
    gisUncertainty:{...(base?.gisUncertainty||{}),manualOverride:true,bearingResolutionDeg:5,complexCoast:false,note:'V1.0固定上风向海距/Fetch人工覆盖，仅用于工程Screening；正式复杂海岸仍需GSHHG Direct复核。'},
    provenance:{...(base?.provenance||{}),type:'OVERRIDE/SCREENING',source:'V1.0 manual GIS override',confidence:'C',note:'人工固定上风向海距与Fetch应用到全部风向，仅用于工程筛查；不可替代GSHHG高分辨率GIS。'}
  };
}

export function screeningCorrosion({material='carbon_steel',pd,engineeringCl,rh,t}={}){
  const values=[pd,engineeringCl,rh,t].map(num);
  if(values.some(v=>v===null))return {ready:false,rate:null,corrosionClass:'N/A'};
  const penetration=doseResponse(material,values[0],values[1],values[2],values[3]),rate=toTable2CorrosionRate(material,penetration);
  return {ready:Number.isFinite(rate),rate,penetrationRate:penetration,corrosionClass:corrosionClass(material,rate),basis:'ENGINEERING_SCREENING',warning:'工程Cl⁻沉降直接用于相对腐蚀筛查；不是ISO 9225湿烛等效Sd，不能标记为正式ISO 9223结果。'};
}

export function inputReadiness(raw={}){
  const x=normalizeV331Inputs(raw);
  const manualPd=x.so2Mode==='pc'&&x.so2Pc!==null?x.so2Pc*(DEFAULTS.isoSo2ConcentrationFactor??0.8):x.so2Mode==='pd'?x.so2Pd:null;
  const so2Evidence={method:x.so2EvidenceMethod,periodStart:x.so2PeriodStart,periodEnd:x.so2PeriodEnd,recordId:x.so2EvidenceRef,verified:x.so2EvidenceVerified};
  const sdEvidence={method:x.sdEvidenceMethod,periodStart:x.sdPeriodStart,periodEnd:x.sdPeriodEnd,recordId:x.sdEvidenceRef,verified:x.sdEvidenceVerified};
  const so2EvidenceReady=measurementEvidenceReady(so2Evidence,'so2')&&((x.so2Mode==='pd'&&x.so2EvidenceMethod==='ISO9225_PD')||(x.so2Mode==='pc'&&x.so2EvidenceMethod==='ISO9225_PC')),sdEvidenceReady=measurementEvidenceReady(sdEvidence,'chloride');
  return {environmentScreening:true,manualPd,corrosionScreeningManualReady:manualPd!==null,so2EvidenceReady,sdEvidenceReady,formalIsoManualReady:['pd','pc'].includes(x.so2Mode)&&manualPd!==null&&x.isoSd!==null&&so2EvidenceReady&&sdEvidenceReady,formalIsoRequirement:'ISO 9225 annual-average Pc or Pd + ISO 9225 wet-candle Sd; each >=365 days; Pc converts with Pd=0.8Pc',wetConfigured:x.wetEnabled&&x.wetRatePerMm!==null&&x.wetHeightM!==null,gisManual:x.gisEnabled};
}

export function stableInputHash(raw={}){
  const x=normalizeV331Inputs(raw);
  return JSON.stringify(x,Object.keys(x).sort());
}

export function sourceBadge(type){
  const t=String(type||'').toUpperCase();
  if(t.includes('OVERRIDE'))return 'OVERRIDE';
  if(t.includes('RAW')||t.includes('DATA'))return 'DATA';
  if(t.includes('CALC'))return 'CALC';
  return 'EST';
}
