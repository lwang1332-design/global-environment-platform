import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchDirectHealth} from '../sources-v328.js';
import {fetchCamsSo2Auto,mergeAutoSo2,fetchCmemsOcean} from '../sources-v332.js';

const originalFetch=globalThis.fetch;
function jsonResponse(body,status=200){
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
}

test('Direct HTTP 200 and gatewayHealthy do not imply source data readiness',async t=>{
  t.after(()=>{globalThis.fetch=originalFetch});
  globalThis.fetch=async()=>jsonResponse({
    gatewayHealthy:true,dataAvailable:false,
    services:{era5:{configured:true,dataAvailable:false},cams:{configured:false,dataAvailable:false},cmems:{configured:false,dataAvailable:false}}
  });
  const health=await fetchDirectHealth();
  assert.equal(health.reachable,true);
  assert.equal(health.gatewayHealthy,true);
  assert.equal(health.dataAvailable,false);
  assert.equal(health.allServicesReady,false);
});

test('aggregate dataAvailable=false blocks green even if individual service flags are inconsistent',async t=>{
  t.after(()=>{globalThis.fetch=originalFetch});
  globalThis.fetch=async()=>jsonResponse({
    gatewayHealthy:true,dataAvailable:false,
    services:{era5:{configured:true,dataAvailable:true},cams:{configured:true,dataAvailable:true},cmems:{configured:true,dataAvailable:true}}
  });
  const health=await fetchDirectHealth();
  assert.equal(health.allServicesConfigured,true);
  assert.equal(health.allServicesReady,false);
});

test('unreachable Direct gateway is never treated as ready',async t=>{
  t.after(()=>{globalThis.fetch=originalFetch});
  globalThis.fetch=async()=>{throw new Error('network down')};
  const health=await fetchDirectHealth();
  assert.equal(health.reachable,false);
  assert.equal(health.allServicesReady,false);
});

test('CAMS EAC4 monthly bins are expanded to the matching hourly months',async t=>{
  t.after(()=>{globalThis.fetch=originalFetch});
  const payload={
    version:'3.3.3',configured:true,dataset:'cams-global-reanalysis-eac4-monthly',modelLevel:'60',
    time:['2025-01-15T12:00:00Z','2025-02-15T12:00:00Z'],
    so2:[1e-8,2e-8],ss1:[1e-7,2e-7],ss2:[3e-7,4e-7],ss3:[5e-7,6e-7],
    units:{so2:'kg/kg',ss1:'kg/kg',ss2:'kg/kg',ss3:'kg/kg'},grid:{latitude:25.5,longitude:120.5},
    resolution:'0.75° monthly mean',retrievedAt:'2026-12-09T00:00:00Z'
  };
  globalThis.fetch=async()=>jsonResponse(payload);
  const baseTimes=['2025-01-01T00:00:00Z','2025-02-01T00:00:00Z'];
  const out=await fetchCamsSo2Auto({lat:25.5,lon:120.5,mode:'historical',year:2025,baseTimes});
  assert.deepEqual(out.ss1,[1e-7,2e-7]);
  assert.deepEqual(out.ss2,[3e-7,4e-7]);
  assert.deepEqual(out.ss3,[5e-7,6e-7]);
  assert.equal(out.provenance.seaSaltMassBasis,'RH80');
});

test('CAMS merge preserves direct values and fills missing bins from ADS',()=>{
  const base={time:['2025-01-01T00:00:00Z'],ss1:[9e-7],ss2:[null],ss3:[null],flags:{ss1:['DATA'],ss2:['MISSING'],ss3:['MISSING']},provenance:{source:'Direct CAMS'}};
  const auto={time:base.time,so2:[1e-8],ss1:[1e-7],ss2:[2e-7],ss3:[3e-7],flags:{so2:['DATA'],ss1:['DATA'],ss2:['DATA'],ss3:['DATA']},fieldMeta:{},provenance:{source:'CAMS ADS Auto'}};
  const out=mergeAutoSo2(base,auto);
  assert.equal(out.ss1[0],9e-7);
  assert.equal(out.ss2[0],2e-7);
  assert.equal(out.ss3[0],3e-7);
  assert.equal(out.so2[0],1e-8);
});

test('CMEMS daily salinity and near-surface temperature are aligned separately',async t=>{
  t.after(()=>{globalThis.fetch=originalFetch});
  const payload={
    configured:true,source:'Copernicus Marine Global Ocean Physics Reanalysis',
    product:'GLOBAL_MULTIYEAR_PHY_001_030',dataset:'cmems_mod_glo_phy_my_0.083deg_P1D-m',
    temporalResolution:'daily',surfaceTemperatureBasis:'thetao uppermost model layer',
    time:['2025-01-01T00:00:00Z','2025-01-02T00:00:00Z'],
    salinity:[34.1,34.2],sst:[18.5,18.7],units:{salinity:'1e-3',sst:'°C'},
    grid:{latitude:25.5,longitude:120.5,depthM:0.494},retrievedAt:'2026-12-09T00:00:00Z'
  };
  globalThis.fetch=async()=>jsonResponse(payload);
  const baseTimes=['2025-01-01T00:00:00Z','2025-01-01T12:00:00Z','2025-01-02T00:00:00Z'];
  const out=await fetchCmemsOcean({lat:25.5,lon:120.5,mode:'historical',year:2025,baseTimes});
  assert.equal(out.salinity.length,3);
  assert.equal(out.sst.length,3);
  assert.ok(Math.abs(out.salinity[1]-34.15)<1e-9);
  assert.ok(Math.abs(out.sst[1]-18.6)<1e-9);
  assert.equal(out.provenance.dataset,'cmems_mod_glo_phy_my_0.083deg_P1D-m');
});
