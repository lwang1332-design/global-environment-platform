export const VALIDATION_SCHEMA_VERSION='1.0.0';
export const VALIDATION_MODEL_VERSION='1.0.0';
const MATERIALS=new Set(['carbon_steel','zinc','copper','aluminium']);
const SHA256=/^[a-f0-9]{64}$/i;

function finiteNonNegative(v){const n=Number(v);return Number.isFinite(n)&&n>=0?n:null}
function validCoordinate(v,min,max){const n=Number(v);return Number.isFinite(n)&&n>=min&&n<=max}
function dateMs(v){const n=Date.parse(String(v||''));return Number.isFinite(n)?n:null}
function sameInstant(a,b){const x=dateMs(a),y=dateMs(b);return x!==null&&y!==null&&x===y}
function normalizeRateUnit(v){return String(v||'').toLowerCase().replace(/μ/g,'µ').replace(/\s/g,'')}
function add(errors,key,message){errors.push({field:key,message})}

export function validateValidationPair(record){
  const p=record||{},errors=[];
  for(const key of ['pairId','recordId','siteId','siteGroup','reportId','labName','measurementMethod','cleaningProcedure','materialGrade','instrumentModel','calibrationCertificateId','verifiedBy','verifiedAt']){
    if(!String(p[key]??'').trim())add(errors,key,'required');
  }
  if(!['benchmark','holdout'].includes(p.datasetRole))add(errors,'datasetRole','must be benchmark or holdout; calibration records are not accepted');
  if(p.metadataVerified!==true)add(errors,'metadataVerified','must be explicitly verified');
  if(!MATERIALS.has(p.material))add(errors,'material','unsupported or missing material');
  if(p.exposureZone!=='atmospheric')add(errors,'exposureZone','current validation protocol is limited to atmospheric exposure');
  if(!validCoordinate(p.latitude,-90,90))add(errors,'latitude','must be within -90..90');
  if(!validCoordinate(p.longitude,-180,180))add(errors,'longitude','must be within -180..180');
  const h=Number(p.heightM);if(!Number.isFinite(h)||h<2||h>150)add(errors,'heightM','must be within 2..150 m');
  if(p.measurementStandard!=='ISO 9226:2012')add(errors,'measurementStandard','must identify ISO 9226:2012');
  const unit=normalizeRateUnit(p.unit);
  if(!['µm/a','um/a'].includes(unit))add(errors,'unit','observed and predicted rates must use µm/a');
  const observed=finiteNonNegative(p.observedRate),predicted=finiteNonNegative(p.modelPredictionRate);
  if(observed===null)add(errors,'observedRate','must be a non-negative finite measured corrosion rate');
  if(predicted===null)add(errors,'modelPredictionRate','must be a non-negative finite uncalibrated model prediction');
  if(p.modelVersion!==VALIDATION_MODEL_VERSION)add(errors,'modelVersion','must match the model version used to generate the prediction');
  if(!['ISO_9223_RAW','ENGINEERING_SCREENING_RAW'].includes(p.predictionBasis))add(errors,'predictionBasis','only raw ISO 9223 or raw engineering screening output can enter independent validation');
  const expectedOutput=p.predictionBasis==='ISO_9223_RAW'?'ISO_FIRST_YEAR_CORROSION':p.predictionBasis==='ENGINEERING_SCREENING_RAW'?'SCREENING_FIRST_YEAR_CORROSION':null;
  if(p.modelOutputType!==expectedOutput)add(errors,'modelOutputType','must match the declared raw prediction basis');
  if(p.calibrationApplied!==false)add(errors,'calibrationApplied','calibrated or residual-corrected predictions are not accepted in the independent holdout');
  if(!SHA256.test(String(p.rawFileSha256||'')))add(errors,'rawFileSha256','must be a SHA-256 hash of the original measurement report/data file');
  if(!SHA256.test(String(p.inputSnapshotSha256||'')))add(errors,'inputSnapshotSha256','must be a SHA-256 hash of the exact model input snapshot');
  const ms=dateMs(p.measurementStartUtc),me=dateMs(p.measurementEndUtc);
  if(ms===null||me===null||me<=ms)add(errors,'measurementPeriod','valid start/end dates are required');
  else if((me-ms)/86400000<365)add(errors,'measurementPeriod','ISO 9226 first-year validation requires at least 365 days of exposure');
  if(!sameInstant(p.measurementStartUtc,p.predictionStartUtc))add(errors,'predictionStartUtc','must match the measured exposure start');
  if(!sameInstant(p.measurementEndUtc,p.predictionEndUtc))add(errors,'predictionEndUtc','must match the measured exposure end');
  const reps=Number(p.replicateCount);if(!Number.isInteger(reps)||reps<1)add(errors,'replicateCount','must be an integer >= 1');
  if(p.uncertaintyRate!==undefined&&p.uncertaintyRate!==null&&(!Number.isFinite(Number(p.uncertaintyRate))||Number(p.uncertaintyRate)<0))add(errors,'uncertaintyRate','must be non-negative when supplied');
  return {valid:errors.length===0,errors,record:p};
}

