import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_VERSION, DEFAULTS, validateParameters, computeModel,
  toTable2CorrosionRate, corrosionClass, chlorideClass, isoTowClass,
  doseResponseDomainStatus, iso9223Uncertainty, iso9224Attack, iso9224Forecast,
  settlingVelocity, particleReynolds, camsAmbientDiameter,
  proxyAmbientDiameter, windAtHeight
} from '../model-v330.js';

test('V1.0 scientific kernel and guarded defaults',()=>{
  assert.equal(MODEL_VERSION,'1.0.0');
  assert.equal(DEFAULTS.experienceHeightCalibration,false);
  assert.equal(DEFAULTS.camsRadiusRatio80ToDry,1.99);
  assert.equal(validateParameters({...DEFAULTS,height:10,designLife:25,minCoverage:.95,mode:'historical',exposureZone:'atmospheric',material:'carbon_steel'}),true);
  assert.throws(()=>validateParameters({...DEFAULTS,height:151,designLife:25,minCoverage:.95,mode:'historical',exposureZone:'atmospheric',material:'carbon_steel'}),/参数校验失败/);
  assert.throws(()=>validateParameters({...DEFAULTS,height:10,designLife:25,minCoverage:.95,mode:'historical',exposureZone:'atmospheric',material:'carbon_steel',initialSurfaceClMgM2:100001}),/参数校验失败/);
});

test('aluminium penetration rate converts to Table 2 mass loss unit before classification',()=>{
  assert.equal(toTable2CorrosionRate('aluminium',1,2.70),2.70);
  assert.equal(toTable2CorrosionRate('carbon_steel',1,2.70),1);
  assert.equal(toTable2CorrosionRate('aluminium',-1),null);
  assert.equal(toTable2CorrosionRate('aluminium',1,-1),null);
  assert.equal(corrosionClass('carbon_steel',-1),'INVALID');
  assert.equal(corrosionClass('aluminium',2.70),'C4');
  assert.equal(corrosionClass('aluminium',.60),'C2');
});

test('chloride deposition classes enforce S3 upper bound',()=>{
  assert.equal(chlorideClass(3),'S0');
  assert.equal(chlorideClass(60),'S1');
  assert.equal(chlorideClass(300),'S2');
  assert.equal(chlorideClass(1500),'S3');
  assert.equal(chlorideClass(1500.001),'OUT_OF_SCOPE');
  assert.equal(chlorideClass(-.1),'INVALID');
});

test('CAMS and Proxy particles share one RH80-normalized diameter basis',()=>{
  for(const rh of [40,60,80,90]){
    for(let bin=0;bin<3;bin++){
      assert.ok(Math.abs(camsAmbientDiameter(bin,rh,1.1)-proxyAmbientDiameter(bin,rh,1.1,1.99))<1e-12);
    }
  }
});

test('nonlinear terminal settling uses Reynolds correction and has no arbitrary 0.16 m/s cap',()=>{
  const v=settlingVelocity(75,1.2,1.81e-5,2160);
  assert.ok(Number.isFinite(v));
  assert.ok(v>.16);
  assert.ok(particleReynolds(v,75,1.2,1.81e-5)>1);
  const d=75e-6,lambda=.066e-6,cc=1+(2*lambda/d)*(1.257+.4*Math.exp(-1.1*d/(2*lambda)));
  const stokes=((2160-1.2)*9.80665*d*d*cc)/(18*1.81e-5);
  assert.ok(v<stokes);
});

test('wind profile adjusts below and above 10 m when paired wind data exist',()=>{
  assert.ok(windAtHeight(5,8,5)<5);
  assert.ok(windAtHeight(5,8,50)>5);
  assert.equal(windAtHeight(5,null,5),5);
});

test('ISO 9223 dose-response domain is explicit and non-extrapolating',()=>{
  assert.equal(doseResponseDomainStatus({t:15,rh:75,pd:5,sd:30}).within,true);
  const outside=doseResponseDomainStatus({t:30,rh:75,pd:5,sd:30});
  assert.equal(outside.within,false);
  assert.equal(outside.outside[0].key,'temperatureC');
});

