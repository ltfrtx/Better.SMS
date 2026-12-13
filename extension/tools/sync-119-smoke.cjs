/* End-to-end Chrome checks. All network responses and tokens below are fictional. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const extension=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const fixtures=require(path.join(extension,'tests/fixtures/calendar-synthetic.js'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-119-browser-'));
const profile=path.join(scratch,'profile');
const tokenKey='betterSmsApiToken119', prefKey='betterSmsSyncPreference119';
const oldHw='12/12/2026_Chinese Language_Fictional reading_DEMO';
const oldReminder='reminder:13/12/2026_English_Fictional reminder_DEMO';
const meta={api_version:'1',scope:'class',mode:'read',class_name:'DEMO-CLASS',from:'2026-11-01',to:'2027-01-02',generated_at:'fictional'};
const hw={id:1,handin_date:'2026-12-12',class_name:'DEMO-CLASS',slot_number:1,subject:'Chinese Language',details:'Fictional reading',estimated_completion_minutes:15,teacher_code:'DEMO'};
const rem={id:2,handin_date:'2026-12-13',class_name:'DEMO-CLASS',slot_number:2,subject:'English',details:'Fictional reminder',estimated_completion_minutes:0,teacher_code:'DEMO'};
const quiz={id:7,class_name:'DEMO-CLASS',exam_date:'2026-12-15',event_type:'unverified type',subject:'Mathematics',quiz_group:'unverified group',title:'Group 4 fictional quiz',notes:'Fictional note',teacher_code:'DEMO'};
function html(from){return `<!doctype html><html><body><section class="student-record-content">
    <form class="student-homework-record-filter"><input name="date" value="${from}"></form>
    <h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table>
    <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
    <tbody><tr><td>12/12/2026</td><td>1</td><td>Chinese Language</td><td>Fictional reading</td><td>15 分鐘</td><td>DEMO</td></tr></tbody></table></div>
    <h2 class="student-table-title">提醒</h2><div class="student-homework-record-table"><table>
    <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
    <tbody><tr><td>13/12/2026</td><td>2</td><td>English</td><td>Fictional reminder</td><td>0 分鐘</td><td>DEMO</td></tr></tbody></table></div>
    </section></body></html>`;}
const mode={apiStatus:200,htmlStatus:200}, requests=[];
async function launch(seed=false){
    const context=await chromium.launchPersistentContext(profile,{headless:false,viewport:{width:800,height:600},locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    await context.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url());
        if(u.protocol==='chrome-extension:'||u.protocol==='data:')return route.continue();
        if(u.hostname!=='sms.twghlkss.edu.hk')return route.abort();
        requests.push({url:u.href,headers:req.headers()});
        if(u.pathname==='/api/v1/homework.php'||u.pathname==='/api/v1/quizzes.php'){
            const payload=u.pathname.includes('homework')?{...meta,homework:[hw],reminders:[rem]}:{...meta,quizzes:[quiz]};
            return route.fulfill({status:mode.apiStatus,contentType:'application/json',body:JSON.stringify(mode.apiStatus===200?payload:{error:'fictional'})});
        }
        if(u.pathname==='/student/records.php')return route.fulfill({status:mode.htmlStatus,contentType:'text/html',body:html(u.searchParams.get('date'))});
        if(u.pathname==='/student/detention-calendar.php')return route.fulfill({status:200,contentType:'text/html',body:fixtures.detention(u.searchParams.get('month'))});
        if(u.pathname==='/student/exam-calendar.php')return route.fulfill({status:200,contentType:'text/html',body:fixtures.quiz(u.searchParams.get('month'))});
        return route.abort();
    });
    await context.addInitScript(()=>{if(location.protocol!=='chrome-extension:')return;const Real=Date,fixed=new Real('2026-12-10T04:00:00Z').getTime();
        window.Date=class extends Real{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};});
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
    if(seed)await worker.evaluate(async data=>{
        for(let i=0;i<200;i++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,25));}
        await chrome.storage.local.set(data);
    },{betterSmsTutorialV1:'done',savedState:{dateFilter:'ALL',mathGroup:'Gp1',x1:'PHY',x2:'TH',x3:'ICT',motionStyle:'off',futureFlag:'fictional-kept'},
       completedHomeworkMap:{[oldHw]:true,[oldReminder]:true}});
    const id=new URL(worker.url()).host,page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`chrome-extension://${id}/popup.html`);
    return {context,worker,id,page,errors};
}
async function status(page,text){await page.waitForFunction(t=>document.querySelector('#sync-status').classList.contains('synced')&&document.querySelector('#sync-status').textContent.includes(t),text,{timeout:15000});}
async function store(page,area='local'){return page.evaluate(area=>chrome.storage[area].get(null),area);}
async function settings(page){if(!await page.locator('#settings-panel').isVisible())await page.locator('#settings-button').click();}
async function tokenFields(page){await settings(page);const det=page.locator('#settings-token-details');if(!await det.evaluate(e=>e.open))await det.locator('summary').click();}
async function pref(page,value,source){await settings(page);await page.locator('#sync-preference').selectOption(value);await status(page,source);
    await page.waitForFunction(([key,val])=>new Promise(resolve=>chrome.storage.local.get(key,x=>resolve(x[key]===val))),[prefKey,value]);}
(async()=>{let instance=null;try{
    instance=await launch(true);let {context,page,errors}=instance;await status(page,'SMS');
    assert.equal(await page.locator('#sync-setup').isVisible(),true);
    assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
    assert.equal(await page.locator('#reminder-list .hw-checkbox').first().isChecked(),true);
    await page.locator('input[name="sync-setup-choice"][value="api"]').check();
    await page.locator('#setup-api-token').fill('FAKE_SESSION_TOKEN');
    await page.locator('#sync-setup-confirm').click();await status(page,'API');
    assert.equal(await page.locator('#sync-setup').isVisible(),false);
    let local=await store(page),session=await store(page,'session');
    assert.equal(local[tokenKey],undefined);assert.equal(session[tokenKey],'FAKE_SESSION_TOKEN');assert.equal(local[prefKey],'api');
    assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
    assert.equal(await page.locator('#reminder-list .hw-checkbox').first().isChecked(),true);
    assert.match(await page.locator('#sync-message').innerText(),/完整性尚未核實/);
    await page.locator('#tab-analysis').click();
    assert.match(await page.locator('#analysis-content').innerText(),/已載入資料中沒有未完成功課/);
    assert.match(await page.locator('#analysis-content').innerText(),/來源可能不完整/);
    await page.locator('#tab-homework').click();
    const firstApi=requests.find(x=>x.url.includes('/api/v1/homework.php'));
    assert.ok(firstApi);assert.equal(new URL(firstApi.url).search,'');assert.equal(firstApi.headers.authorization,'Bearer FAKE_SESSION_TOKEN');
    assert.ok(!JSON.stringify(local.syncDiagnostics).includes('FAKE_SESSION_TOKEN'));
    await page.locator('#hw-list .hw-checkbox').first().uncheck();
    await page.waitForFunction(key=>new Promise(r=>chrome.storage.local.get('completedHomeworkMap',v=>r(!v.completedHomeworkMap[key]))),oldHw);
    await pref(page,'html','SMS');assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),false);
    await page.locator('#settings-close').click();
    // In a real browser the reminder is on a separate tab.
    await page.locator('#tab-reminders').click();await page.locator('#reminder-list .hw-checkbox').first().uncheck();
    await page.waitForFunction(key=>new Promise(r=>chrome.storage.local.get('completedHomeworkMap',v=>r(!v.completedHomeworkMap[key]))),oldReminder);
    await pref(page,'api','API');assert.equal(await page.locator('#reminder-list .hw-checkbox').first().isChecked(),false);
    await page.locator('#settings-close').click();
    console.log('PASS: real extension popup, first choice, session token, fixed API header, and homework/reminder completion switches in both directions.');
    // Two extension views can edit different checkboxes at the same time.
    // The browser's origin lock must merge them rather than overwrite either.
    await page.locator('#tab-homework').click();
    const second=await context.newPage();await second.goto(`chrome-extension://${instance.id}/popup.html`);await status(second,'API');
    await second.locator('#tab-reminders').click();
    await Promise.all([page.locator('#hw-list .hw-checkbox').first().check(),second.locator('#reminder-list .hw-checkbox').first().check()]);
    await page.waitForFunction(([hwKey,remKey])=>new Promise(r=>chrome.storage.local.get('completedHomeworkMap',v=>r(Boolean(v.completedHomeworkMap[hwKey]&&v.completedHomeworkMap[remKey])))),[oldHw,oldReminder]);
    await page.waitForFunction(()=>document.querySelector('#reminder-list .hw-checkbox').checked);
    await second.waitForFunction(()=>document.querySelector('#hw-list .hw-checkbox').checked);
    await second.close();
    console.log('PASS: two real extension views concurrently merge different completion edits and refresh each other.');
    await page.locator('#tab-calendar').click();await page.waitForFunction(()=>document.querySelector('#calendar-status').textContent.includes('SMS'));
    assert.equal(requests.filter(x=>x.url.includes('/api/v1/quizzes.php')).length,0);
    await page.locator('#calendar-quiz').click();await page.waitForFunction(()=>document.querySelector('#calendar-status').textContent.includes('API'));
    assert.match(await page.locator('#calendar-content').innerText(),/Group 4 fictional quiz/);
    assert.match(await page.locator('#calendar-content').innerText(),/完整性、測驗類型及組別尚未核實/);
    assert.equal(await page.locator('#calendar-content .calendar-school-day').count(),0);
    console.log('PASS: detention is HTML-only; API quiz keeps an uncertain group visible and does not invent school-day markers.');
    await page.locator('#tab-homework').click();mode.apiStatus=401;
    await page.locator('#refresh').click();await status(page,'SMS');
    assert.match(await page.locator('#sync-message').innerText(),/改用 SMS 網頁/);assert.equal((await store(page))[prefKey],'api');
    mode.apiStatus=200;mode.htmlStatus=503;await pref(page,'html','API');
    assert.match(await page.locator('#sync-message').innerText(),/改用 API/);assert.equal((await store(page))[prefKey],'html');
    mode.htmlStatus=200;await pref(page,'api','API');await page.locator('#settings-close').click();
    assert.ok(requests.every(x=>!x.url.includes('FAKE_SESSION_TOKEN')));assert.deepEqual(errors,[]);
    console.log('PASS: API-to-HTML and HTML-to-API fallback preserve preference and never put the fake token in a URL or diagnostics.');
    const id=instance.id;await page.close();page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);await status(page,'API');
    assert.equal((await store(page,'session'))[tokenKey],'FAKE_SESSION_TOKEN');
    await context.close();instance=null;
    instance=await launch(false);({context,page,errors}=instance);assert.equal(instance.id,id);await status(page,'SMS');
    local=await store(page);session=await store(page,'session');assert.equal(local[tokenKey],undefined);assert.equal(session[tokenKey],undefined);
    assert.equal(local[prefKey],'api');assert.match(await page.locator('#sync-message').innerText(),/權杖/);
    await tokenFields(page);await page.locator('#settings-api-token').fill('FAKE_PERSISTENT_TOKEN');
    await page.locator('#settings-api-remember').check();await page.locator('#save-api-token').click();await status(page,'API');
    assert.equal((await store(page))[tokenKey],'FAKE_PERSISTENT_TOKEN');assert.equal((await store(page,'session'))[tokenKey],undefined);
    await context.close();instance=null;
    instance=await launch(false);({context,page,errors}=instance);assert.equal(instance.id,id);await status(page,'API');
    assert.equal((await store(page))[tokenKey],'FAKE_PERSISTENT_TOKEN');await tokenFields(page);await page.locator('#delete-api-token').click();
    await page.waitForFunction(key=>new Promise(r=>chrome.storage.local.get(key,v=>r(v[key]===undefined))),tokenKey);
    await status(page,'SMS');assert.equal((await store(page,'session'))[tokenKey],undefined);assert.deepEqual(errors,[]);
    console.log('PASS: session token survives popup reopen but not browser restart; explicit local token survives restart and is deleted from both storage areas.');
    await context.close();instance=null;
}finally{if(instance)await instance.context.close();fs.rmSync(scratch,{recursive:true,force:true});}})().catch(error=>{console.error('1.19 Chromium check failed:',error.stack||error);process.exitCode=1;});
