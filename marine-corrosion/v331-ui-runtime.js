import './v330-ui-patch.js';
import {DEFAULTS,doseResponse,corrosionClass,toTable2CorrosionRate} from './model-v330.js';
import {APP_VERSION,INPUT_STORAGE_KEY,APPLIED_HASH_KEY,normalizeV331Inputs,validateV331Inputs,deriveManagedOverrides,deriveManagedModelParams,stableInputHash,inputReadiness} from './input-policy-v331.js';

const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const readJson=(key,def={})=>{try{return JSON.parse(localStorage.getItem(key)||'null')??def}catch{return def}};
const n=v=>{if(v===null||v===undefined||String(v).trim()===''||String(v).trim()==='—')return null;const x=Number(String(v).replace(/,/g,''));return Number.isFinite(x)?x:null};

function seedInputs(){
  const saved=readJson(INPUT_STORAGE_KEY,null)||readJson('marineV331Inputs',null);
  if(saved)return normalizeV331Inputs(saved);
  const o=readJson('marineOverrides',{}),p=readJson('marineModelParams',{});
  return normalizeV331Inputs({
    so2Mode:Number.isFinite(Number(o.so2Dep))?'pd':'auto',
    so2Pd:o.so2Dep??null,
    isoSd:o.isoChlorideDep??null,
    wetEnabled:Number.isFinite(Number(p.wetScavengingRatePerMm))&&Number.isFinite(Number(p.wetScavengingHeightM)),
    wetRatePerMm:p.wetScavengingRatePerMm??null,
    wetHeightM:p.wetScavengingHeightM??null,
    initialSurfaceClMgM2:p.initialSurfaceClMgM2??null
  });
}

function patchVersion(){
  const displayVersion='V1.0.0';
  document.title=document.title.replace(/V3\.\d+\.\d+/g,displayVersion);
  $$('.brand-title').forEach(el=>{el.textContent=el.textContent.replace(/V3\.\d+\.\d+/g,displayVersion)});
  try{const u=new URL(location.href);if(u.searchParams.get('v')!==APP_VERSION){u.searchParams.set('v',APP_VERSION);history.replaceState({},'',u.pathname+'?'+u.searchParams.toString()+u.hash)}}catch{}
}

function ensureStyle(){
  if($('#v331Style'))return;
  const s=document.createElement('style');s.id='v331Style';s.textContent=`
  .v331-input-panel{margin:12px 0;border:1px solid #cbd8e6;background:#fff}.v331-head{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e4ebf2}.v331-head h2{margin:0 0 4px;font-size:16px;color:#123d66}.v331-head p{margin:0;color:#617286;font-size:12px}.v331-levels{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:12px 16px;background:#f8fbfe}.v331-level{border:1px solid #d9e3ed;background:#fff;padding:9px 10px}.v331-level b{display:block;color:#29425f;font-size:12px}.v331-level small{color:#748396;font-size:10px}.v331-level.ready{border-color:#97cbb8;background:#f1faf6}.v331-level.warn{border-color:#e4c48b;background:#fff9ee}.v331-level.formal{border-color:#8fb4db;background:#f1f7fd}.v331-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:14px 16px}.v331-field{display:flex;flex-direction:column;gap:5px}.v331-field label,.v331-field>span{font-size:11px;color:#52667d;font-weight:700}.v331-field input,.v331-field select{min-width:0}.v331-field em{font-style:normal;font-size:10px;color:#8492a4}.v331-wide{grid-column:span 2}.v331-advanced{grid-column:1/-1;border-top:1px dashed #d7e0e9;padding-top:10px}.v331-advanced summary{cursor:pointer;font-size:12px;font-weight:800;color:#315c86}.v331-advanced-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:10px}.v331-check{display:flex;align-items:center;gap:7px;font-size:11px;color:#42566d}.v331-status{padding:0 16px 14px;font-size:11px;color:#607287}.v331-error{color:#a32323!important}.v331-screen-card{border-left:4px solid #e5a43a!important}.v331-mini-action{border:0;background:transparent;color:#315c86;text-decoration:underline;cursor:pointer;font-size:11px}.v331-hidden{display:none!important}@media(max-width:900px){.v331-grid,.v331-advanced-grid{grid-template-columns:1fr 1fr}.v331-levels{grid-template-columns:1fr}.v331-wide{grid-column:span 2}}@media(max-width:560px){.v331-grid,.v331-advanced-grid{grid-template-columns:1fr}.v331-wide{grid-column:span 1}}
  `;document.head.append(s);
}