test('ISO 9224 B1/B2 and >20-year conservative linear extension',()=>{
  const b1=20**.523;
  const b2=20**.575;
  assert.ok(Math.abs(iso9224Attack(1,'carbon_steel',20,'B1')-b1)<1e-12);
  assert.ok(Math.abs(iso9224Attack(1,'carbon_steel',20,'B2')-b2)<1e-12);
  const expected25=b1+.523*(20**(.523-1))*5;
  assert.ok(Math.abs(iso9224Attack(1,'carbon_steel',25,'B1')-expected25)<1e-12);
  const f=iso9224Forecast(1,'carbon_steel',25);
  assert.equal(f.standard,'ISO 9224:2012');
  assert.ok(f.years.some(x=>x.year===25&&x.extensionBeyond20===true));
});

test('missing pressure cannot be silently replaced by sea-level pressure for SO2 Pc/Pd',()=>{
  const time=['2024-01-01T00:00:00Z','2024-01-01T01:00:00Z'];
  const repeated=(v)=>[v,v];
  const weather={
    time,t:repeated(20),td:repeated(15),rh:repeated(75),rain:repeated(0),
    u10:repeated(5),u100:repeated(8),wd:repeated(90),pressure:[null,null],
    cloud:repeated(50),sw:repeated(100),blh:repeated(800),
    provenance:{source:'test-weather',type:'TEST'}
  };
  const cams={time,ss1:repeated(1e-9),ss2:repeated(1e-9),ss3:repeated(1e-9),so2:repeated(1e-9),fieldMeta:{so2:{source:'CAMS EAC4 monthly reanalysis',sourceTemporalResolution:'monthly',sourceSampleCount:6,validSampleCount:6,expectedSampleCount:12,sourceCoveragePercent:50,effectiveTimeCoveragePercent:100}},flags:{so2:['DATA','DATA']},provenance:{source:'test-cams',type:'TEST'}};
  const ocean={time,hs:repeated(1.5),tp:repeated(7),salinity:repeated(35),provenance:{source:'test-ocean',type:'TEST'}};
  const result=computeModel({
    weather,cams,ocean,gis:{distanceToCoastKm:10,provenance:{source:'test-gis'}},
    cfg:{mode:'historical',requestedYears:[2024],height:10,designLife:25,minCoverage:.95,material:'carbon_steel',exposureZone:'atmospheric',latitude:0,longitude:0},
    overrides:{}
  });
  assert.equal(result.hourly[0].p,null);
  assert.equal(result.hourly[0].rho,null);
  assert.equal(result.hourly[0].so2Conc,null);
  assert.equal(result.hourly[0].isoSo2Dep,null);
  const so2Quality=result.quality.find(q=>q.key==='so2');
  assert.equal(so2Quality.sourceCoveragePercent,50);
  assert.equal(so2Quality.sourceTemporalResolution,'monthly');
  assert.equal(so2Quality.sourceSampleCount,6);
});

import {iso9225EvidenceStatus} from '../model-v330.js';
import {inputReadiness,validateV331Inputs,deriveManagedOverrides} from '../input-policy-v331.js';
import {mergeEnvironments} from '../run-controller-v330.js';

const fullEvidenceInputs={
  so2Mode:'pd',so2Pd:2.5,isoSd:45,
  so2EvidenceMethod:'ISO9225_PD',so2PeriodStart:'2024-01-01',so2PeriodEnd:'2024-12-31',so2EvidenceRef:'SO2-REPORT-001',so2EvidenceVerified:true,
  sdEvidenceMethod:'ISO9225_WET_CANDLE',sdPeriodStart:'2024-01-01',sdPeriodEnd:'2024-12-31',sdEvidenceRef:'CL-REPORT-001',sdEvidenceVerified:true
};