export function validateValidationPairs(records){
  const input=Array.isArray(records)?records:[],eligible=[],rejected=[],seenPair=new Set(),seenExposure=new Set();
  for(const record of input){
    const result=validateValidationPair(record),p=record||{};
    if(result.valid){
      const exposureKey=[p.siteId,p.material,p.heightM,p.measurementStartUtc,p.measurementEndUtc].join('|');
      if(seenPair.has(p.pairId)){rejected.push({pairId:p.pairId,errors:[{field:'pairId',message:'duplicate pairId'}]});continue}
      if(seenExposure.has(exposureKey)){rejected.push({pairId:p.pairId,errors:[{field:'exposure',message:'duplicate site/material/height/exposure-period pair'}]});continue}
      seenPair.add(p.pairId);seenExposure.add(exposureKey);eligible.push(p);
    }else rejected.push({pairId:p.pairId||null,errors:result.errors});
  }
  return {schemaVersion:VALIDATION_SCHEMA_VERSION,total:input.length,eligibleCount:eligible.length,rejectedCount:rejected.length,eligible,rejected,ready:eligible.length>0};
}

function metricsFor(records){
  const pairs=records||[],n=pairs.length;
  if(!n)return {n:0,mae:null,rmse:null,bias:null,mapePercent:null,rSquared:null};
  const errors=pairs.map(p=>Number(p.modelPredictionRate)-Number(p.observedRate));
  const abs=errors.map(Math.abs),mae=abs.reduce((s,x)=>s+x,0)/n;
  const rmse=Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/n);
  const bias=errors.reduce((s,x)=>s+x,0)/n;
  const pct=pairs.filter(p=>Number(p.observedRate)>0).map(p=>100*Math.abs(Number(p.modelPredictionRate)-Number(p.observedRate))/Number(p.observedRate));
  const mean=pairs.reduce((s,p)=>s+Number(p.observedRate),0)/n;
  const ssTot=pairs.reduce((s,p)=>s+(Number(p.observedRate)-mean)**2,0);
  const ssRes=errors.reduce((s,e)=>s+e*e,0);
  const rSquared=n>1&&ssTot>0?1-ssRes/ssTot:null;
  return {n,mae,rmse,bias,mapePercent:pct.length?pct.reduce((s,x)=>s+x,0)/pct.length:null,rSquared};
}

export function validationMetrics(records){
  const pairs=Array.isArray(records)?records:[],byBasis={};
  for(const p of pairs){const key=String(p.predictionBasis||'UNDECLARED');(byBasis[key]??=[]).push(p)}
  const byPredictionBasis=Object.fromEntries(Object.entries(byBasis).map(([basis,rows])=>{
    const groups={};for(const p of rows){const key=String(p.siteGroup||'UNASSIGNED');(groups[key]??=[]).push(p)}
    return [basis,{overall:metricsFor(rows),bySiteGroup:Object.fromEntries(Object.entries(groups).map(([key,groupRows])=>[key,metricsFor(groupRows)]))}];
  }));
  const basisKeys=Object.keys(byBasis);
  return {
    unit:'µm/a',overall:basisKeys.length===1?metricsFor(pairs):null,byPredictionBasis,
    uniqueSiteCount:new Set(pairs.map(p=>p.siteId)).size,
    siteGroupCount:new Set(pairs.map(p=>p.siteGroup)).size,
    note:'ISO 9223 raw and engineering screening raw outputs are never pooled. MAPE excludes zero observations; R² is null when n<2 or observed variance is zero. Metrics do not imply acceptance until engineering thresholds are approved.'
  };
}

export function evaluateIndependentValidation(records){
  const audit=validateValidationPairs(records);
  return {...audit,metrics:validationMetrics(audit.eligible),decision:audit.eligibleCount?'METRICS_AVAILABLE_NOT_AUTOMATICALLY_ACCEPTED':'NO_ELIGIBLE_INDEPENDENT_MEASUREMENTS'};
}