function cardHtml(x){return `<section id="v331InputPanel" class="panel v331-input-panel" aria-label="V1.0 数据补齐与ISO证据">
<div class="v331-head"><div><h2>V1.0 数据补齐与ISO证据核验</h2><p>先完成L1环境筛查；SO₂与工程Cl⁻可用于L2相对筛查；正式L3仅接受SO₂ ISO 9225年平均Pc/Pd及Cl⁻湿烛Sd的ISO 9225实测证据。</p></div><span class="tag calc">SCIENCE GATE</span></div>
<div class="v331-levels"><div id="v331L1" class="v331-level ready"><b>L1 环境Screening</b><small>气象 / 海盐 / Cl⁻ / 湿润 / GIS</small></div><div id="v331L2" class="v331-level warn"><b>L2 腐蚀Screening</b><small>SO₂ Pc/Pd + 工程Cl⁻，非正式ISO</small></div><div id="v331L3" class="v331-level"><b>L3 正式ISO 9223</b><small>Pc/Pd年平均实测 + 湿烛Sd</small></div></div>
<div class="v331-grid">
<div class="v331-field v331-wide"><span>SO₂输入方式</span><select id="v331So2Mode"><option value="auto">自动：Historical=CAMS EAC4月平均；Current=CAMS Forecast</option><option value="pc">人工输入空气浓度 Pc（ISO 9225年平均实测可用于L3）</option><option value="pd">人工输入ISO Pd（正式L3候选）</option></select><em>Pc→Pd = 0.8×Pc为ISO 9223近似换算；ISO 9225年平均Pc实测且有记录时可用于L3，CAMS估算仅用于L2。</em></div>
<div id="v331PcField" class="v331-field"><label>SO₂ Pc</label><input id="v331So2Pc" type="number" min="0" max="2000" step="0.01" value="${x.so2Pc??''}" placeholder="例如 12.6"><em>μg/m³</em></div>
<div id="v331PdField" class="v331-field"><label>SO₂ Pd</label><input id="v331So2Pd" type="number" min="0" max="1000" step="0.01" value="${x.so2Pd??''}" placeholder="直接沉降率"><em>mg/(m²·d)</em></div>
<div class="v331-field"><label>Cl⁻湿烛等效Sd</label><input id="v331IsoSd" type="number" min="0" max="5000" step="0.01" value="${x.isoSd??''}" placeholder="无实测可留空"><em>mg/(m²·d)</em></div>
<div class="v331-field"><span>操作</span><em>输入后点击“计算”；系统保存快照并重新计算。</em><button id="v331Clear" class="v331-mini-action" type="button">清除本页人工补齐</button></div>
<details class="v331-advanced" open><summary>ISO 9225实测证据（正式L3准入）</summary><div class="v331-advanced-grid">
<div class="v331-field"><label>SO₂检测方法</label><select id="v331So2EvidenceMethod"><option value="">未提供</option><option value="ISO9225_PD" ${x.so2EvidenceMethod==='ISO9225_PD'?'selected':''}>ISO 9225直接Pd沉降实测</option><option value="ISO9225_PC" ${x.so2EvidenceMethod==='ISO9225_PC'?'selected':''}>ISO 9225 Pc浓度实测（年平均可用于L3）</option><option value="OTHER_DOCUMENTED" ${x.so2EvidenceMethod==='OTHER_DOCUMENTED'?'selected':''}>其他方法（仅留档）</option></select></div>
<div class="v331-field"><label>SO₂统计起始日期</label><input id="v331So2PeriodStart" type="date" value="${x.so2PeriodStart}"></div>
<div class="v331-field"><label>SO₂统计结束日期</label><input id="v331So2PeriodEnd" type="date" value="${x.so2PeriodEnd}"></div>
<div class="v331-field"><label>SO₂报告编号 / 数据ID</label><input id="v331So2EvidenceRef" type="text" value="${x.so2EvidenceRef}" placeholder="检测报告编号"></div>
<label class="v331-check"><input id="v331So2EvidenceVerified" type="checkbox" ${x.so2EvidenceVerified?'checked':''}>已核对SO₂原始报告、方法及单位</label>
<div class="v331-field"><label>Cl⁻检测方法</label><select id="v331SdEvidenceMethod"><option value="">未提供</option><option value="ISO9225_WET_CANDLE" ${x.sdEvidenceMethod==='ISO9225_WET_CANDLE'?'selected':''}>ISO 9225湿烛法</option><option value="OTHER_DOCUMENTED" ${x.sdEvidenceMethod==='OTHER_DOCUMENTED'?'selected':''}>其他方法（仅留档）</option></select></div>
<div class="v331-field"><label>Cl⁻统计起始日期</label><input id="v331SdPeriodStart" type="date" value="${x.sdPeriodStart}"></div>
<div class="v331-field"><label>Cl⁻统计结束日期</label><input id="v331SdPeriodEnd" type="date" value="${x.sdPeriodEnd}"></div>
<div class="v331-field"><label>Cl⁻报告编号 / 数据ID</label><input id="v331SdEvidenceRef" type="text" value="${x.sdEvidenceRef}" placeholder="检测报告编号"></div>
<label class="v331-check"><input id="v331SdEvidenceVerified" type="checkbox" ${x.sdEvidenceVerified?'checked':''}>已核对Cl⁻原始报告、湿烛方法及单位</label>
<div class="v331-field v331-wide"><em>SO₂ ISO 9225年平均Pc/Pd和Cl⁻湿烛Sd的统计期间均须不少于365天，并填写报告编号。勾选仅表示用户已核对原始记录，不代表平台独立鉴定报告真伪。</em></div>
</div></details>
<details class="v331-advanced"><summary>高级输入：复杂海岸GIS / Wet deposition</summary><div class="v331-advanced-grid">
<label class="v331-check"><input id="v331GisEnabled" type="checkbox" ${x.gisEnabled?'checked':''}>启用固定GIS人工覆盖（仅Screening）</label>
<div class="v331-field"><label>最近距海</label><input id="v331GisCoast" type="number" min="0" max="2000" step="0.1" value="${x.gisDistanceToCoastKm??''}"><em>km</em></div>
<div class="v331-field"><label>上风向海距</label><input id="v331GisSea" type="number" min="0" max="2000" step="0.1" value="${x.gisUpwindSeaDistanceKm??''}"><em>km</em></div>
<div class="v331-field"><label>有效Fetch</label><input id="v331GisFetch" type="number" min="0" max="2000" step="0.1" value="${x.gisFetchKm??''}"><em>km</em></div>
<label class="v331-check"><input id="v331WetEnabled" type="checkbox" ${x.wetEnabled?'checked':''}>启用Wet deposition高级模型</label>
<div class="v331-field"><label>清除系数 λr</label><input id="v331WetRate" type="number" min="0.00000001" max="100" step="any" value="${x.wetRatePerMm??''}"><em>mm⁻¹</em></div>
<div class="v331-field"><label>有效气柱 Heff</label><input id="v331WetHeight" type="number" min="0.1" max="10000" step="0.1" value="${x.wetHeightM??''}"><em>m</em></div>
<div class="v331-field"><label>初始表面Cl⁻库存</label><input id="v331InitialSurfaceCl" type="number" min="0" max="100000" step="0.1" value="${x.initialSurfaceClMgM2??''}"><em>mg/m²；留空按0假设，非现场实测</em></div>
<div class="v331-field"><span>边界</span><em>GIS固定覆盖不能替代GSHHG Direct；Wet参数未经标定时保持关闭。</em></div>
</div></details></div><div id="v331AutoSo2Note" class="v331-status">SO₂自动数据：Historical使用CAMS EAC4月平均，Current使用CAMS Forecast。月平均扩展到小时仅为时间轴对齐，不代表逐小时实测。</div><div id="v331Status" class="v331-status">当前：L1环境Screening始终可用。</div></section>`}

