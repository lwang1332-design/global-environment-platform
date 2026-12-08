import test from 'node:test';
import assert from 'node:assert/strict';
import {validateValidationPair,validateValidationPairs,validationMetrics,evaluateIndependentValidation} from '../validation-v1.js';

const good={
  pairId:'PAIR-001',recordId:'MEAS-001',siteId:'SITE-A',siteGroup:'REGION-22-113',
  latitude:22.2,longitude:113.7,heightM:10,exposureZone:'atmospheric',
  material:'carbon_steel',materialGrade:'Q235B',measurementStandard:'ISO 9226:2012',
  measurementMethod:'Standard specimen exposure; mass loss after controlled cleaning',
  measurementStartUtc:'2024-01-01T00:00:00Z',measurementEndUtc:'2025-01-01T00:00:00Z',
  predictionStartUtc:'2024-01-01T00:00:00Z',predictionEndUtc:'2025-01-01T00:00:00Z',
  observedRate:60,modelPredictionRate:50,unit:'µm/a',replicateCount:3,uncertaintyRate:3,
  cleaningProcedure:'Documented ISO 8407-based cleaning procedure; report attached',
  reportId:'LAB-REPORT-001',labName:'Independent Corrosion Laboratory',
  instrumentModel:'Analytical balance model X',calibrationCertificateId:'CAL-2024-001',
  rawFileSha256:'a'.repeat(64),inputSnapshotSha256:'b'.repeat(64),
  modelVersion:'1.0.0',predictionBasis:'ISO_9223_RAW',modelOutputType:'ISO_FIRST_YEAR_CORROSION',calibrationApplied:false,datasetRole:'benchmark',
  metadataVerified:true,verifiedBy:'Independent reviewer',verifiedAt:'2025-02-01T00:00:00Z'
};

test('independent validation requires traceable ISO 9226 data and exact matching periods',()=>{
  const out=validateValidationPair(good);
  assert.equal(out.valid,true);
  const wrong={...good,predictionEndUtc:'2024-12-31T00:00:00Z'};
  const bad=validateValidationPair(wrong);
  assert.equal(bad.valid,false);
  assert.ok(bad.errors.some(x=>x.field==='predictionEndUtc'));
});

test('benchmark records are held out and duplicates are rejected',()=>{
  const out=validateValidationPairs([good,{...good,pairId:'PAIR-002'}]);
  assert.equal(out.eligibleCount,1);
  assert.equal(out.rejectedCount,1);
  assert.ok(out.rejected[0].errors.some(x=>x.field==='exposure'));
});

test('validation metrics report MAE, RMSE, bias, MAPE and R2 without fitting coefficients',()=>{
  const records=[good,{...good,pairId:'PAIR-002',recordId:'MEAS-002',siteId:'SITE-B',siteGroup:'REGION-23-114',observedRate:100,modelPredictionRate:110}];
  const metrics=validationMetrics(records);
  assert.equal(metrics.overall.n,2);
  assert.equal(metrics.overall.mae,10);
  assert.equal(metrics.overall.rmse,10);
  assert.equal(metrics.overall.bias,0);
  assert.ok(Math.abs(metrics.overall.mapePercent-13.333333333333334)<1e-10);
  assert.ok(metrics.overall.rSquared!==null);
});

test('screening and formal ISO predictions are never pooled in one accuracy metric',()=>{
  const screening={...good,pairId:'PAIR-S',recordId:'MEAS-S',siteId:'SITE-S',siteGroup:'REGION-S',predictionBasis:'ENGINEERING_SCREENING_RAW',modelOutputType:'SCREENING_FIRST_YEAR_CORROSION'};
  const metrics=validationMetrics([good,screening]);
  assert.equal(metrics.overall,null);
  assert.equal(metrics.byPredictionBasis.ISO_9223_RAW.overall.n,1);
  assert.equal(metrics.byPredictionBasis.ENGINEERING_SCREENING_RAW.overall.n,1);
});

test('zero corrosion-rate observations are retained and MAPE excludes them',()=>{
  const zero={...good,observedRate:0,modelPredictionRate:0};
  assert.equal(validateValidationPair(zero).valid,true);
  assert.equal(validationMetrics([zero]).overall.mapePercent,null);
});

test('no eligible measured records means no validation decision',()=>{
  const out=evaluateIndependentValidation([{...good,metadataVerified:false}]);
  assert.equal(out.eligibleCount,0);
  assert.equal(out.decision,'NO_ELIGIBLE_INDEPENDENT_MEASUREMENTS');
});