test('formal ISO 9223 requires traceable SO2 Pc/Pd and wet-candle chloride Sd evidence',()=>{
  const readiness=inputReadiness(fullEvidenceInputs);
  assert.equal(validateV331Inputs(fullEvidenceInputs).valid,true);
  assert.equal(readiness.formalIsoManualReady,true);
  const status=iso9225EvidenceStatus({
    so2DepEvidence:{method:'ISO9225_PD',inputMode:'pd',conversionFactor:1,periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'SO2-REPORT-001',verified:true},
    isoChlorideEvidence:{method:'ISO9225_WET_CANDLE',periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'CL-REPORT-001',verified:true}
  });
  assert.equal(status.ready,true);
  assert.equal(status.so2PdReady,true);
  assert.equal(status.chlorideSdReady,true);
});

test('ISO 9225 measured Pc can qualify, but CAMS SO2 cannot qualify as formal ISO evidence',()=>{
  const pcInputs={...fullEvidenceInputs,so2Mode:'pc',so2Pc:12,so2Pd:null,so2EvidenceMethod:'ISO9225_PC'};
  const managed=deriveManagedOverrides(pcInputs,{});
  assert.ok(Math.abs(managed.so2Dep-9.6)<1e-12);
  assert.equal(managed.so2DepEvidence.inputMode,'pc');
  assert.equal(managed.so2DepEvidence.conversionFactor,0.8);
  assert.equal(validateV331Inputs(pcInputs).valid,true);
  assert.equal(inputReadiness(pcInputs).formalIsoManualReady,true);
  const status=iso9225EvidenceStatus({
    so2DepEvidence:{method:'ISO9225_PC',inputMode:'pc',conversionFactor:0.8,periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'SO2-PC-001',verified:true},
    isoChlorideEvidence:{method:'ISO9225_WET_CANDLE',periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'CL-REPORT-001',verified:true}
  });
  assert.equal(status.ready,true);
  assert.equal(status.so2PdReady,true);
  assert.equal(status.chlorideSdReady,true);
  const camsOnly=iso9225EvidenceStatus({so2DepEvidence:{method:'CAMS_MODEL',inputMode:'auto',conversionFactor:0.8,periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'CAMS-001',verified:true},isoChlorideEvidence:{method:'ISO9225_WET_CANDLE',periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'CL-REPORT-001',verified:true}});
  assert.equal(camsOnly.ready,false);
  assert.equal(camsOnly.so2PdReady,false);
});

test('formal ISO evidence fails when period, record ID or verification is incomplete',()=>{
  const status=iso9225EvidenceStatus({
    so2DepEvidence:{method:'ISO9225_PD',periodStart:'2024-01-01',periodEnd:'2024-06-01',recordId:'SO2-001',verified:true},
    isoChlorideEvidence:{method:'ISO9225_WET_CANDLE',periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'',verified:true}
  });
  assert.equal(status.ready,false);
  assert.equal(status.so2PdReady,false);
  assert.equal(status.chlorideSdReady,false);
});

test('V1.0 browser input runtime parses and imports without a browser global',async()=>{
  await import('../v331-ui-runtime.js');
});

