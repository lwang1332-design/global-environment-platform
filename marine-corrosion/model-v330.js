import {number,valid,RANGES,utcMs,HOUR,fieldQuality} from './data-quality.js';
import {heightCalibrationFactors} from './calibration-v328.js';

const G=9.80665, MU=1.81e-5, RHO_P=2160, RD=287.05;
const CAMS_RH80_RADIUS_BOUNDS=[[0.03,0.5],[0.5,5],[5,20]];
const CAMS_D80_REP=CAMS_RH80_RADIUS_BOUNDS.map(([a,b])=>2*Math.sqrt(a*b));

export const MODEL_VERSION='1.0.0';
export const DEFAULTS={
  kappa:1.1,
  chlorideFraction:0.55,
  washEfficiency:0.65,
  captureFactor:1.0,
  characteristicLength:1.0,
  so2DepVelocity:0.005,
  isoSo2ConcentrationFactor:0.8,
  isoChlorideEquivalentFactor:null,
  proxyDistanceScaleKm:35,
  proxyDistanceFloor:0.02,
  localSprayScale35Km:12,
  localSprayScale75Km:6,
  localSprayCoeff:5.5,
  localSprayWindExp:2.7,
  localSprayWaveExp:0.9,
  proxySaltCoeff:35,
  proxyWindExp:3.41,
  genericImpactionOrientation:0.5,
  camsDryMassFactor:4.3,
  camsRadiusRatio80ToDry:1.99,
  wetScavengingRatePerMm:null,
  wetScavengingHeightM:null,
  aluminiumDensityGcm3:2.70,
  initialSurfaceClMgM2:null,
  experienceHeightCalibration:false
};

export function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
export function mean(a){const x=a.filter(Number.isFinite);return x.length?x.reduce((s,v)=>s+v,0)/x.length:null;}
export function sum(a){return a.filter(Number.isFinite).reduce((s,v)=>s+v,0);}
export function pct(a,p){const x=a.filter(Number.isFinite).sort((m,n)=>m-n);if(!x.length)return null;const k=(x.length-1)*p,f=Math.floor(k),c=Math.ceil(k);return f===c?x[f]:x[f]*(c-k)+x[c]*(k-f);}
export function degDiff(a,b){let d=Math.abs((a-b)%360);return d>180?360-d:d;}
export function maxContiguous(flags){let best=0,cur=0;for(const f of flags){cur=f?cur+1:0;best=Math.max(best,cur);}return best;}
export function magnusRH(t,td){const a=17.625,b=243.04;return clamp(100*Math.exp((a*td)/(b+td)-(a*t)/(b+t)),0,100);}
export function airDensity(tempC,pressureHpa){return (pressureHpa*100)/(RD*(tempC+273.15));}
export function growthFactor(rh,kappa=1.1){const x=clamp(rh,1,98.5)/100;return clamp(Math.pow(1+kappa*x/(1-x),1/3),1,2.8);}
export function particleReynolds(velocityMps,dpUm,rhoAir=1.2,mu=MU){if(!Number.isFinite(velocityMps)||!Number.isFinite(dpUm)||!Number.isFinite(rhoAir)||!Number.isFinite(mu)||dpUm<=0||rhoAir<=0||mu<=0)return null;return rhoAir*Math.max(0,velocityMps)*(dpUm*1e-6)/mu;}
export function settlingVelocity(dpUm,rhoAir=1.2,mu=MU,particleDensity=RHO_P){
  if(!Number.isFinite(dpUm)||dpUm<=0||!Number.isFinite(rhoAir)||rhoAir<=0||!Number.isFinite(mu)||mu<=0||!Number.isFinite(particleDensity)||particleDensity<=rhoAir)return null;
  const d=dpUm*1e-6,lambda=.066e-6;
  const cc=1+(2*lambda/d)*(1.257+.4*Math.exp(-1.1*d/(2*lambda)));
  const stokesBase=((particleDensity-rhoAir)*G*d*d*cc)/(18*mu);
  let v=stokesBase;
  for(let i=0;i<100;i++){
    const re=particleReynolds(v,dpUm,rhoAir,mu);
    if(!Number.isFinite(re))return null;
    let next;
    if(re<=800)next=stokesBase/(1+.15*Math.pow(re,.687));
    else{const cd=Math.max(.44,24/re*(1+.15*Math.pow(re,.687)));next=Math.sqrt(4*(particleDensity-rhoAir)*G*d/(3*rhoAir*cd));}
    if(Math.abs(next-v)<=Math.max(1e-12,Math.abs(v)*1e-8)){v=next;break;}
    v=next;
  }
  return v;
}
export function windAtHeight(u10,u100,height){height=clamp(Number(height||10),2,150);if(!Number.isFinite(u10)||u10<=0)return null;if(!Number.isFinite(u100)||u100<=0)return Math.max(0.1,u10);const alpha=clamp(Math.log(u100/u10)/Math.log(10),0.03,0.5);return Math.max(.1,u10*Math.pow(height/10,alpha));}
export function doseResponse(material,pd,sd,rh,t){if([pd,sd,rh,t].some(v=>number(v)===null)||pd<0||sd<0)return null;pd=Number(pd);sd=Number(sd);rh=Number(rh);t=Number(t);const m=String(material||'carbon_steel');if(m==='zinc'){const f=t<=10?.038*(t-10):-.071*(t-10);return .0129*Math.pow(pd,.44)*Math.exp(.046*rh+f)+.0175*Math.pow(sd,.57)*Math.exp(.008*rh+.085*t);}if(m==='copper'){const f=t<=10?.126*(t-10):-.080*(t-10);return .0053*Math.pow(pd,.26)*Math.exp(.059*rh+f)+.01025*Math.pow(sd,.27)*Math.exp(.036*rh+.049*t);}if(m==='aluminium'){const f=t<=10?.009*(t-10):-.043*(t-10);return .0042*Math.pow(pd,.73)*Math.exp(.025*rh+f)+.0018*Math.pow(sd,.60)*Math.exp(.020*rh+.094*t);}const f=t<=10?.150*(t-10):-.054*(t-10);return 1.77*Math.pow(pd,.52)*Math.exp(.020*rh+f)+.102*Math.pow(sd,.62)*Math.exp(.033*rh+.040*t);}
export function toTable2CorrosionRate(material,penetrationRate,densityGcm3=2.70){if(!Number.isFinite(penetrationRate)||penetrationRate<0)return null;if(String(material||'carbon_steel')!=='aluminium')return penetrationRate;const density=Number(densityGcm3);if(!Number.isFinite(density)||density<=0)return null;return penetrationRate*density;}
export function corrosionClass(material,r){if(!Number.isFinite(r))return 'N/A';if(r<0)return 'INVALID';const m=String(material||'carbon_steel');if(m==='zinc'){if(r<=.1)return'C1';if(r<=.7)return'C2';if(r<=2.1)return'C3';if(r<=4.2)return'C4';if(r<=8.4)return'C5';return'CX';}if(m==='copper'){if(r<=.1)return'C1';if(r<=.6)return'C2';if(r<=1.3)return'C3';if(r<=2.8)return'C4';if(r<=5.6)return'C5';return'CX';}if(m==='aluminium'){if(r<=.6)return'C2';if(r<=2)return'C3';if(r<=5)return'C4';if(r<=10)return'C5';return'CX';}if(r<=1.3)return'C1';if(r<=25)return'C2';if(r<=50)return'C3';if(r<=80)return'C4';if(r<=200)return'C5';return'CX';}
export function chlorideClass(s){if(!Number.isFinite(s))return 'N/A';if(s<0)return 'INVALID';if(s<=3)return'S0';if(s<=60)return'S1';if(s<=300)return'S2';if(s<=1500)return'S3';return'OUT_OF_SCOPE';}
export function isoTowClass(h){if(!Number.isFinite(h))return'N/A';if(h<0)return'INVALID';if(h<=10)return'τ1';if(h<=250)return'τ2';if(h<=2500)return'τ3';if(h<=5500)return'τ4';return'τ5';}

