/* One real same-path/ID 1.18.2 Alpha -> 1.19.1 upgrade; fictional data only. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');
const target=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const old=path.resolve(process.env.BETTERSMS_ALPHA||path.join(__dirname,'../../BetterSMS_1.18.2_Alpha'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-119-upgrade-'));
const ext=path.join(scratch,'same-extension-path'),profile=path.join(scratch,'profile');
const date='12/12/2026',legacy=`${date}_Chinese Language_Fictional reading_DEMO`,reminder='reminder:13/12/2026_English_Fictional reminder_DEMO';
const selected={dateFilter:'ALL',fromDate:'2026-12-10',mathGroup:'Gp1',x1:'PHY',x2:'TH',x3:'ICT',viewMode:'tabs',activeTab:'homework',
    theme:'dark',motionStyle:'slide',motionSpeed:'fast',lowPerformance:true,futureFlag:'fictional-kept'};
const meta={api_version:'1',scope:'class',mode:'read',class_name:'DEMO-CLASS',from:'2026-11-01',to:'2027-01-02'};
const hw={id:1,handin_date:'2026-12-12',class_name:'DEMO-CLASS',subject:'Chinese Language',details:'Fictional reading',estimated_completion_minutes:15,teacher_code:'DEMO'};
const rem={id:2,handin_date:'2026-12-13',class_name:'DEMO-CLASS',subject:'English',details:'Fictional reminder',estimated_completion_minutes:0,teacher_code:'DEMO'};
function html(from){return `<!doctype html><html><body><section class="student-record-content">
  <form class="student-homework-record-filter"><input name="date" value="${from}"></form>
  <h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table>
  <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
  <tbody><tr><td>${date}</td><td>1</td><td>Chinese Language</td><td>Fictional reading</td><td>15 分鐘</td><td>DEMO</td></tr></tbody></table></div>
  <h2 class="student-table-title">提醒</h2><div class="student-homework-record-table"><table>
  <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
  <tbody><tr><td>13/12/2026</td><td>2</td><td>English</td><td>Fictional reminder</td><td>0 分鐘</td><td>DEMO</td></tr></tbody></table></div>
  </section></body></html>`;}
function copyFiles(from,to){fs.cpSync(from,to,{recursive:true,force:true,filter:p=>!['node_modules','.git','coverage','dist','build'].includes(path.basename(p))});}
async function launch(){
 const context=await chromium.launchPersistentContext(profile,{headless:false,viewport:{width:800,height:600},locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
  args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 await context.route('**/*',async route=>{const url=new URL(route.request().url());
  if(['chrome-extension:','data:'].includes(url.protocol))return route.continue();
  if(url.hostname!=='sms.twghlkss.edu.hk')return route.abort();
  if(url.pathname==='/student/records.php')return route.fulfill({status:200,contentType:'text/html',body:html(url.searchParams.get('date'))});
  if(url.pathname==='/api/v1/homework.php')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...meta,homework:[hw],reminders:[rem]})});
  return route.abort();});
 await context.addInitScript(()=>{if(location.protocol!=='chrome-extension:')return;const Real=Date,fixed=new Real('2026-12-10T04:00:00Z').getTime();
  window.Date=class extends Real{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
 return {context,worker,id:new URL(worker.url()).host};
}
async function popup(i){const page=await i.context.newPage();await page.goto(`chrome-extension://${i.id}/popup.html`);await page.locator('#sync-status.synced').waitFor({timeout:15000});return page;}
(async()=>{let i=null;try{
 copyFiles(old,ext);assert.equal(JSON.parse(fs.readFileSync(path.join(ext,'manifest.json'))).version,'1.18.2');
 i=await launch();const oldId=i.id;
 await i.worker.evaluate(async data=>{for(let n=0;n<200;n++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,25));}
  await chrome.storage.local.set(data);},{betterSmsTutorialV1:'done',savedState:selected,completedHomeworkMap:{[legacy]:true,[reminder]:true}});
 let page=await popup(i);assert.equal(await page.locator('#hw-list input.hw-checkbox').isChecked(),true);
 assert.equal(await page.locator('#reminder-list input.hw-checkbox').isChecked(),true);
 let before=await page.evaluate(()=>chrome.storage.local.get(null));assert.equal(before.recordsSchemaVersion,2);
 await i.context.close();i=null;
 copyFiles(target,ext);assert.equal(JSON.parse(fs.readFileSync(path.join(ext,'manifest.json'))).version,'1.19.1');
 i=await launch();assert.equal(i.id,oldId);assert.equal(await i.worker.evaluate(()=>chrome.runtime.getManifest().version),'1.19.1');
 page=await popup(i);assert.equal(await page.locator('#sync-setup').isVisible(),true);
 const after=await page.evaluate(()=>chrome.storage.local.get(null));
 for(const [key,value] of Object.entries(selected))assert.equal(after.savedState[key],value,`stored field ${key}`);
 assert.equal(after.completedHomeworkMap[legacy],true);assert.equal(after.completedHomeworkMap[reminder],true);
 assert.equal(await page.locator('#hw-list input.hw-checkbox').isChecked(),true);
 assert.equal(await page.locator('#reminder-list input.hw-checkbox').isChecked(),true);
 await page.locator('input[name="sync-setup-choice"][value="api"]').check();await page.locator('#setup-api-token').fill('FAKE_UPGRADE_TOKEN');
 await page.locator('#sync-setup-confirm').click();
 await page.waitForFunction(()=>document.querySelector('#sync-status').classList.contains('synced')&&document.querySelector('#sync-status').textContent.includes('API'));
 assert.equal(await page.locator('#hw-list input.hw-checkbox').isChecked(),true);
 assert.equal(await page.locator('#reminder-list input.hw-checkbox').isChecked(),true);
 const final=await page.evaluate(()=>chrome.storage.local.get(null));
 assert.equal(final.completedHomeworkMap[legacy],true);assert.equal(final.completedHomeworkMap[reminder],true);
 for(const [key,value] of Object.entries(selected))assert.equal(final.savedState[key],value,`retained ${key}`);
 assert.equal(final.betterSmsApiToken119,undefined);assert.equal((await page.evaluate(()=>chrome.storage.session.get(null))).betterSmsApiToken119,'FAKE_UPGRADE_TOKEN');
 console.log('PASS: one actual same-path and same-ID 1.18.2 Alpha → 1.19.1 update retains fictional Math/X choices, dates, motion, theme, future setting, homework and reminder ticks; matching API preserves both.');
 await i.context.close();i=null;
}finally{if(i)await i.context.close();fs.rmSync(scratch,{recursive:true,force:true});}})().catch(error=>{console.error('1.19 upgrade failed:',error.stack||error);process.exitCode=1;});