test('full-year model keeps formal ISO result blocked until both measured evidence records exist',()=>{
  const nHours=8784;
  const time=Array.from({length:nHours},(_,i)=>new Date(Date.UTC(2024,0,1,i)).toISOString());
  const series=(v)=>Array(nHours).fill(v);
  const weather={time,t:series(20),td:series(15),rh:series(75),rain:series(0),u10:series(5),u100:series(8),wd:series(90),pressure:series(1013.25),cloud:series(50),sw:series(100),blh:series(800),provenance:{source:'test-weather',type:'TEST'}};
  const cams={time,ss1:series(1e-9),ss2:series(1e-9),ss3:series(1e-9),so2:series(1e-9),provenance:{source:'test-cams',type:'TEST'}};
  const ocean={time,hs:series(1.5),tp:series(7),salinity:series(35),provenance:{source:'test-ocean',type:'TEST'}};
  const base={weather,cams,ocean,gis:{distanceToCoastKm:10,provenance:{source:'test-gis'}},cfg:{mode:'historical',requestedYears:[2024],height:10,designLife:25,minCoverage:.95,material:'carbon_steel',exposureZone:'atmospheric',latitude:0,longitude:0}};
  const numericOnly=computeModel({...base,overrides:{so2Dep:2.5,isoChlorideDep:45}});
  assert.equal(numericOnly.summary.isoFirstYearCorrosion,null);
  assert.equal(numericOnly.summary.isoInputsReady,false);
  assert.ok(Number.isFinite(numericOnly.summary.screeningFirstYearCorrosion));
  const evidence={
    so2Dep:2.5,isoChlorideDep:45,
    so2DepEvidence:{method:'ISO9225_PD',inputMode:'pd',conversionFactor:1,periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'SO2-2024-001',verified:true},
    isoChlorideEvidence:{method:'ISO9225_WET_CANDLE',periodStart:'2024-01-01',periodEnd:'2024-12-31',recordId:'CL-2024-001',verified:true}
  };
  const measured=computeModel({...base,overrides:evidence});
  assert.equal(measured.summary.isoEvidenceStatus.ready,true);
  assert.equal(measured.summary.isoInputsReady,true);
  assert.ok(Number.isFinite(measured.summary.isoFirstYearCorrosion));
  assert.ok(Number.isFinite(measured.summary.iso9224Forecast?.years.find(x=>x.year===25)?.B1));
  assert.equal(measured.summary.iso9224Forecast.unit,'μm');
  const pcForm={...fullEvidenceInputs,so2Mode:'pc',so2Pc:3.125,so2Pd:null,so2EvidenceMethod:'ISO9225_PC'};
  const measuredPc=computeModel({...base,overrides:deriveManagedOverrides(pcForm,{})});
  assert.equal(measuredPc.summary.isoEvidenceStatus.ready,true);
  assert.ok(Math.abs(measuredPc.summary.isoFirstYearCorrosion-measured.summary.isoFirstYearCorrosion)<1e-12);
  assert.ok(measured.engineeringModelRegister.length>=16);
  assert.ok(measured.engineeringModelRegister.every(x=>x.id&&x.equation&&x.sourceBasis&&x.applicability&&x.calibrationStatus));
});


test('multi-year CAMS monthly source coverage counts missing-year samples rather than overstating coverage',()=>{
  const yearEnv=(year,meta)=>{
    const time=Array.from({length:12},(_,m)=>new Date(Date.UTC(year,m,1)).toISOString());
    const weather={time,provenance:{source:'weather'}};
    const cams={time,so2:time.map(()=>meta?1e-9:null),flags:{so2:time.map(()=>meta?'DATA':'MISSING')},fieldMeta:meta?{so2:meta}:{},provenance:{source:meta?'CAMS EAC4':'missing'}};
    return {year,weather,cams,ocean:{time,flags:{},provenance:{source:'ocean'}}};
  };
  const merged=mergeEnvironments([
    yearEnv(2022,{source:'CAMS EAC4 monthly reanalysis',sourceTemporalResolution:'monthly',sourceSampleCount:12,validSampleCount:12,expectedSampleCount:12,sourceCoveragePercent:100,effectiveTimeCoveragePercent:100,missingMonths:[]}),
    yearEnv(2023,null),
    yearEnv(2024,{source:'CAMS EAC4 monthly reanalysis',sourceTemporalResolution:'monthly',sourceSampleCount:12,validSampleCount:9,expectedSampleCount:12,sourceCoveragePercent:75,effectiveTimeCoveragePercent:75,missingMonths:['2024-02','2024-05','2024-09']})
  ]);
  assert.equal(merged.cams.fieldMeta.so2.sourceTemporalResolution,'monthly');
  assert.equal(merged.cams.fieldMeta.so2.expectedSampleCount,36);
  assert.equal(merged.cams.fieldMeta.so2.validSampleCount,21);
  assert.equal(merged.cams.fieldMeta.so2.sourceCoveragePercent,58.333333333333336);
  assert.equal(merged.cams.fieldMeta.so2.perYear[1].sourceCoveragePercent,0);
  assert.equal(merged.cams.fieldMeta.so2.missingMonths.length,15);
});