function readForm(){return normalizeV331Inputs({
  so2Mode:$('#v331So2Mode')?.value,so2Pc:$('#v331So2Pc')?.value,so2Pd:$('#v331So2Pd')?.value,isoSd:$('#v331IsoSd')?.value,
  so2EvidenceMethod:$('#v331So2EvidenceMethod')?.value,so2PeriodStart:$('#v331So2PeriodStart')?.value,so2PeriodEnd:$('#v331So2PeriodEnd')?.value,so2EvidenceRef:$('#v331So2EvidenceRef')?.value,so2EvidenceVerified:$('#v331So2EvidenceVerified')?.checked,
  sdEvidenceMethod:$('#v331SdEvidenceMethod')?.value,sdPeriodStart:$('#v331SdPeriodStart')?.value,sdPeriodEnd:$('#v331SdPeriodEnd')?.value,sdEvidenceRef:$('#v331SdEvidenceRef')?.value,sdEvidenceVerified:$('#v331SdEvidenceVerified')?.checked,
  gisEnabled:$('#v331GisEnabled')?.checked,gisDistanceToCoastKm:$('#v331GisCoast')?.value,gisUpwindSeaDistanceKm:$('#v331GisSea')?.value,gisFetchKm:$('#v331GisFetch')?.value,
  wetEnabled:$('#v331WetEnabled')?.checked,wetRatePerMm:$('#v331WetRate')?.value,wetHeightM:$('#v331WetHeight')?.value,initialSurfaceClMgM2:$('#v331InitialSurfaceCl')?.value
})}
function toggleFields(){const m=$('#v331So2Mode')?.value;$('#v331PcField')?.classList.toggle('v331-hidden',m!=='pc');$('#v331PdField')?.classList.toggle('v331-hidden',m!=='pd')}
function setText(el,text){if(el&&el.textContent!==text)el.textContent=text}
function setStatus(text,error=false){const el=$('#v331Status');if(!el)return;setText(el,text);el.classList.toggle('v331-error',error)}