export const ISO9223_DOSE_RESPONSE_DOMAIN=Object.freeze({temperatureC:[-17.1,28.7],relativeHumidityPercent:[34,93],so2DepositionMgM2D:[0.7,150.4],chlorideDepositionMgM2D:[0.4,760.5]});
export function doseResponseDomainStatus({t,rh,pd,sd}={}){
  const checks=[['temperatureC',t,ISO9223_DOSE_RESPONSE_DOMAIN.temperatureC],['relativeHumidityPercent',rh,ISO9223_DOSE_RESPONSE_DOMAIN.relativeHumidityPercent],['so2DepositionMgM2D',pd,ISO9223_DOSE_RESPONSE_DOMAIN.so2DepositionMgM2D],['chlorideDepositionMgM2D',sd,ISO9223_DOSE_RESPONSE_DOMAIN.chlorideDepositionMgM2D]];
  const outside=checks.filter(([,v,[lo,hi]])=>!Number.isFinite(v)||v<lo||v>hi).map(([key,v,[lo,hi]])=>({key,value:v,min:lo,max:hi}));
  return {within:outside.length===0,outside,policy:'platform_conservative_no_extrapolation',note:'区间为ISO 9223 Table 3剂量—响应函数推导数据区间；平台对区间外输入采取保守门控。'};
}
export const ISO9224_TIME_EXPONENTS=Object.freeze({carbon_steel:{B1:.523,B2:.575},zinc:{B1:.813,B2:.873},copper:{B1:.667,B2:.726},aluminium:{B1:.728,B2:.807}});
export function iso9224Attack(firstYearRate,material,years,estimate='B1'){
  if(!Number.isFinite(firstYearRate)||firstYearRate<0||!Number.isFinite(years)||years<0)return null;
  const b=ISO9224_TIME_EXPONENTS[String(material||'carbon_steel')]?.[String(estimate).toUpperCase()];
  if(!Number.isFinite(b))return null;
  if(years<=20)return firstYearRate*Math.pow(years,b);
  return firstYearRate*(Math.pow(20,b)+b*Math.pow(20,b-1)*(years-20));
}
export function iso9224Forecast(firstYearRate,material,designLife=25){
  if(!Number.isFinite(firstYearRate)||firstYearRate<0)return null;
  const life=clamp(Number(designLife)||25,1,100),years=[...new Set([1,3,5,10,15,20,life])].sort((a,b)=>a-b);
  const unit=String(material||'carbon_steel')==='aluminium'?'g/m²':'μm';
  return {standard:'ISO 9224:2012',quantity:'cumulative first-year corrosion attack projection',basis:'ISO 9223 calculated first-year rate; projection only, not ISO 9226 specimen measurement. B2 uses the ISO 9224 upper time-exponent estimate (mean b + 2σ) and does not include uncertainty in r_corr.',unit,designLifeYears:life,years:years.map(year=>({year,B1:iso9224Attack(firstYearRate,material,year,'B1'),B2:iso9224Attack(firstYearRate,material,year,'B2'),extensionBeyond20:year>20}))};
}
export function iso9223Uncertainty(material,rate){
  if(!Number.isFinite(rate)||rate<0)return null;
  const bounds=String(material||'carbon_steel')==='aluminium'?{lower:-.50,upper:1.00}:{lower:-.33,upper:.50};
  return {basis:'ISO 9223:2012 Annex A model-estimation uncertainty; not a statistical confidence interval for this platform',lower:rate*(1+bounds.lower),upper:rate*(1+bounds.upper),lowerPercent:bounds.lower*100,upperPercent:bounds.upper*100};
}


export function distanceFactor(distanceKm,scaleKm=35,floor=0.02){const d=Math.max(0,Number(distanceKm)||0),L=Math.max(.1,Number(scaleKm)||35),f=clamp(Number(floor)||0,0,.5);return f+(1-f)*Math.exp(-d/L);}
export function fetchFactor(fetchKm){return .35+.65*clamp((Number(fetchKm)||0)/250,0,1);}
export function sprayFetchFactor(fetchKm){return clamp(.25+.75*(Number(fetchKm)||0)/100,.15,1.3);}
export function isoSo2DepFromConcentration(pc,factor=.8){return number(pc)===null?null:Number(pc)*factor;}
export function camsDrySaltConcentration(q80,rho,dryMassFactor=4.3,heightFactor=1){return number(q80)===null||!Number.isFinite(rho)?null:Number(q80)/dryMassFactor*rho*1e9*heightFactor;}
export function camsAmbientDiameter(binIndex,rh,kappa=1.1){const d80=CAMS_D80_REP[binIndex];if(!Number.isFinite(d80))return null;return d80*growthFactor(rh,kappa)/growthFactor(80,kappa);}
export function proxyAmbientDiameter(binIndex,rh,kappa=1.1,radiusRatio80ToDry=1.99){const d80=CAMS_D80_REP[binIndex];if(!Number.isFinite(d80))return null;const ratio=Number.isFinite(Number(radiusRatio80ToDry))&&Number(radiusRatio80ToDry)>0?Number(radiusRatio80ToDry):1.99;const dDry=d80/ratio;const effectiveGrowth=ratio*growthFactor(rh,kappa)/growthFactor(80,kappa);return dDry*effectiveGrowth;}
export function wetDepositionFlux(concentrationUgM3,rainMmH,dtHours,ratePerMm,heightM){
  if(!Number.isFinite(concentrationUgM3)||!Number.isFinite(rainMmH)||rainMmH<=0||!Number.isFinite(dtHours)||dtHours<=0||!Number.isFinite(ratePerMm)||ratePerMm<=0||!Number.isFinite(heightM)||heightM<=0)return null;
  const lambdaPerHour=ratePerMm*rainMmH;
  const fraction=1-Math.exp(-lambdaPerHour*dtHours);
  const massMgM2=concentrationUgM3*heightM*fraction/1000;
  return massMgM2*24/dtHours;
}

export function bearingContext(gis,wd){
  const bins=(gis?.bearingBins||[]).filter(b=>Number.isFinite(Number(b.bearing))&&Number.isFinite(Number(b.seaDistanceKm))&&Number.isFinite(Number(b.fetchKm))).map(b=>({...b,bearing:(Number(b.bearing)%360+360)%360})).sort((a,b)=>a.bearing-b.bearing);
  if(!bins.length)return null;
  const x=(Number(wd)%360+360)%360;
  let hi=bins.findIndex(b=>b.bearing>=x);if(hi<0)hi=0;let lo=(hi-1+bins.length)%bins.length;
  const a=bins[lo],b=bins[hi];if(a===b||a.bearing===x)return {...b,interpolated:false};
  let aBearing=a.bearing,bBearing=b.bearing;if(hi===0)bBearing+=360;let xx=x;if(xx<aBearing)xx+=360;
  const f=(xx-aBearing)/(bBearing-aBearing);
  const lerp=(u,v)=>Number(u)+f*(Number(v)-Number(u));
  return {bearing:x,seaDistanceKm:lerp(a.seaDistanceKm,b.seaDistanceKm),fetchKm:lerp(a.fetchKm,b.fetchKm),directionalSpreadKm:Math.max(Number(a.directionalSpreadKm)||0,Number(b.directionalSpreadKm)||0),interpolated:true};
}