test('multi-year CAMS coverage is tracked independently for SO2 and all three sea-salt bins',()=>{
  const yearEnv=(year,validCount,hasMeta=true)=>{
    const time=Array.from({length:12},(_,m)=>new Date(Date.UTC(year,m,1)).toISOString());
    const cams={time,flags:{},fieldMeta:{},provenance:{source:hasMeta?'CAMS EAC4':'missing'}};
    for(const field of ['so2','ss1','ss2','ss3']){
      cams[field]=time.map((_,i)=>i<validCount?1e-9:null);
      cams.flags[field]=cams[field].map(v=>v===null?'MISSING':'DATA');
      if(hasMeta)cams.fieldMeta[field]={source:'CAMS EAC4 monthly reanalysis',sourceTemporalResolution:'monthly',sourceSampleCount:12,validSampleCount:validCount,expectedSampleCount:12,sourceCoveragePercent:100*validCount/12,effectiveTimeCoveragePercent:100*validCount/12,missingMonths:time.slice(validCount).map(t=>t.slice(0,7)),referenceRhPercent:field.startsWith('ss')?80:undefined};
    }
    return {year,weather:{time,provenance:{source:'weather'}},cams,ocean:{time,flags:{},provenance:{source:'ocean'}}};
  };
  const merged=mergeEnvironments([yearEnv(2022,12),yearEnv(2023,0,false),yearEnv(2024,9)]);
  for(const field of ['so2','ss1','ss2','ss3']){
    assert.equal(merged.cams.fieldMeta[field].expectedSampleCount,36);
    assert.equal(merged.cams.fieldMeta[field].validSampleCount,21);
    assert.equal(merged.cams.fieldMeta[field].sourceCoveragePercent,58.333333333333336);
    assert.equal(merged.cams.fieldMeta[field].perYear[1].sourceCoveragePercent,0);
    assert.equal(merged.cams.fieldMeta[field].missingMonths.length,15);
  }
  assert.equal(merged.cams.fieldMeta.ss1.referenceRhPercent,80);
});

test('surface chloride inventory uses explicit initial state or labels the zero assumption',()=>{
  const time=['2024-01-01T00:00:00Z','2024-01-01T01:00:00Z'];
  const repeated=v=>[v,v];
  const weather={time,t:repeated(20),td:repeated(15),rh:repeated(75),rain:repeated(0),u10:repeated(5),u100:repeated(8),wd:repeated(90),pressure:repeated(1013.25),cloud:repeated(50),sw:repeated(100),blh:repeated(800),provenance:{source:'test-weather',type:'TEST'}};
  const cams={time,ss1:repeated(1e-9),ss2:repeated(1e-9),ss3:repeated(1e-9),so2:repeated(1e-9),provenance:{source:'test-cams',type:'TEST'}};
  const ocean={time,hs:repeated(1.5),tp:repeated(7),salinity:repeated(35),provenance:{source:'test-ocean',type:'TEST'}};
  const base={weather,cams,ocean,gis:{distanceToCoastKm:10,provenance:{source:'test-gis'}},cfg:{mode:'current',height:10,designLife:25,minCoverage:.95,material:'carbon_steel',exposureZone:'atmospheric',latitude:0,longitude:0},overrides:{}};
  const zero=computeModel(base);
  assert.equal(zero.summary.stateContinuity.initializationBasis,'ZERO_ASSUMPTION');
  assert.equal(zero.summary.stateContinuity.initialSurfaceCl,0);
  const manual=computeModel({...base,cfg:{...base.cfg,initialSurfaceClMgM2:125}});
  assert.equal(manual.summary.stateContinuity.initializationBasis,'USER_OVERRIDE');
  assert.equal(manual.summary.stateContinuity.initialSurfaceCl,125);
  assert.equal(manual.hourly[0].previousSurfaceCl,125);
});