function persistRuntime(x){
  const oldO=readJson('marineOverrides',{}),oldP=readJson('marineModelParams',{}),nextO=deriveManagedOverrides(x,oldO),nextP=deriveManagedModelParams(x,oldP);
  localStorage.setItem(INPUT_STORAGE_KEY,JSON.stringify(x));localStorage.setItem('marineOverrides',JSON.stringify(nextO));localStorage.setItem('marineModelParams',JSON.stringify(nextP));localStorage.setItem(APPLIED_HASH_KEY,stableInputHash(x));
  const audit=readJson('marineAudit',[]);audit.unshift({time:new Date().toISOString(),type:'V1_INPUT_APPLY',before:{overrides:oldO,model:oldP},after:{overrides:nextO,model:nextP,v331Inputs:x},reason:'V1.0数据补齐与ISO 9225证据核验'});localStorage.setItem('marineAudit',JSON.stringify(audit.slice(0,100)));
}
function clearManaged(){const o=readJson('marineOverrides',{}),p=readJson('marineModelParams',{});delete o.so2Dep;delete o.isoChlorideDep;delete o.so2DepEvidence;delete o.isoChlorideEvidence;delete p.wetScavengingRatePerMm;delete p.wetScavengingHeightM;delete p.initialSurfaceClMgM2;localStorage.setItem('marineOverrides',JSON.stringify(o));localStorage.setItem('marineModelParams',JSON.stringify(p));localStorage.removeItem(INPUT_STORAGE_KEY);localStorage.removeItem(APPLIED_HASH_KEY);localStorage.removeItem('marineV331Inputs');localStorage.removeItem('marineV331AppliedHash');location.reload()}

function bindCard(){
  if($('#v331InputPanel')?.dataset.bound==='1')return;$('#v331InputPanel').dataset.bound='1';
  $('#v331So2Mode')?.addEventListener('change',()=>{toggleFields();updateLevelDisplay()});
  $$('#v331InputPanel input,#v331InputPanel select').forEach(el=>el.addEventListener('input',updateLevelDisplay));
  $('#v331Clear')?.addEventListener('click',clearManaged);
  const run=$('#runBtn');if(run&&!run.dataset.v331Bound){run.dataset.v331Bound='1';run.addEventListener('click',e=>{
    const {inputs,errors}=validateV331Inputs(readForm());if(errors.length){e.preventDefault();e.stopImmediatePropagation();setStatus(errors.join('；'),true);return}
    const hash=stableInputHash(inputs),applied=localStorage.getItem(APPLIED_HASH_KEY);if(hash!==applied){e.preventDefault();e.stopImmediatePropagation();persistRuntime(inputs);sessionStorage.setItem('marineV331AutoRun','1');location.reload()}
  },true)}
}
function injectCard(){if($('#v331InputPanel'))return;const anchor=$('.project-strip');if(!anchor)return;ensureStyle();const wrap=document.createElement('div');const x=seedInputs();wrap.innerHTML=cardHtml(x);anchor.after(wrap.firstElementChild);$('#v331So2Mode').value=x.so2Mode;toggleFields();bindCard()}

