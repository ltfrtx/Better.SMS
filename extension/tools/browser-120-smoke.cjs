/* Real Chromium, isolated profiles, fictional data; no school requests escape. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const target=path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname,'..'));
const baseline=process.env.BETTERSMS_BASELINE ? path.resolve(process.env.BETTERSMS_BASELINE) : null;
const fixtures=require(path.join(target,'tests/fixtures/calendar-synthetic.js'));
const work=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-120-browser-'));
const keep=process.env.KEEP_TEST_TMP==='1';
const completedId='12/12/2026_CSD_Fictional old cache_DEMO';
const oldCache={subject:'CSD',content:'Fictional old cache',date:'12/12/2026',dateISO:'2026-12-12',time:'25 分鐘',teacher:'DEMO'};
const settings={dateFilter:'ALL',fromDate:'2026-12-01',mathGroup:'Gp6',x1:'HIST',x2:'BIO',x3:'ICT',viewMode:'tabs',activeTab:'homework',theme:'light',futureFlag:'fictional-retained'};
function records(from){return `<!doctype html><html><body><section class="student-record-content">
<form class="student-homework-record-filter"><input name="date" value="${from}"></form>
<h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
<tbody><tr><td>12/12/2026</td><td>1</td><td>CSD</td><td>Fictional CSD homework M2 X1</td><td>30 分鐘</td><td>DEMO</td></tr></tbody></table></div>
<h2 class="student-table-title">提醒</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
<tbody><tr><td>13/12/2026</td><td>2</td><td>CSD</td><td>Fictional CSD reminder X3</td><td>0 分鐘</td><td>DEMO</td></tr></tbody></table></div></section></body></html>`;}
function copy(from,to){fs.cpSync(from,to,{recursive:true,force:true,filter:p=>!['node_modules','.git','coverage','dist','build'].includes(path.basename(p))});}
function deferred(){let release;const promise=new Promise(resolve=>{release=resolve});return {promise,release};}
let gate=null,mode='ok',calls=[];
async function launch(ext,profile){
 const context=await chromium.launchPersistentContext(profile,{headless:false,viewport:{width:800,height:600},locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
  args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(['chrome-extension:','data:','about:'].includes(url.protocol))return route.continue();
  if(url.hostname!=='sms.twghlkss.edu.hk')return route.abort();
  calls.push(url.pathname);
  const use=gate;if(use)await use.promise;
  if(mode==='fail')return route.fulfill({status:500,contentType:'text/plain',body:'fictional server failure'});
  if(url.pathname==='/student/records.php')return route.fulfill({status:200,contentType:'text/html',body:records(url.searchParams.get('date'))});
  if(url.pathname==='/student/detention-calendar.php')return route.fulfill({status:200,contentType:'text/html',body:fixtures.detention(url.searchParams.get('month'))});
  if(url.pathname==='/student/exam-calendar.php')return route.fulfill({status:200,contentType:'text/html',body:fixtures.quiz(url.searchParams.get('month'),{events:[{day:14,subject:'CSD',title:'Fictional CSD quiz M1',category:'Quiz · X2',author:'Added by DEMO'}]})});
  return route.fulfill({status:401,contentType:'application/json',body:'{}'});
 });
 await context.addInitScript(()=>{if(location.protocol!=='chrome-extension:')return;const Real=Date,fixed=new Real('2026-12-10T04:00:00Z').getTime();
  window.Date=class extends Real{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
 return {context,worker,id:new URL(worker.url()).host};
}
async function seed(worker,values){await worker.evaluate(async data=>{
 for(let n=0;n<150;n++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,20));}
 await chrome.storage.local.set(data);
},values);}
async function pageFor(inst){const p=await inst.context.newPage();await p.goto(`chrome-extension://${inst.id}/popup.html`);return p;}
async function visible(p,selector){await p.locator(selector).waitFor({state:'visible',timeout:12000});}
async function hidden(p,selector){await p.locator(selector).waitFor({state:'hidden',timeout:12000});}
async function waitSynced(p,source='SMS'){await p.waitForFunction(s=>document.querySelector('#sync-status').classList.contains('synced')&&document.querySelector('#sync-status').textContent.includes(s),source,{timeout:15000});}
async function viewportCover(p,selector){const r=await p.locator(selector).boundingBox();const v=p.viewportSize();assert.ok(r);for(const [a,b] of [[r.x,0],[r.y,0],[r.width,v.width],[r.height,v.height]])assert.ok(Math.abs(a-b)<=2,`${selector} ${JSON.stringify(r)} versus ${JSON.stringify(v)}`);}
(async()=>{
 let inst=null;
 try{
  const ext=path.join(work,'fresh-extension'),profile=path.join(work,'fresh-profile');copy(target,ext);
  inst=await launch(ext,profile);await seed(inst.worker,{savedState:settings,recordsSchemaVersion:2,homeworkList:[oldCache],reminderList:[],sourceStartDate:'2026-12-01',isSynced:true,completedHomeworkMap:{[completedId]:true}});
  calls=[];const page=await pageFor(inst);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await visible(page,'#tutorial-layer');assert.equal(await page.locator('#sync-setup').isVisible(),false);
  assert.equal(calls.length,0);assert.equal(await page.locator('#hw-list').innerText().then(t=>t.includes('Fictional old cache')),false);
  assert.equal(await page.locator('.tutorial-brand-mark svg').count(),1);
  for(let n=0;n<5;n++)await page.locator('#tutorial-next').click();
  assert.match(await page.locator('#tutorial-progress').innerText(),/第 6 步/);
  assert.equal(calls.length,0);await page.locator('#tutorial-next').click();await visible(page,'#sync-setup');
  await viewportCover(page,'#sync-setup');assert.equal(calls.length,0);
  assert.equal(await page.locator('#hw-list .hw-card').count(),0);
  assert.equal(await page.locator('.header').evaluate(e=>e.hasAttribute('inert')),true);
  await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'SUMMARY');
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('name')),'sync-setup-choice');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#sync-setup').isVisible(),true);
  await page.screenshot({path:path.join(work,'first-run.png')});
  gate=deferred();await page.locator('input[name="sync-setup-choice"][value="html"]').check();await page.locator('#sync-setup-confirm').click();
  await visible(page,'#sync-loading');await visible(page,'#hw-list .hw-card');
  assert.match(await page.locator('#hw-list').innerText(),/Fictional old cache/);
  assert.equal(await page.locator('#hw-list input.hw-checkbox').isChecked(),true);
  const arc=page.locator('.spinner-arc');assert.equal(await arc.evaluate(e=>getComputedStyle(e).borderRightColor),'rgb(2, 132, 199)');
  assert.notEqual(await arc.evaluate(e=>getComputedStyle(e).animationName),'none');
  gate.release();gate=null;await waitSynced(page);await hidden(page,'#sync-loading');
  assert.match(await page.locator('#hw-list').innerText(),/Fictional CSD homework/);
  assert.match(await page.locator('#reminder-list').textContent(),/Fictional CSD reminder/);
  assert.doesNotMatch(await page.locator('#sync-message').textContent(),/未列於選科表/);
  // In an actual browser, require the canvas-generated lens map, not JSDOM's
  // intentionally unimplemented canvas fallback, and verify navigation moves it.
  await page.waitForFunction(()=>document.querySelector('#liquid-glass-indicator').dataset.lens==='ready' &&
    (document.querySelector('#liquid-glass-map').getAttribute('href')||'').startsWith('data:image/png'));
  const oldPill=await page.locator('#liquid-glass-indicator').evaluate(e=>e.getBoundingClientRect().x);
  await page.locator('#tab-analysis').click();await page.waitForTimeout(600);
  const movedPill=await page.locator('#liquid-glass-indicator').evaluate(e=>e.getBoundingClientRect().x);
  assert.ok(Math.abs(movedPill-oldPill)>30,'the actual liquid glass lens moved to the analysis tab');
  assert.match(await page.locator('#analysis-content').innerText(),/30 分鐘/);
  assert.match(await page.locator('#analysis-content').innerText(),/Fictional CSD homework/);
  await page.locator('#tab-homework').click();
  await page.locator('#settings-button').click();await visible(page,'#settings-panel');await page.waitForTimeout(400);
  await viewportCover(page,'#settings-panel');assert.equal(await page.locator('#motion-style').inputValue(),'glass');
  assert.equal(await page.locator('.header').evaluate(e=>e.hasAttribute('inert')),true);
  assert.ok(await page.locator('#settings-panel').evaluate(e=>e.scrollHeight>e.clientHeight));
  await page.screenshot({path:path.join(work,'settings.png')});
  await page.locator('#tutorial-replay').click();await visible(page,'#tutorial-layer');
  assert.equal(await page.locator('#settings-panel').isVisible(),false);
  await page.locator('#tutorial-skip').click();await hidden(page,'#tutorial-layer');
  assert.equal(await page.locator('#sync-setup').isVisible(),false);
  assert.equal(await page.locator('#settings-button').evaluate(e=>e.hasAttribute('inert')),false);
  const before=await page.evaluate(()=>chrome.storage.local.get(['homeworkList','reminderList','completedHomeworkMap']));
  mode='fail';gate=deferred();await page.locator('#refresh').click();await visible(page,'#sync-loading');
  assert.match(await page.locator('#hw-list').innerText(),/Fictional CSD homework/);
  gate.release();gate=null;await hidden(page,'#sync-loading');await page.waitForFunction(()=>document.querySelector('#sync-status').classList.contains('error'));
  const after=await page.evaluate(()=>chrome.storage.local.get(['homeworkList','reminderList','completedHomeworkMap']));
  assert.deepEqual(after,before,'failed refresh preserves old records and completion');
  await page.locator('#settings-button').click();await visible(page,'#settings-view-warnings');
  await page.locator('#settings-view-warnings').click();await hidden(page,'#settings-panel');await visible(page,'#sync-details');
  await page.locator('#sync-info-button').click();
  mode='ok';gate=deferred();await page.locator('#refresh').click();await visible(page,'#sync-loading');gate.release();gate=null;await waitSynced(page);await hidden(page,'#sync-loading');
  // The arc remains visible but static when motion is off; the sheet opens instantly.
  await page.locator('#settings-button').click();await visible(page,'#settings-panel');
  await page.evaluate(()=>{const s=document.querySelector('#motion-style');s.value='off';s.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#settings-close').click();await hidden(page,'#settings-panel');
  gate=deferred();await page.locator('#refresh').click();await visible(page,'#sync-loading');
  assert.equal(await arc.evaluate(e=>getComputedStyle(e).animationName),'none');gate.release();gate=null;await waitSynced(page);await hidden(page,'#sync-loading');
  await page.locator('#settings-button').click();await visible(page,'#settings-panel');
  await page.evaluate(()=>{const s=document.querySelector('#motion-style');s.value='glass';s.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#settings-close').click();await hidden(page,'#settings-panel');
  await page.emulateMedia({reducedMotion:'reduce'});gate=deferred();await page.locator('#refresh').click();await visible(page,'#sync-loading');
  assert.equal(await arc.evaluate(e=>getComputedStyle(e).animationName),'none');gate.release();gate=null;await waitSynced(page);await hidden(page,'#sync-loading');
  await page.emulateMedia({reducedMotion:'no-preference'});
  gate=deferred();await page.locator('#tab-calendar').click();await visible(page,'#sync-loading');gate.release();gate=null;await hidden(page,'#sync-loading');
  gate=deferred();await page.locator('#calendar-quiz').click();await visible(page,'#sync-loading');gate.release();gate=null;await hidden(page,'#sync-loading');
  assert.match(await page.locator('.calendar-agenda').innerText(),/Fictional CSD quiz/);
  assert.doesNotMatch(await page.locator('#sync-message').textContent(),/未列於選科表/);
  await page.setViewportSize({width:360,height:300});await page.waitForTimeout(250);
  await page.locator('#settings-button').click();await visible(page,'#settings-panel');await page.waitForTimeout(400);await viewportCover(page,'#settings-panel');
  assert.ok(await page.locator('#settings-panel').evaluate(e=>e.scrollHeight>e.clientHeight));
  assert.ok(await page.locator('#settings-close').isVisible());
  await page.screenshot({path:path.join(work,'settings-small.png')});
  await page.locator('#settings-close').click();await hidden(page,'#settings-panel');
  assert.deepEqual(errors,[]);await inst.context.close();inst=null;
  console.log('PASS fresh tutorial → mandatory full-screen choice → blue spinner → CSD homework/reminder/analysis/quiz; retained cache, failed/successful refresh, calendar loading, replay and responsive settings.');

  if (!baseline) { console.log('SKIP same-ID upgrade: set BETTERSMS_BASELINE to an extracted 1.19.4 folder.'); return; }
  if (!fs.existsSync(path.join(baseline,'manifest.json'))) throw new Error('BETTERSMS_BASELINE must contain manifest.json');
  const upExt=path.join(work,'upgrade-extension'),upProfile=path.join(work,'upgrade-profile');copy(baseline,upExt);
  const retained={...settings,motionStyle:'fade',motionSpeed:'slow',lowPerformance:true,theme:'dark'};
  inst=await launch(upExt,upProfile);const id=inst.id;
  await seed(inst.worker,{betterSmsTutorialV1:'done',betterSmsSyncPreference119:'html',betterSmsApiToken119:'FAKE_UPGRADE_KEY',savedState:retained,
    recordsSchemaVersion:2,homeworkList:[oldCache],reminderList:[],sourceStartDate:'2026-12-01',completedHomeworkMap:{[completedId]:true},isSynced:true});
  let p=await pageFor(inst);await waitSynced(p);await inst.context.close();inst=null;
  copy(target,upExt);inst=await launch(upExt,upProfile);assert.equal(inst.id,id,'extension ID changed');
  p=await pageFor(inst);await waitSynced(p);assert.equal(await p.locator('#sync-setup').isVisible(),false);
  assert.equal(await p.locator('#tutorial-layer').isVisible(),false);
  const persisted=await p.evaluate(()=>chrome.storage.local.get(['savedState','completedHomeworkMap','betterSmsApiToken119','betterSmsSyncPreference119']));
  assert.equal(persisted.betterSmsSyncPreference119,'html');assert.equal(persisted.betterSmsApiToken119,'FAKE_UPGRADE_KEY');
  assert.equal(persisted.completedHomeworkMap[completedId],true);
  for(const [k,v] of Object.entries(retained))assert.equal(persisted.savedState[k],v,`upgrade field ${k}`);
  assert.equal(await p.locator('#motion-style').inputValue(),'fade');
  gate=deferred();await p.locator('#refresh').click();await visible(p,'#sync-loading');
  assert.equal(await p.locator('.spinner-arc').evaluate(e=>getComputedStyle(e).animationName),'none');
  gate.release();gate=null;await waitSynced(p);await hidden(p,'#sync-loading');
  await p.locator('#settings-button').click();await visible(p,'#settings-panel');
  assert.equal(await p.locator('#settings-panel').evaluate(e=>e.getAnimations().filter(a=>a.id==='better-sms-ui-settings').length),0);
  assert.equal(await p.locator('#low-performance').isChecked(),true);
  assert.equal(await p.locator('#motion-speed').inputValue(),'0');
  await inst.context.close();inst=null;
  console.log('PASS real same-path/same-ID 1.19.4 → 1.20.0 upgrade preserves selected source, fake key, ticks, Math/X, theme, motion style/speed, low-performance and unknown settings.');
 } finally {if(gate)gate.release();if(inst)await inst.context.close();if(!keep)fs.rmSync(work,{recursive:true,force:true});}
})().catch(error=>{console.error('BROWSER VALIDATION FAILED:',error.stack||error);process.exitCode=1;});