test('ISO 9223 Annex A estimation uncertainty is reported as asymmetric model uncertainty',()=>{
  const steel=iso9223Uncertainty('carbon_steel',100);
  assert.equal(steel.lowerPercent,-33);
  assert.equal(steel.upperPercent,50);
  assert.equal(steel.lower,67);
  assert.equal(steel.upper,150);
  const aluminium=iso9223Uncertainty('aluminium',100);
  assert.equal(aluminium.lowerPercent,-50);
  assert.equal(aluminium.upperPercent,100);
  assert.equal(aluminium.lower,50);
  assert.equal(aluminium.upper,200);
});

test('ISO 9223 Table 2 corrosion category boundaries are exact for all four reference metals',()=>{
  const cases={
    carbon_steel:[[1.3,'C1'],[1.300001,'C2'],[25,'C2'],[25.000001,'C3'],[50,'C3'],[50.000001,'C4'],[80,'C4'],[80.000001,'C5'],[200,'C5'],[200.000001,'CX']],
    zinc:[[.1,'C1'],[.100001,'C2'],[.7,'C2'],[.700001,'C3'],[2.1,'C3'],[2.100001,'C4'],[4.2,'C4'],[4.200001,'C5'],[8.4,'C5'],[8.400001,'CX']],
    copper:[[.1,'C1'],[.100001,'C2'],[.6,'C2'],[.600001,'C3'],[1.3,'C3'],[1.300001,'C4'],[2.8,'C4'],[2.800001,'C5'],[5.6,'C5'],[5.600001,'CX']],
    aluminium:[[.6,'C2'],[.600001,'C3'],[2,'C3'],[2.000001,'C4'],[5,'C4'],[5.000001,'C5'],[10,'C5'],[10.000001,'CX']]
  };
  for(const [material,points] of Object.entries(cases))for(const [rate,expected] of points)assert.equal(corrosionClass(material,rate),expected,material+' @ '+rate);
});

test('ISO 9223 Table 3 dose-response domain accepts inclusive limits and rejects each out-of-range axis',()=>{
  assert.equal(doseResponseDomainStatus({t:-17.1,rh:34,pd:.7,sd:.4}).within,true);
  assert.equal(doseResponseDomainStatus({t:28.7,rh:93,pd:150.4,sd:760.5}).within,true);
  for(const input of [
    {t:-17.1001,rh:50,pd:5,sd:30},
    {t:28.7001,rh:50,pd:5,sd:30},
    {t:10,rh:33.999,pd:5,sd:30},
    {t:10,rh:93.001,pd:5,sd:30},
    {t:10,rh:50,pd:.6999,sd:30},
    {t:10,rh:50,pd:150.4001,sd:30},
    {t:10,rh:50,pd:5,sd:.3999},
    {t:10,rh:50,pd:5,sd:760.5001}
  ])assert.equal(doseResponseDomainStatus(input).within,false,JSON.stringify(input));
});

test('ISO 9224 B1/B2 time exponents match the four reference metals',()=>{
  const exponents={carbon_steel:[.523,.575],zinc:[.813,.873],copper:[.667,.726],aluminium:[.728,.807]};
  for(const [material,[b1,b2]] of Object.entries(exponents)){
    assert.ok(Math.abs(iso9224Attack(1,material,20,'B1')-20**b1)<1e-12,material+' B1');
    assert.ok(Math.abs(iso9224Attack(1,material,20,'B2')-20**b2)<1e-12,material+' B2');
  }
});

test('ISO TOW class returns N/A for missing data and applies all boundary limits',()=>{
  assert.equal(isoTowClass(NaN),'N/A');
  assert.equal(isoTowClass(-1),'INVALID');
  assert.equal(isoTowClass(10),'τ1');
  assert.equal(isoTowClass(10.0001),'τ2');
  assert.equal(isoTowClass(250),'τ2');
  assert.equal(isoTowClass(250.0001),'τ3');
  assert.equal(isoTowClass(2500),'τ3');
  assert.equal(isoTowClass(2500.0001),'τ4');
  assert.equal(isoTowClass(5500),'τ4');
  assert.equal(isoTowClass(5500.0001),'τ5');
});