function metricNumber(label){for(const row of $$('.metric-row'))if(row.querySelector('.metric-name strong')?.textContent.trim()===label)return n(row.querySelector('.metric-val')?.textContent);return null}
function statNumber(container,label){for(const card of $$(`${container} .stat-card`))if(card.querySelector('span')?.textContent.trim()===label)return n(card.querySelector('b')?.textContent);return null}
function currentFormalClass(){const t=$('#isoClass')?.textContent.trim()||'';return /^(C1|C2|C3|C4|C5|CX)$/.test(t)?t:null}
function manualPd(form){return form.so2Mode==='pc'&&Number.isFinite(form.so2Pc)?form.so2Pc*(DEFAULTS.isoSo2ConcentrationFactor??.8):form.so2Mode==='pd'&&Number.isFinite(form.so2Pd)?form.so2Pd:null}

function updateLevelDisplay(){
  if(!$('#v331InputPanel'))return;
  const form=readForm(),applied=stableInputHash(form)===localStorage.getItem(APPLIED_HASH_KEY),readiness=inputReadiness(form),pdDom=metricNumber('SO₂沉降'),cl=metricNumber('Cl⁻沉降率'),t=statNumber('#dataStats','周期平均气温'),rh=statNumber('#dataStats','周期平均湿度'),material=$('#material')?.value||'carbon_steel';
  const pd=Number.isFinite(pdDom)?pdDom:manualPd(form),formal=applied&&readiness.formalIsoManualReady?currentFormalClass():null;
  $('#v331L1')?.classList.add('ready');$('#v331L2')?.classList.toggle('ready',Number.isFinite(pd));$('#v331L2')?.classList.toggle('warn',!Number.isFinite(pd));$('#v331L3')?.classList.toggle('formal',!!formal);
  if(formal){setText($('#isoLabel'),'FORMAL ISO 9223');setStatus('L3正式ISO输入门控通过：SO₂ ISO 9225年平均Pc/Pd和Cl⁻湿烛Sd均提供实测方法、至少365天统计期间及原始报告编号；仍需核对计算域与数据质量。');return}
  if(!applied&&(manualPd(form)!==null||form.isoSd!==null||form.so2EvidenceRef||form.sdEvidenceRef)){setText($('#isoLabel'),'INPUTS NOT APPLIED');$('#v331ScreenResult')?.remove();setStatus('补齐输入已修改；点击“计算”后保存输入快照并重新计算。');return}
  if([pd,cl,t,rh].every(Number.isFinite)){
    const penetration=doseResponse(material,pd,cl,rh,t),rate=toTable2CorrosionRate(material,penetration),cls=corrosionClass(material,rate);setText($('#isoClass'),cls+'*');setText($('#isoLabel'),'ENGINEERING SCREENING');
    let box=$('#v331ScreenResult');if(!box&&$('#riskMetrics')){box=document.createElement('div');box.id='v331ScreenResult';box.className='stat-card v331-screen-card';$('#riskMetrics').prepend(box)}
    if(box){const html=`<span>工程Screening腐蚀率</span><b>${rate.toFixed(2)}</b><em>${material==='aluminium'?'g/(m²·a)':'μm/a'} · ${cls}*</em><div class="risk-med">非正式ISO</div>`;if(box.innerHTML!==html)box.innerHTML=html}
    const missing=[];if(!readiness.so2EvidenceReady)missing.push('SO₂ ISO 9225 Pc/Pd年平均实测证据');if(!readiness.sdEvidenceReady)missing.push('Cl⁻湿烛Sd实测证据');
    setStatus(`L2工程腐蚀Screening可用：Pd=${pd.toFixed(2)}，工程Cl⁻=${cl.toFixed(3)}。当前结果仅为相对筛查；L3尚未开放：${missing.join('、')}。`);return
  }
  $('#v331ScreenResult')?.remove();setText($('#isoClass'),'L1');setText($('#isoLabel'),'ENVIRONMENT SCREENING');setStatus('L1环境Screening可用。可补充SO₂ Pc/Pd进行L2工程腐蚀筛查；正式L3需SO₂ ISO 9225年平均Pc/Pd和Cl⁻湿烛Sd实测证据。')
}

function refresh(){patchVersion();injectCard();bindCard();updateLevelDisplay()}
function init(){ensureStyle();refresh();document.addEventListener('click',()=>setTimeout(refresh,0),true);window.setInterval(refresh,750);if(sessionStorage.getItem('marineV331AutoRun')==='1'){sessionStorage.removeItem('marineV331AutoRun');setTimeout(()=>$('#runBtn')?.click(),500)}}
if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init()}