const FIELD_LABELS={t:'气温',td:'露点',rh:'相对湿度',rain:'降水',pressure:'气压',cloud:'云量',u10:'10 m风速',u100:'100 m风速',wd:'风向',sw:'短波辐射',blh:'边界层高度',hs:'有效波高',tp:'波周期',salinity:'盐度',ss1:'CAMS细粒海盐',ss2:'CAMS中粒海盐',ss3:'CAMS粗粒海盐',so2:'SO₂'};
const FIELD_UNITS={t:'°C',td:'°C',rh:'%',rain:'mm/h',pressure:'hPa',cloud:'%',u10:'m/s',u100:'m/s',wd:'°',sw:'W/m²',blh:'m',hs:'m',tp:'s',salinity:'PSU',ss1:'kg/kg@RH80',ss2:'kg/kg@RH80',ss3:'kg/kg@RH80',so2:'kg/kg'};
export const ENGINEERING_MODEL_REGISTER=Object.freeze([
  {id:'EM-01',name:'海盐背景Proxy浓度',equation:'Cproxy=K·(u10/5)^n·(Hs/2)^p·(S/35)·Fdistance·Ffetch·Fheight',parameterRefs:[['proxySaltCoeff','μg/m³'],['proxyWindExp','—'],['localSprayWaveExp','—'],['proxyDistanceScaleKm','km'],['proxyDistanceFloor','—']],fixedParameters:[{key:'fetchFactor',value:'0.35+0.65·clamp(Fetch/250,0,1)',unit:'—'},{key:'BLH factor',value:'clamp(exp(-0.08·max(H-10,0)/max(80,BLH)),0.92,1)',unit:'—'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台经验Proxy模型参数；需以现场空气海盐浓度/沉降数据标定',applicability:'仅用于CAMS缺Bin或数据源不足时的工程Screening；输出必须标记EST/PROXY',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-02',name:'局地海浪喷雾源强与衰减',equation:'C0=Kspray·(u10/8)^a·(Hs/1.5)^b·(S/35)·FsprayFetch·Fheight；C35=0.68·C0·exp(-D/12)，C75=0.32·C0·exp(-D/6)',parameterRefs:[['localSprayCoeff','μg/m³'],['localSprayWindExp','—'],['localSprayWaveExp','—'],['localSprayScale35Km','km'],['localSprayScale75Km','km']],fixedParameters:[{key:'sprayFetchFactor',value:'clamp(0.25+0.75·Fetch/100,0.15,1.3)',unit:'—'},{key:'35 μm fraction',value:0.68,unit:'—'},{key:'75 μm fraction',value:0.32,unit:'—'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台局地喷雾经验模型；35 μm与75 μm独立衰减尺度尚待外场标定',applicability:'用于>20 μm局地喷雾Screening，不代表CAMS直接观测',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-03',name:'海盐颗粒重力终端沉降',equation:'Re_p=ρair·vt·dp/μ；按Schiller–Naumann阻力相关式迭代求vt',fixedParameters:[{key:'particleDensity',value:2160,unit:'kg/m³'},{key:'airDynamicViscosity',value:1.81e-5,unit:'Pa·s'}],sourceType:'PHYSICAL_CORRELATION',sourceBasis:'Schiller–Naumann球形颗粒阻力近似；当前未引入非球形形状因子',applicability:'球形/等体积颗粒近似；高Re适用域及海盐晶体形状效应需独立核实',calibrationStatus:'FORMULA_IMPLEMENTED_FIELD_VALIDATION_PENDING',uncertainty:'粒径、密度、球形度误差未量化'},
  {id:'EM-04',name:'湍流沉降附加速度',equation:'vturb=0.00018+0.00006·u',fixedParameters:[{key:'intercept',value:0.00018,unit:'m/s'},{key:'windSlope',value:0.00006,unit:'—'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台经验附加项；不是ISO 9223标准公式',applicability:'与重力沉降分项输出；需用现场沉降/风洞数据标定',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-05',name:'惯性碰撞沉积效率',equation:'Stk=ρp·dp²·u/(18μL)；η=clamp(0.65·Stk/(1+Stk),0,0.75)',parameterRefs:[['characteristicLength','m'],['genericImpactionOrientation','—'],['captureFactor','—']],fixedParameters:[{key:'efficiencyCoefficient',value:0.65,unit:'—'},{key:'efficiencyCap',value:0.75,unit:'—'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台工程捕集效率关系；需按部件几何、流场和朝向验证',applicability:'当前为通用部件Screening，不代表具体设备表面沉积效率',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-06',name:'降雨湿沉降',equation:'Jwet=(C[μg/m³]·Heff[m]/1000)·[1-exp(-λr·Rain[mm/h]·Δt[h])]·24/Δt；输出mg/(m²·d)',parameterRefs:[['wetScavengingRatePerMm','mm⁻¹'],['wetScavengingHeightM','m']],sourceType:'ENGINEERING_RESEARCH_MODEL',sourceBasis:'量纲闭合研究模型；λr与Heff必须经试验/文献/外场数据标定',applicability:'仅在显式配置参数后启用；不等同ISO 9225湿烛Sd',calibrationStatus:'DISABLED_UNTIL_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-07',name:'表面盐雨洗清除',equation:'W=1-[1-εw·(1-exp(-0.16·Rain))]^Δt',parameterRefs:[['washEfficiency','—']],fixedParameters:[{key:'rainCoefficient',value:0.16,unit:'mm⁻¹'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台经验雨洗关系；需表面挂片/盐分冲洗试验标定',applicability:'用于表面盐库存Screening',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-08',name:'风致再悬浮',equation:'u>12 m/s且无雨时，按0.003·(u-12)进行限幅清除',fixedParameters:[{key:'threshold',value:12,unit:'m/s'},{key:'coefficient',value:0.003,unit:'—'},{key:'maxFractionPerHour',value:0.08,unit:'—'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台经验再悬浮判据；未完成部件表面试验标定',applicability:'用于表面盐库存Screening',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-09',name:'表面温度估算',equation:'Ts=Tair+0.0018·SW-(1-Cloud/100)·1.7/(1+0.28·u)',fixedParameters:[{key:'solarCoefficient',value:0.0018,unit:'K·m²/W'},{key:'radiativeCoefficient',value:1.7,unit:'K'},{key:'windCoefficient',value:0.28,unit:'s/m'}],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'简化表面能量平衡代理关系；未替代部件热惯性、导热和辐射边界计算',applicability:'仅用于凝露/湿润Screening；不作为真实部件表面温度',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-10',name:'雾、潮解与Salt-Wet判据',equation:'Fog: RH≥97%, T-Td≤0.6 K, u<12 m/s；Deliquescence: SurfaceCl>20 mg/m²且RH>75%',fixedParameters:[{key:'fogRhThreshold',value:97,unit:'%'},{key:'fogDewPointMargin',value:0.6,unit:'K'},{key:'deliquescenceInventoryThreshold',value:20,unit:'mg/m²'},{key:'deliquescenceRhThreshold',value:75,unit:'%'}],sourceType:'ENGINEERING_HEURISTIC',sourceBasis:'平台诊断阈值；需与现场凝露/盐湿传感器数据对比',applicability:'作为设备表面风险筛查，不等同ISO TOW定义',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-11',name:'海盐质量到Cl⁻沉降比例',equation:'JCl=Jsalt·fCl',parameterRefs:[['chlorideFraction','—']],sourceType:'ENGINEERING_ASSUMPTION',sourceBasis:'平台海盐化学组成简化比例；实际受海域、粒径及气象影响',applicability:'仅为工程Cl⁻沉降估算，不等同ISO 9225湿烛Sd',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-12',name:'SO₂浓度到沉降率近似换算',equation:'Pd≈0.8·Pc',parameterRefs:[['isoSo2ConcentrationFactor','—'],['so2DepVelocity','m/s']],sourceType:'STANDARD_APPROXIMATION',sourceBasis:'ISO 9223给出的近似等效关系；Pc/Pd均须按年平均口径，CAMS不是现场实测',applicability:'ISO 9225年平均Pc/Pd均可用于L3；Pc按Pd=0.8Pc换算，CAMS估算仅用于L2',calibrationStatus:'DOCUMENTED_APPROXIMATION_NOT_SITE_VALIDATED',uncertainty:'沉降速度随场址和气象变化，未量化'},
  {id:'EM-13',name:'风速高度剖面',equation:'α=clamp(ln(U100/U10)/ln(10),0.03,0.5)；Uz=max(0.1,U10·(z/10)^α)',sourceType:'EMPIRICAL_PROFILE',sourceBasis:'双高度风速幂律剖面；未考虑粗糙度分区和大气稳定度',applicability:'仅在U10与U100成对有效时进行高度换算；否则退回U10并标记来源限制',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'未量化'},
  {id:'EM-14',name:'表面Cl⁻初始库存',equation:'SurfaceCl(t0)=用户输入值；未输入时采用0值工程假设',parameterRefs:[['initialSurfaceClMgM2','mg/m²']],sourceType:'INITIAL_STATE_ASSUMPTION',sourceBasis:'初始条件由用户输入或0值假设决定，不是模型推导或现场实测',applicability:'库存累计结果对初始状态敏感；无实测输入时必须保留0值假设标识',calibrationStatus:'USER_INPUT_OR_ZERO_ASSUMPTION',uncertainty:'未量化'},
  {id:'EM-15',name:'表面Cl⁻库存动态平衡',equation:'S(t+Δt)=max[0,S(t)+JCl·Δt/24−W·S(t)−R·S(t)]',sourceType:'ENGINEERING_STATE_MODEL',sourceBasis:'平台状态累计模型；JCl为工程Cl⁻沉降，W为雨洗分数，R为再悬浮分数',applicability:'只在时间轴连续且初始库存已声明时具有连续状态意义；缺测/断档后库存置为未知',calibrationStatus:'NOT_INDEPENDENTLY_CALIBRATED',uncertainty:'初始状态、沉降和清除项误差未量化'},
  {id:'EM-16',name:'海盐吸湿增长',equation:'GF(RH)=[1+κ·RH/(1−RH)]^(1/3)；d(RH)=d80·GF(RH)/GF(80%)',parameterRefs:[['kappa','—']],sourceType:'PHYSICAL_PARAMETERIZATION',sourceBasis:'κ-Köhler型简化吸湿增长；κ=1.1为平台海盐假设，RH80粒径基准按CAMS归一化',applicability:'RH限制在1%～98.5%；粒子组成和混合态效应未显式求解',calibrationStatus:'PARAMETER_ASSUMPTION_FIELD_VALIDATION_PENDING',uncertainty:'κ与粒子组成误差未量化'}
]);

export const REFERENCES=[
  {title:'ISO 9223:2012',url:'https://www.iso.org/standard/53499.html',scope:'首年腐蚀剂量响应；Pd/Sd必须使用标准等效输入。'},
  {title:'ISO 9225:2012',url:'https://www.iso.org/standard/53501.html',scope:'SO₂和Cl⁻沉降测量及方法等效。'},
  {title:'ECMWF CAMS sea-salt basis',url:'https://confluence.ecmwf.int/spaces/CKB/pages/70951402/CAMS+global+sea+salt+aerosol+mixing+ratios',scope:'CAMS海盐质量与粒径按RH80表达；干质量因子4.3，RH80半径转干半径因子1.99。'},
  {title:'ISO 9224:2012',url:'https://www.iso.org/standard/53500.html',scope:'B1/B2时间指数、20年内幂函数与20年后保守线性延伸。'},
  {title:'corrosionCalcData.csv 数据审计',url:'./calibration-audit.json',scope:'仅作空间参考/高度探索；V1.0不自动沿用旧腐蚀校准。'}
];

function readValue(obj,key,i){return valid(obj?.[key]?.[i],RANGES[key]);}
function weighted(rows,key){const a=rows.filter(x=>Number.isFinite(x[key])&&x.dt>0),h=a.reduce((s,x)=>s+x.dt,0);return h?a.reduce((s,x)=>s+x[key]*x.dt,0)/h:null;}
function cumulative(rows,key,scale=1){const a=rows.filter(x=>Number.isFinite(x[key]));return a.length?a.reduce((s,x)=>s+x[key]*x.dt*scale,0):null;}
function maximum(rows,key){const a=rows.map(x=>x[key]).filter(Number.isFinite);return a.length?Math.max(...a):null;}
function continuousWet(rows){let longest=0,current=0,last=null;for(const r of rows){const ms=utcMs(r.time);if(last!==null&&ms-last>1.01*HOUR)current=0;current=r.wet===true?current+r.dt:0;longest=Math.max(longest,current);last=ms}return longest;}
function sumFlag(rows,key){const a=rows.filter(x=>typeof x[key]==='boolean');return a.length?a.reduce((s,x)=>s+(x[key]?x.dt:0),0):null;}
export function validateParameters(cfg={},overrides={}){
  const P={...DEFAULTS,height:10,designLife:25,mode:'historical',exposureZone:'atmospheric',minCoverage:.95,material:'carbon_steel',...cfg};
  const errors=[],range=(key,lo,hi)=>{const v=Number(P[key]);if(!Number.isFinite(v)||v<lo||v>hi)errors.push(`${key}需为${lo}～${hi}`);};
  range('height',2,150);range('designLife',1,100);range('minCoverage',.5,1);range('kappa',.1,3);range('chlorideFraction',0,1);range('washEfficiency',0,1);range('captureFactor',0,10);range('characteristicLength',.05,100);
  range('aluminiumDensityGcm3',2.3,3.2);range('isoSo2ConcentrationFactor',0,2);range('camsDryMassFactor',.1,10);range('camsRadiusRatio80ToDry',1,3);
  if(!['historical','current'].includes(P.mode))errors.push('mode必须为historical或current');
  if(!['atmospheric','splash','tidal','submerged'].includes(P.exposureZone))errors.push('exposureZone不受支持');
  if(!['carbon_steel','zinc','copper','aluminium'].includes(P.material))errors.push('material不受支持');
  if(P.latitude!==undefined&&(!Number.isFinite(Number(P.latitude))||Math.abs(Number(P.latitude))>90))errors.push('纬度超出-90～90');
  if(P.longitude!==undefined&&(!Number.isFinite(Number(P.longitude))||Math.abs(Number(P.longitude))>180))errors.push('经度超出-180～180');
  if(P.requestedYears!==undefined&&(!Array.isArray(P.requestedYears)||P.requestedYears.length<1||P.requestedYears.length>5||P.requestedYears.some(y=>!Number.isInteger(Number(y))||Number(y)<1900||Number(y)>2100)||new Set(P.requestedYears.map(Number)).size!==P.requestedYears.length))errors.push('requestedYears必须为1～5个不重复的1900～2100整数年份');
  if(P.isoChlorideEquivalentFactor!==null&&P.isoChlorideEquivalentFactor!==undefined&&(!Number.isFinite(Number(P.isoChlorideEquivalentFactor))||Number(P.isoChlorideEquivalentFactor)<0||Number(P.isoChlorideEquivalentFactor)>10000))errors.push('isoChlorideEquivalentFactor需为0～10000');
  if(P.initialSurfaceClMgM2!==null&&P.initialSurfaceClMgM2!==undefined&&(!Number.isFinite(Number(P.initialSurfaceClMgM2))||Number(P.initialSurfaceClMgM2)<0||Number(P.initialSurfaceClMgM2)>100000))errors.push('initialSurfaceClMgM2需为0～100000 mg/m²');
  const overrideRanges={so2Dep:[0,2000],isoChlorideDep:[0,5000],waveHeight:[0,30],salinity:[0,50]};
  for(const [key,[lo,hi]] of Object.entries(overrideRanges)){const v=overrides?.[key];if(v!==undefined&&v!==null&&(!Number.isFinite(Number(v))||Number(v)<lo||Number(v)>hi))errors.push(`${key}覆盖值需为${lo}～${hi}`);}
  if(errors.length)throw new Error('参数校验失败：'+errors.join('；'));
  return true;
}

export function iso9225EvidenceStatus(overrides={}){
  const periodReady=evidence=>{
    if(!evidence||evidence.verified!==true||!String(evidence.recordId||'').trim())return false;
    const start=Date.parse(evidence.periodStart||''),end=Date.parse(evidence.periodEnd||'');
    return Number.isFinite(start)&&Number.isFinite(end)&&end>start&&(end-start)/86400000>=365;
  };
  const so2=overrides.so2DepEvidence||{};
  const so2MethodReady=(so2.method==='ISO9225_PD'&&so2.inputMode==='pd'&&Number(so2.conversionFactor)===1)
    ||(so2.method==='ISO9225_PC'&&so2.inputMode==='pc'&&Math.abs(Number(so2.conversionFactor)-0.8)<1e-12);
  const so2PdReady=periodReady(so2)&&so2MethodReady;
  const chlorideSdReady=periodReady(overrides.isoChlorideEvidence)&&overrides.isoChlorideEvidence.method==='ISO9225_WET_CANDLE';
  return {ready:so2PdReady&&chlorideSdReady,so2PdReady,chlorideSdReady,requirements:{so2:'ISO 9225 annual-average Pc or Pd; >=365 days; record ID; verified; Pc is converted with Pd=0.8Pc',chloride:'ISO 9225 wet-candle Sd annual average; >=365 days; record ID; verified'}};
}

function periodSummary(rows,cfg,expectedHours,formalEvidenceReady=false){
  const validRows=rows.filter(x=>x.valid),hours=validRows.reduce((s,x)=>s+x.dt,0),coverage=expectedHours?hours/expectedHours:0,complete=coverage>=(cfg.minCoverage??.95);
  const material=cfg.material||'carbon_steel',atmospheric=(cfg.exposureZone||'atmospheric')==='atmospheric',historical=cfg.mode==='historical';
  const vals=k=>rows.map(x=>x[k]).filter(Number.isFinite),temp=weighted(validRows,'t'),rh=weighted(validRows,'rh'),cl=weighted(validRows,'clDep'),isoCl=weighted(validRows,'isoClDep'),pd=weighted(validRows,'isoSo2Dep');
  const isoDomain=doseResponseDomainStatus({t:temp,rh,pd,sd:isoCl}),screeningDomain=doseResponseDomainStatus({t:temp,rh,pd,sd:cl});
  const canScreen=historical&&atmospheric&&complete&&[temp,rh,cl,pd].every(Number.isFinite);
  const canIso=formalEvidenceReady&&historical&&atmospheric&&complete&&[temp,rh,isoCl,pd].every(Number.isFinite)&&isoDomain.within;
  const screeningPenetration=canScreen?doseResponse(material,pd,cl,rh,temp):null,isoPenetration=canIso?doseResponse(material,pd,isoCl,rh,temp):null;
  const screeningRate=toTable2CorrosionRate(material,screeningPenetration,cfg.aluminiumDensityGcm3??2.70),isoRate=toTable2CorrosionRate(material,isoPenetration,cfg.aluminiumDensityGcm3??2.70);
  const salt=weighted(validRows,'saltDep'),air=weighted(validRows,'airSalt'),tow=sumFlag(rows,'tow');
  return {hours,expectedHours,coveragePercent:coverage*100,validForAnnualEstimate:historical&&complete,mode:cfg.mode,exposureZone:cfg.exposureZone||'atmospheric',material,height:cfg.height,designLife:cfg.designLife,
    airSaltMean:air,airSaltP95:pct(vals('airSalt'),.95),airSaltP99:pct(vals('airSalt'),.99),saltDepMean:salt,clDepMean:cl,isoClDepMean:isoCl,clDepP95:pct(vals('clDep'),.95),clDepP99:pct(vals('clDep'),.99),
    cumulativeCl:cumulative(rows,'clDep',1/24/1000),cumulativeSalt:cumulative(rows,'saltDep',1/24/1000),surfaceClMean:weighted(validRows,'surfaceCl'),surfaceClP95:pct(vals('surfaceCl'),.95),surfaceClMax:maximum(rows,'surfaceCl'),
    towHours:tow,condHours:sumFlag(rows,'cond'),fogHours:sumFlag(rows,'fog'),wetHours:sumFlag(rows,'wet'),saltWetHours:sumFlag(rows,'saltWet'),longestWet:continuousWet(rows),wetDryCycles:Math.min(rows.filter(x=>x.wetStart).length,rows.filter(x=>x.dryStart).length),
    meanTemp:temp,meanRh:rh,meanBlh:weighted(validRows,'blh'),meanWaveHeight:weighted(validRows,'hs'),meanSalinity:weighted(validRows,'sal'),meanSo2Dep:pd,meanSo2Conc:weighted(validRows,'so2Conc'),meanPhysicalSo2Dep:weighted(validRows,'physicalSo2Dep'),
    firstYearCorrosion:isoRate,isoFirstYearCorrosion:isoRate,firstYearCorrosionPenetration:isoPenetration,screeningFirstYearCorrosion:screeningRate,screeningFirstYearPenetration:screeningPenetration,climateMeanCorrosion:isoRate,
    corrosionClass:corrosionClass(material,isoRate),isoCorrosionClass:corrosionClass(material,isoRate),screeningCorrosionClass:corrosionClass(material,screeningRate),
    chlorideClass:chlorideClass(isoCl),engineeringChlorideClass:chlorideClass(cl),marineRatio:weighted(validRows,'marinePercent'),effectiveFetchP95:pct(vals('fetchKm'),.95),upwindSeaDistanceP50:pct(vals('upwindSeaDist'),.5),coarseContributionMean:weighted(validRows,'coarsePct'),
    effectiveBulkDepositionVelocity:air>0&&salt!==null?salt*1000/(air*86400):null,isoTowClass:historical&&complete&&tow!==null?isoTowClass(tow):'—',
    isoInputsReady:canIso,isoEvidenceReady:formalEvidenceReady,screeningInputsReady:canScreen,isoDoseResponseDomain:isoDomain,screeningDoseResponseDomain:screeningDomain,
    aluminiumDensityGcm3:material==='aluminium'?(Number(cfg.aluminiumDensityGcm3)||2.70):null,isoStandardUncertainty:iso9223Uncertainty(material,isoRate)};
}

export function computeModel({weather,cams,ocean,gis,cfg={},overrides={},calibrationModel=null}){
  const P={...DEFAULTS,height:10,designLife:25,mode:'historical',exposureZone:'atmospheric',minCoverage:.95,...cfg,experienceHeightCalibration:false};validateParameters(P,overrides);
  const time=weather?.time||[];if(!time.length)throw new Error('没有可计算的小时数据');
  const times=time.map(utcMs);if(times.some((t,i)=>!Number.isFinite(t)||(i>0&&t<=times[i-1])))throw new Error('计算时间轴必须按UTC递增且没有重复时间');
  const steps=times.slice(1).map((t,i)=>(t-times[i])/HOUR).filter(d=>d>0&&d<=1),nominalStep=steps.length?pct(steps,.5):1;
  const qualityValues={},qualityFlags={};for(const k of Object.keys(FIELD_LABELS)){qualityValues[k]=[];qualityFlags[k]=[]}
  const initialSurfaceCl=number(P.initialSurfaceClMgM2)??0;let surfaceCl=initialSurfaceCl,previousWet=false,previousTime=null,stateContinuity=true,segments=1,sampleRecorded=false;const out=[];
  const choose=(obj,key,i,fallback=null,overrideKey=null,overrideValue=null)=>{
    const raw=readValue(obj,key,i);let value=raw,flag=raw===null?'MISSING':(obj?.flags?.[key]?.[i]||'RAW');
    if(overrideKey&&number(overrides[overrideKey])!==null){value=number(overrides[overrideKey]);flag='OVERRIDE'}
    else if(value===null&&number(overrideValue)!==null){value=number(overrideValue);flag='CALC'}
    else if(value===null&&fallback!==null){value=fallback;flag='EST'}
    qualityValues[key]?.push(value);qualityFlags[key]?.push(flag);return {raw,value,flag};
  };

  for(let i=0;i<time.length;i++){
    const ms=times[i],delta=i+1<time.length?(times[i+1]-ms)/HOUR:nominalStep,dt=Math.min(nominalStep,delta);
    if(previousTime!==null&&(ms-previousTime)/HOUR>nominalStep*1.01){surfaceCl=null;previousWet=null;stateContinuity=false;segments++}
    previousTime=ms;
    const rawT=readValue(weather,'t',i),rawTd=readValue(weather,'td',i),rawRh=readValue(weather,'rh',i);
    const rhDerived=rawT!==null&&rawTd!==null?magnusRH(rawT,rawTd):null;
    const tdDerived=rawT!==null&&rawRh>0?243.04*(Math.log(rawRh/100)+17.625*rawT/(243.04+rawT))/(17.625-Math.log(rawRh/100)-17.625*rawT/(243.04+rawT)):null;
    const values={},flags={},rawInputs={};const put=(key,result)=>{values[key]=result.value;flags[key]=result.flag;rawInputs[key]=result.raw;return result.value};
    const t=put('t',choose(weather,'t',i)),td=put('td',choose(weather,'td',i,null,null,tdDerived)),rh=put('rh',choose(weather,'rh',i,null,null,rhDerived)),rain=put('rain',choose(weather,'rain',i)),u10=put('u10',choose(weather,'u10',i)),wd=put('wd',choose(weather,'wd',i));
    const p=put('pressure',choose(weather,'pressure',i)),cloud=put('cloud',choose(weather,'cloud',i,50)),sw=put('sw',choose(weather,'sw',i,0)),u100=put('u100',choose(weather,'u100',i)),blh=put('blh',choose(weather,'blh',i,800));
    const hs=put('hs',choose(ocean,'hs',i,1.5,'waveHeight')),tp=put('tp',choose(ocean,'tp',i,7)),sal=put('salinity',choose(ocean,'salinity',i,35,'salinity'));
    const mixes=['ss1','ss2','ss3'].map((key,j)=>put(key,choose(cams,key,i,null,'camsSs'+(j+1)))),so2Mix=put('so2',choose(cams,'so2',i,null,'camsSo2'));
    const validHour=[t,rh,rain,u10,wd].every(Number.isFinite);
    if(!validHour){surfaceCl=null;stateContinuity=false;previousWet=null;out.push({time:new Date(ms).toISOString(),dt,valid:false,t,td,rh,rain,flags,rawInputs,effectiveInputs:values,reason:'缺少气温、湿度、风速、风向或降水；未以0补齐'});continue}

    const u=windAtHeight(u10,u100,P.height),rho=Number.isFinite(p)?airDensity(t,p):null,rhoForPhysics=Number.isFinite(rho)?rho:1.2,bin=bearingContext(gis,wd);
    const upwindSeaDist=number(bin?.seaDistanceKm)??number(gis?.distanceToCoastKm)??50,fetchKm=number(bin?.fetchKm)??0,marine=upwindSeaDist<=100;
    const dFactor=distanceFactor(upwindSeaDist,P.proxyDistanceScaleKm,P.proxyDistanceFloor),fFactor=fetchFactor(fetchKm),sFetch=sprayFetchFactor(fetchKm);
    const hc=heightCalibrationFactors(P.height,false),blhMod=clamp(Math.exp(-.08*Math.max(0,P.height-10)/Math.max(80,blh)),.92,1),backgroundHeightFactor=hc.background*blhMod,sprayHeightFactor=hc.localSpray*blhMod;

    const proxy=P.proxySaltCoeff*Math.pow(Math.max(u10,.2)/5,P.proxyWindExp)*Math.pow(hs/2,P.localSprayWaveExp)*(sal/35)*dFactor*fFactor*backgroundHeightFactor;
    const proxyFractions=[.18,.42,.40],ci=[0,0,0,0,0],binSource=[];
    mixes.forEach((mix,j)=>{
      const dry=Number.isFinite(mix)?camsDrySaltConcentration(mix,rho,P.camsDryMassFactor,backgroundHeightFactor):null;
      if(Number.isFinite(dry)){ci[j]=dry;binSource[j]='CAMS_RH80_TO_DRY'}
      else{ci[j]=proxy*proxyFractions[j];binSource[j]=Number.isFinite(mix)?'PROXY_FILL_PRESSURE_OR_DENSITY_MISSING':'PROXY_FILL'}
    });
    const sprayBase=P.localSprayCoeff*Math.pow(Math.max(u10,1)/8,P.localSprayWindExp)*Math.pow(hs/1.5,P.localSprayWaveExp)*(sal/35)*sFetch*sprayHeightFactor;
    ci[3]=sprayBase*.68*Math.exp(-upwindSeaDist/P.localSprayScale35Km);ci[4]=sprayBase*.32*Math.exp(-upwindSeaDist/P.localSprayScale75Km);binSource[3]='LOCAL_SPRAY_35';binSource[4]='LOCAL_SPRAY_75';

    let saltDep=0,coarseDep=0,dryDep=0,impactionDep=0,wetDep=0,wetDepAvailable=true;const bins=[];
    [0,1,2,3,4].forEach(j=>{
      const diameter=j<3?(binSource[j]==='CAMS_RH80_TO_DRY'?camsAmbientDiameter(j,rh,P.kappa):proxyAmbientDiameter(j,rh,P.kappa,P.camsRadiusRatio80ToDry)):(j===3?35:75);
      const settling=settlingVelocity(diameter,rhoForPhysics),turbulentDepositionVelocity=.00018+.00006*u,vd=(settling??0)+turbulentDepositionVelocity,dry=ci[j]*vd*86.4,stk=RHO_P*(diameter*1e-6)**2*u/(18*MU*Math.max(P.characteristicLength,.05)),eta=clamp(.65*stk/(1+stk),0,.75),imp=ci[j]*u*eta*P.genericImpactionOrientation*86.4;
      const wet=wetDepositionFlux(ci[j],rain,dt,P.wetScavengingRatePerMm,P.wetScavengingHeightM);if(rain>0&&wet===null)wetDepAvailable=false;
      const wetForTotal=wet??0,d=(dry+imp+wetForTotal)*P.captureFactor;
      dryDep+=dry*P.captureFactor;impactionDep+=imp*P.captureFactor;wetDep+=wetForTotal*P.captureFactor;saltDep+=d;if(diameter>=10)coarseDep+=d;
      bins.push({diameter,concentration:ci[j],source:binSource[j],terminalSettlingVelocity:settling,turbulentDepositionVelocity,vd,particleReynolds:particleReynolds(settling??0,diameter,rhoForPhysics),stk,eta,dry,imp,wet,deposition:d});
    });

    const airSalt=ci.reduce((s,v)=>s+v,0),clDep=saltDep*P.chlorideFraction;
    const isoClDep=number(overrides.isoChlorideDep)??(number(P.isoChlorideEquivalentFactor)!==null?clDep*Number(P.isoChlorideEquivalentFactor):null);
    const previousSurfaceCl=surfaceCl,inputCl=clDep*dt/24,washFraction=rain>0?1-Math.pow(1-P.washEfficiency*(1-Math.exp(-.16*rain)),dt):0,resuspFraction=u>12&&rain===0?1-Math.pow(1-clamp((u-12)*.003,0,.08),dt):0;
    const washed=surfaceCl===null?null:surfaceCl*washFraction,resuspended=surfaceCl===null?null:surfaceCl*resuspFraction;surfaceCl=surfaceCl===null?null:Math.max(0,surfaceCl+inputCl-washed-resuspended);
    const ts=t+.0018*sw-(1-cloud/100)*1.7/(1+.28*u),cond=td===null?null:ts<=td,tow=t>0&&rh>80,fog=td===null?null:rh>=97&&(t-td)<=.6&&u<12,saltDeliq=surfaceCl===null?null:surfaceCl>20&&rh>75;
    const wetState=tow||cond===true||rain>0||saltDeliq===true||fog===true?true:([cond,saltDeliq,fog].includes(null)?null:false),saltWet=surfaceCl===null||wetState===null?null:wetState&&surfaceCl>20;
    const wetStart=wetState===true&&previousWet===false,dryStart=wetState===false&&previousWet===true;previousWet=wetState;

    const so2Conc=so2Mix===null||!Number.isFinite(rho)?null:so2Mix*rho*1e9,physicalSo2Dep=so2Conc===null?null:so2Conc*P.so2DepVelocity*86.4,isoSo2Dep=number(overrides.so2Dep)??isoSo2DepFromConcentration(so2Conc,P.isoSo2ConcentrationFactor);
    const camsBinCount=binSource.slice(0,3).filter(source=>source==='CAMS_RH80_TO_DRY').length;
    const row={time:new Date(ms).toISOString(),dt,valid:true,t,td,rh,rain,p,cloud,sw,u10,u100,wind:u,wd,blh,rho,hs,tp,sal,upwindSeaDist,fetchKm,directionalSpreadKm:number(bin?.directionalSpreadKm),marinePercent:marine?100:0,distanceFactor:dFactor,fetchFactor:fFactor,
      airSalt,ss1:ci[0],ss2:ci[1],ss3:ci[2],spray20:ci[3]+ci[4],saltDep,clDep,isoClDep,previousSurfaceCl,inputCl,washed,resuspended,surfaceCl,ts,cond,tow,fog,wet:wetState,saltWet,wetStart,dryStart,so2Conc,physicalSo2Dep,isoSo2Dep,so2Dep:isoSo2Dep,
      coarsePct:saltDep?100*coarseDep/saltDep:0,dryDep,impactionDep,wetDep,wetDepAvailable,backgroundHeightFactor,sprayHeightFactor,camsAvailable:camsBinCount===3,camsBinCount,flags,rawInputs,effectiveInputs:values};
    if(!sampleRecorded){row.bins=bins;sampleRecorded=true}out.push(row);
  }

  const requestedYears=P.requestedYears||[...new Set(out.map(x=>new Date(x.time).getUTCFullYear()))],historical=P.mode==='historical';
  const expectedHours=historical?requestedYears.reduce((s,y)=>s+(Date.UTC(y+1,0,1)-Date.UTC(y,0,1))/HOUR,0):(P.expectedHours??((times.at(-1)-times[0])/HOUR+nominalStep));
  const isoEvidence=iso9225EvidenceStatus(overrides),s=periodSummary(out,P,expectedHours,isoEvidence.ready),annual=historical?requestedYears.map(year=>{const rows=out.filter(x=>new Date(x.time).getUTCFullYear()===year),summary=periodSummary(rows,P,(Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/HOUR,isoEvidence.ready);return {year,summary}}):[];
  const completeYears=annual.filter(x=>x.summary.validForAnnualEstimate),allYears=historical&&completeYears.length===requestedYears.length;
  s.annualCl=allYears?s.cumulativeCl/requestedYears.length:null;s.annualSalt=allYears?s.cumulativeSalt/requestedYears.length:null;s.annualTowHours=allYears?s.towHours/requestedYears.length:null;
  s.firstYearCorrosion=allYears&&s.exposureZone==='atmospheric'&&annual.every(x=>Number.isFinite(x.summary.isoFirstYearCorrosion))?mean(annual.map(x=>x.summary.isoFirstYearCorrosion)):null;
  s.isoFirstYearCorrosion=s.firstYearCorrosion;s.screeningFirstYearCorrosion=allYears&&s.exposureZone==='atmospheric'&&annual.every(x=>Number.isFinite(x.summary.screeningFirstYearCorrosion))?mean(annual.map(x=>x.summary.screeningFirstYearCorrosion)):null;
  s.corrosionClass=corrosionClass(s.material,s.firstYearCorrosion);s.isoCorrosionClass=s.corrosionClass;s.screeningCorrosionClass=corrosionClass(s.material,s.screeningFirstYearCorrosion);s.iso9224Forecast=iso9224Forecast(s.isoFirstYearCorrosion,s.material,s.designLife);s.isoStandardUncertainty=iso9223Uncertainty(s.material,s.isoFirstYearCorrosion);
  if(!allYears){s.climateMeanCorrosion=null;s.isoTowClass='—'}else s.isoTowClass=isoTowClass(s.annualTowHours);
  s.periodLabel=historical?requestedYears.join(' / ')+' 年（UTC）':out[0].time+' 至 '+out.at(-1).time+'（UTC窗口）';
  s.isoEvidenceStatus=isoEvidence;s.corrosionBasis=historical?'正式ISO 9223结果要求SO₂ ISO 9225年平均Pc或Pd与Cl⁻湿烛Sd均具备实测证据（各不少于365天）、记录编号及核验声明；Pc按Pd=0.8Pc换算，且输入位于Table 3剂量—响应区间；CAMS估算仅作Screening':'Current窗口不输出年度ISO腐蚀率';
  s.initialSurfaceClMgM2=initialSurfaceCl;s.stateContinuity={continuous:stateContinuity,segments,initialSurfaceCl,initializationBasis:number(P.initialSurfaceClMgM2)!==null?'USER_OVERRIDE':'ZERO_ASSUMPTION',rule:'周期起点采用人工输入初始库存；未输入时按0进行工程假设（非现场实测）。连续时间轴不重置；缺测或时间断档后库存未知。'};
  const camsHours=out.filter(x=>x.valid&&x.camsBinCount===3).reduce((a,x)=>a+x.dt,0),partialHours=out.filter(x=>x.valid&&x.camsBinCount>0&&x.camsBinCount<3).reduce((a,x)=>a+x.dt,0);
  s.seaSaltSource=camsHours===s.hours?'CAMS_RH80_TO_DRY+EST_SPRAY':camsHours+partialHours>0?'CAMS_PARTIAL+PROXY_FILL+EST_SPRAY':'EST_PROXY+EST_SPRAY';s.camsHours=camsHours;s.partialCamsHours=partialHours;s.proxySaltHours=s.hours-camsHours;
  s.zoneModelStatus=s.exposureZone==='atmospheric'?(s.isoFirstYearCorrosion===null?'SCREENING_ONLY':'ISO_READY'):'SCREENING';s.distanceToCoastKm=number(gis?.distanceToCoastKm);s.coastBearing=number(gis?.coastBearing);s.elevation=number(gis?.elevation);s.gisConfidence=gis?.provenance?.confidence||null;
  s.experienceCalibration={applied:false,reason:'height_and_corrosion_calibration_disabled_pending_independent_validation',note:'V1.0默认禁用历史高度经验校准与腐蚀残差校准；仅允许在实验性工程模型中经显式审批启用。'};
  s.engineeringFirstYearCorrosion=s.screeningFirstYearCorrosion;s.engineeringCorrosionClass=s.screeningCorrosionClass;

  const quality=Object.keys(FIELD_LABELS).map(key=>{const obj=['hs','tp','salinity'].includes(key)?ocean:['ss1','ss2','ss3','so2'].includes(key)?cams:weather;const q=fieldQuality(qualityValues[key],qualityFlags[key],{key,label:FIELD_LABELS[key],unit:FIELD_UNITS[key],...obj?.fieldMeta?.[key]});const raw=(obj?.[key]||[]).map(v=>valid(v,RANGES[key])),observed=raw.filter((v,i)=>Number.isFinite(v)&&(obj?.flags?.[key]?.[i]||'RAW')==='RAW').length;const reportedSourceCoverage=number(obj?.fieldMeta?.[key]?.sourceCoveragePercent);q.sourceCoveragePercent=reportedSourceCoverage??(time.length?100*observed/time.length:0);q.sourceTemporalResolution=obj?.fieldMeta?.[key]?.sourceTemporalResolution||'hourly';q.effectiveTimeCoveragePercent=number(obj?.fieldMeta?.[key]?.effectiveTimeCoveragePercent);q.source=q.source||obj?.provenance?.source||'无有效数据';q.originalMissingPercent=100-q.sourceCoveragePercent;q.alignment=obj?.audit||null;return q;});
  const derivedQuality=[
    ['airSalt','空气海盐浓度（干盐质量，含Proxy/Local Spray）','μg/m³','CAMS RH80→干盐 / Proxy / Local Spray'],
    ['clDep','工程Cl⁻沉降','mg/(m²·d)','Dry+Impaction+可选量纲闭合Wet；非ISO湿烛等效值'],
    ['isoClDep','ISO等效Cl⁻沉降 Sd','mg/(m²·d)','实测Override或经验证等效系数；默认MISSING'],
    ['isoSo2Dep','ISO等效SO₂沉降 Pd','mg/(m²·d)','Pd≈0.8Pc或实测Override；SO₂缺失不再设1']
  ];
  for(const [key,label,unit,source] of derivedQuality){const values=out.map(r=>r[key]??null),flags=out.map(r=>!r.valid?'MISSING':key==='isoClDep'?(number(overrides.isoChlorideDep)!==null?'OVERRIDE':Number.isFinite(r.isoClDep)?'CALC':'MISSING'):key==='isoSo2Dep'?(number(overrides.so2Dep)!==null?'OVERRIDE':Number.isFinite(r.isoSo2Dep)?'CALC':'MISSING'):'EST');const q=fieldQuality(values,flags,{key,label,unit,source});q.sourceCoveragePercent=100*values.filter(Number.isFinite).length/Math.max(1,values.length);q.originalMissingPercent=100-q.sourceCoveragePercent;quality.push(q)}

  const reasons=[];if(s.coveragePercent<95)reasons.push('关键气象有效覆盖率低于95%');if(!allYears&&historical)reasons.push('所选年度未全部满足有效数据要求');if(s.proxySaltHours>0)reasons.push('CAMS缺失粒径以Proxy逐Bin补齐；未把缺测当零');if(!out.some(r=>Number.isFinite(r.isoSo2Dep)))reasons.push('SO₂缺失：已取消Pd=1固定Fallback，ISO腐蚀率不输出');if(!out.some(r=>Number.isFinite(r.isoClDep)))reasons.push('ISO 9225湿烛等效Sd未验证：工程Cl⁻仅用于screening');if(!isoEvidence.so2PdReady)reasons.push('缺少SO₂ ISO 9225年平均Pc/Pd实测证据（不少于365天及报告编号）；CAMS估算仅作Screening');if(!isoEvidence.chlorideSdReady)reasons.push('缺少Cl⁻ ISO 9225湿烛Sd实测证据（不少于365天及报告编号）；工程Cl⁻仅作Screening');if(!s.isoDoseResponseDomain?.within)reasons.push('Pd/Sd/T/RH超出ISO 9223 Table 3剂量—响应函数推导区间；不输出区间内ISO估算');if(out.some(r=>r.valid&&!Number.isFinite(r.p)))reasons.push('气压缺失时不再使用1013.25 hPa代算SO₂体积浓度；Pd可能保持缺失');if(out.some(r=>r.valid&&!r.wetDepAvailable&&r.rain>0))reasons.push('Wet deposition参数未完成校准：降雨湿沉降未并入总沉降，不再使用量纲不闭合旧公式');if(!stateContinuity)reasons.push('缺测/断档使表面盐库存连续性中断');if(gis?.provenance?.source?.includes('Natural Earth'))reasons.push('GIS仍为浏览器Fallback；复杂河口/港池需GSHHG Direct复核');reasons.push('V1.0默认禁用历史高度经验校准与腐蚀残差校准，必须使用同期独立数据重新验证');
  const inputGrade=s.coveragePercent<95?'D':quality.some(q=>q.estimated>0)||s.proxySaltHours>0?'C':quality.some(q=>q.interpolatedPercent>10)?'B':'A';

  return {summary:s,hourly:out,timeline:out.filter((_,i)=>i%Math.max(1,Math.ceil(out.length/1100))===0),annual,_annual:annual,quality,engineeringModelRegister:ENGINEERING_MODEL_REGISTER.map(item=>({...item,parameters:(item.parameterRefs||[]).map(([key,unit])=>({key,unit,value:P[key]??null}))})),
    qualityAssessment:{inputGrade,isoEvidenceStatus:isoEvidence,rules:{A:'关键气象覆盖≥95%，无工程估算，单变量插值≤10%',B:'关键气象覆盖≥95%，无工程估算，部分变量插值>10%',C:'关键气象覆盖≥95%，存在Proxy/工程估算',D:'关键气象覆盖<95%，不提供年度定量结论'},reasons,modelEvidence:'V1.0科学模型整改后等待同期独立验证；历史校准不自动沿用',confidenceInterval:null,confidenceIntervalReason:'未建立V3.3.0经验证误差分布'},
    project:{latitude:P.latitude,longitude:P.longitude,height:P.height,material:s.material,exposureZone:s.exposureZone,mode:P.mode,designLife:P.designLife,years:historical?requestedYears:[],year:historical&&requestedYears.length===1?requestedYears[0]:null,periodYears:historical?requestedYears.length:null,name:P.projectName||''},
    inputSnapshot:{modelVersion:MODEL_VERSION,cfg:P,overrides:structuredClone(overrides),calibrationVersion:null},inputData:{weather,cams,ocean,gis},calibrationModel:null,
    provenance:{weather:weather.provenance,cams:cams?.provenance||{type:'EST',source:'海盐Proxy'},ocean:ocean?.provenance||{type:'MISSING',source:'海洋数据不可用'},gis:gis?.provenance||{type:'MISSING'},corrosion:{type:s.isoFirstYearCorrosion===null?'MISSING':'CALC',source:'ISO 9223；仅标准等效Pd/Sd完整时输出'},experienceLocal:{type:'DISABLED',applied:false,reason:s.experienceCalibration.reason}},
    formulas:[
      {name:'CAMS RH80质量转干盐',expr:'Cdry=(q80/4.3)×ρ×10⁹×Fheight',type:'ECMWF数据基准换算'},
      {name:'CAMS粒径RH归一化',expr:'d(RH)=(d80/1.99)×[1.99×GF(RH)/GF(80%)]；CAMS与Proxy共用同一基准',type:'ECMWF RH80粒径基准'},
      {name:'铝材料单位转换',expr:'r_mass=ρ_Al×r_penetration；ρ以g/cm³、r以μm/a时，结果为g/(m²·a)',type:'ISO 9223 Table 2分级单位转换'},
      {name:'颗粒终端沉降',expr:'Re_p=ρ_air v_t d_p/μ；按Re_p迭代修正阻力系数，不设置任意沉降速度上限',type:'Schiller–Naumann球形颗粒近似；形状效应待验证'},
      {name:'ISO 9224长期腐蚀',expr:'D(t)=r_corr t^b (t≤20 a)；t>20 a按ISO 9224式(3)线性延伸',type:'ISO 9224:2012'},
      {name:'Proxy',expr:'C=K×FU×FHs×FS×Fdistance×Ffetch×Fheight；Fetch仅作用一次',type:'平台工程模型'},
      {name:'湿沉降',expr:'M=C×Heff×[1-exp(-ΛΔt)]；参数未校准时不并入总沉降',type:'量纲闭合研究模型'},
      {name:'SO₂ ISO输入',expr:'Pd=0.8Pc（或实测Override）；缺失时Pd=null',type:'ISO等效接口'},
      {name:'Cl⁻双通道',expr:'JCl,equipment≠Sd,ISO；Sd仅来自实测Override或经验证转换',type:'ISO 9225接口'},
      {name:'ISO 9223',expr:'r=f(Pd,Sd,RH,T)，标准等效输入不足时不输出正式ISO腐蚀率',type:'标准公式'}
    ],references:REFERENCES};
}
