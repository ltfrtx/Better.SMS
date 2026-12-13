/* Chromium 1.16.1 interaction tests. Fictional fixtures only; all external
 * traffic is blocked and the optional screenshots contain no user records. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const calendar=require('../tests/fixtures/calendar-synthetic.js');
const source=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-117-refinements-'));
const screens=process.env.BETTERSMS_REFINEMENT_SCREENSHOTS||'';
const base=fs.readFileSync(path.join(source,'tests/fixtures/sms-synthetic.html'),'utf8');
const initial={dateFilter:'ALL',fromDate:'2026-10-29',mathGroup:'Gp6',x1:'HIST',x2:'BIO',x3:'ICT',
    viewMode:'tabs',activeTab:'homework',theme:'light',motionStyle:'slide',motionSpeed:'normal',futureFlag:'fictional'};
function row(day,subject,content,time) {
    return `<tr><td>${day}/10/2026</td><td>1</td><td>${subject}</td><td>${content}</td><td>${time}</td><td>示例老師</td></tr>`;
}
function records(date,empty) {
    const hw=[row('29','MCED','Gp1 X3 虛構功課甲','15 分鐘'),row('30','IAE','M1 X2 虛構功課乙','25 分鐘')].join('');
    const rem=empty?'<tr><td colspan="6">沒有提醒</td></tr>':[
        row('29','MCED','X3 虛構提醒甲','0 分鐘'),row('30','IAE','X2 虛構提醒乙','0 分鐘')].join('');
    let index=0;
    return base.replace(/<tbody>[\s\S]*?<\/tbody>/g,()=>`<tbody>${index++===0?hw:rem}</tbody>`)
        .replace('value="2026-10-29"',`value="${date}"`);
}
async function seed(worker) {
    await worker.evaluate(async state=>{
        for(let n=0;n<200;n++){
            const value=await chrome.storage.local.get('betterSmsTutorialV1');
            if(value.betterSmsTutorialV1!==undefined)break;
            await new Promise(resolve=>setTimeout(resolve,25));
        }
        await chrome.storage.local.set({savedState:state,completedHomeworkMap:{},betterSmsTutorialV1:'done'});
    },initial);
}
async function stored(page) {return page.evaluate(()=>new Promise(resolve=>chrome.storage.local.get(null,resolve)));}
async function waitSaved(page,fields) {
    await page.waitForFunction(expected=>new Promise(resolve=>chrome.storage.local.get('savedState',data=>resolve(
        Object.entries(expected).every(([key,value])=>data.savedState?.[key]===value)))),fields);
}
// The menu deliberately floats until hovered; place the real pointer on it
// before Playwright's stability check, just as a user would when selecting.
async function pauseSubjectMenu(page) {
    const panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});
    const r=await panel.boundingBox();await page.mouse.move(r.x+12,r.y+12);
}
async function settings(page) {
    if(await page.locator('#settings-panel').isHidden())await page.locator('#settings-button').click();
    await page.locator('#settings-panel').waitFor({state:'visible'});
}
async function closeSettings(page) {
    await page.locator('#settings-close').click();await page.locator('#settings-panel').waitFor({state:'hidden'});
}
async function clickTab(page,name) {
    await page.locator(`#tab-${name}`).click();await page.locator(`#tab-${name}[aria-selected="true"]`).waitFor();
}
async function breadcrumb(page,name,count) {
    await page.waitForFunction(({name,count})=>document.querySelector('#breadcrumb-page').textContent===name &&
        document.querySelector('#total-count').textContent===count,{name,count},{timeout:6000});
    assert.equal(await page.locator('.breadcrumb-brand').textContent(),'BetterSMS');
}
async function openDate(page) {
    if(await page.locator('#date-accordion > summary').getAttribute('aria-expanded')!=='true')
        await page.locator('#date-accordion > summary').click();
}
async function selectFilter(page,filter) {
    await openDate(page);await page.locator(`#date-accordion .date-btn[data-date-filter="${filter}"]`).click();
    await page.waitForFunction(()=>document.querySelector('#date-accordion').dataset.uiOpen==='false');
}
async function image(page,name) {
    if(!screens)return;
    fs.mkdirSync(screens,{recursive:true});
    await page.screenshot({path:path.join(screens,name)});
}
async function start(viewport) {
    let mode='normal',incomplete=false,release=null;
    const context=await chromium.launchPersistentContext(path.join(scratch,`profile-${viewport.width}`),{
        headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${source}`,`--load-extension=${source}`,'--no-sandbox',
            '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    await context.route('**/*',async route=>{
        const url=route.request().url();
        if(url.startsWith('chrome-extension:')||url.startsWith('data:'))return route.continue();
        if(!url.startsWith('https://sms.twghlkss.edu.hk/'))return route.abort();
        const request=new URL(url),month=request.searchParams.get('month');
        if(request.pathname==='/student/records.php') {
            if(mode==='held')await new Promise(resolve=>{release=resolve;});
            if(mode==='failure')return route.fulfill({status:503,body:'Fictional failure'});
            return route.fulfill({status:200,contentType:'text/html; charset=utf-8',
                body:records(request.searchParams.get('date')||'2026-10-29',mode==='empty')});
        }
        if(request.pathname==='/student/detention-calendar.php')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',
            body:calendar.detention(month,incomplete?{statedTotal:1,cells:{3:'<div class="unrecognized">Fictional</div>'}}:{})});
        if(request.pathname==='/student/exam-calendar.php')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',
            body:calendar.quiz(month,{events:[
                {day:2,subject:'MCED',title:'虛構 MCED 小測',category:'Quiz · X3',author:'Added by fictional'},
                {day:3,subject:'IAE',title:'虛構 IAE 小測',category:'Quiz · X2',author:'Added by fictional'}]})});
        return route.abort();
    });
    await context.addInitScript(()=>{
        if(location.protocol!=='chrome-extension:')return;
        const Original=window.Date,fixed=new Original('2026-10-29T02:00:00Z').getTime();
        window.Date=class extends Original {constructor(...args){if(args.length)super(...args);else super(fixed);}static now(){return fixed;}};
    });
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
    await seed(worker);const id=new URL(worker.url()).host;
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.locator('#sync-status.synced').waitFor({timeout:15000});
    // Synthetic option labels avoid displaying or recording timetable codes.
    await page.evaluate(()=>{
        for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
            const select=document.getElementById(id);
            [...select.options].forEach((option,index)=>{option.textContent=index?'虛構選項 '+index:'全部（虛構）';});
            select.dispatchEvent(new Event('change',{bubbles:true}));
        }
    });
    return {context,page,errors,mode(value){mode=value;},incomplete(value){incomplete=value;},
        release(){assert.ok(release,'refresh did not reach the held fixture');const fn=release;release=null;fn();}};
}
async function main() {
    const app=await start({width:800,height:600}),{page,context}=app;
    try {
        await breadcrumb(page,'功課','2 項');
        const date=await page.locator('#date-accordion > summary').boundingBox();
        const profile=await page.locator('#profile-accordion > summary').boundingBox();
        assert.ok(Math.abs(date.y-profile.y)<2);assert.ok(date.x+date.width<=profile.x+1);
        assert.equal(await page.locator('#sync-details').isHidden(),true);
        assert.equal(await page.locator('#refresh').isVisible(),true);
        await page.locator('#sync-info-button').hover();await page.locator('#sync-details').waitFor({state:'visible'});
        assert.match(await page.locator('#sync-details').textContent(),/最後更新.*載入範圍/s);
        assert.ok(await page.locator('#open-sms').isVisible());
        await page.locator('#sync-info-button').focus();await page.keyboard.press('Escape');
        await page.locator('#sync-details').waitFor({state:'hidden'});
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'visible'});
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'hidden'});

        const hw=page.locator('#hw-list .hw-card'), reminders=page.locator('#reminder-list .hw-card');
        assert.equal(await hw.count(),2);assert.match(await page.locator('#hw-list').textContent(),/MCED.*IAE/s);
        const mcedHomework=hw.filter({hasText:'MCED'});
        assert.equal(await mcedHomework.locator('.completion-badge').isHidden(),true);
        await mcedHomework.locator('.hw-checkbox').check();
        assert.equal(await mcedHomework.locator('.completion-badge').isVisible(),true);
        assert.match(await mcedHomework.locator('.completion-badge').textContent(),/已完成/);
        assert.equal(await mcedHomework.locator('.content').evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
        assert.deepEqual(await hw.locator('.subject').allTextContents(),['IAE','MCED']);
        await clickTab(page,'analysis');await breadcrumb(page,'時間分析','1 項');assert.equal(await page.locator('#analysis-total').textContent(),'25 分鐘');
        assert.equal(await page.locator('#analysis-hero-note').count(),0);
        assert.ok(parseFloat(await page.locator('#analysis-finish-time').evaluate(el=>getComputedStyle(el).fontSize))>=30);
        assert.ok(parseFloat(await page.locator('#analysis-finish-date').evaluate(el=>getComputedStyle(el).fontSize))>=14);
        assert.doesNotMatch(await page.locator('#analysis-content').textContent(),/不計休息|假設連續完成/);
        await image(page,'fictional-analysis-light.png');
        await clickTab(page,'reminders');await breadcrumb(page,'提醒','2 項');assert.equal(await reminders.count(),2);
        await reminders.first().locator('.hw-checkbox').check();
        assert.equal(await reminders.first().locator('.completion-badge').isVisible(),true);
        const saved=await stored(page);assert.equal(Object.keys(saved.completedHomeworkMap).length,2);
        assert.ok(Object.keys(saved.completedHomeworkMap).some(id=>id.startsWith('reminder:')));
        await clickTab(page,'homework');await mcedHomework.locator('.hw-checkbox').uncheck();

        await page.locator('#profile-accordion > summary').click();
        await page.locator('#profile-math-glass-trigger').click();
        await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="1"]').click();await waitSaved(page,{mathGroup:'Gp1'});
        await page.locator('#profile-accordion > summary').click();
        assert.equal(await hw.count(),2);assert.equal(await reminders.count(),2);
        await selectFilter(page,'TODAY');await breadcrumb(page,'功課','1 項');assert.equal(await hw.count(),1);assert.match(await hw.textContent(),/MCED/);
        assert.equal(await reminders.count(),1);assert.match(await reminders.textContent(),/MCED/);
        await clickTab(page,'analysis');await breadcrumb(page,'時間分析','1 項');assert.equal(await page.locator('#analysis-total').textContent(),'15 分鐘');
        await selectFilter(page,'ALL');assert.equal(await hw.count(),2);assert.equal(await reminders.count(),2);
        await clickTab(page,'calendar');await page.locator('.calendar-warning-trigger').waitFor();await breadcrumb(page,'月曆・留堂','0 項');
        assert.equal(await page.locator('#calendar-warning-details').isHidden(),true);
        await page.locator('.calendar-warning-trigger').focus();await page.locator('#calendar-warning-details').waitFor({state:'visible'});
        assert.match(await page.locator('#calendar-warning-details').textContent(),/未經真實樣本驗證/);
        assert.equal(new URL(await page.locator('#calendar-warning-details a').getAttribute('href')).searchParams.get('month'),'2026-10');
        await page.keyboard.press('Escape');await page.locator('#calendar-warning-details').waitFor({state:'hidden'});
        app.incomplete(true);await page.locator('#calendar-next').click();
        await page.locator('.calendar-data-incomplete').waitFor({state:'visible'});await breadcrumb(page,'月曆・留堂','--');
        assert.match(await page.locator('.calendar-data-incomplete').textContent(),/可能不完整/);
        assert.equal(new URL(await page.locator('.calendar-data-incomplete a').getAttribute('href')).searchParams.get('month'),'2026-11');
        await page.locator('#calendar-quiz').click();await page.locator('.calendar-agenda').waitFor();await breadcrumb(page,'月曆・小測','2 項');
        assert.match(await page.locator('.calendar-agenda').textContent(),/虛構 MCED 小測/);
        assert.match(await page.locator('.calendar-agenda').textContent(),/虛構 IAE 小測/);
        assert.equal(await page.locator('#calendar-month').inputValue(),'2026-11');

        app.mode('empty');await clickTab(page,'reminders');await page.locator('#refresh').click();
        await page.locator('#sync-status.synced').waitFor({timeout:15000});
        await page.locator('.reminder-empty-success .empty-reminder-icon').waitFor({state:'visible'});
        await image(page,'fictional-empty-light.png');
        app.mode('held');await page.locator('#refresh').click();await page.locator('#sync-status.syncing').waitFor();
        assert.equal(await page.locator('.empty-reminder-icon').count(),0);
        assert.match(await page.locator('#reminder-list').textContent(),/正在同步/);
        app.mode('empty');await page.waitForTimeout(100);app.release();
        await page.locator('#sync-status.synced').waitFor({timeout:15000});
        await page.locator('.reminder-empty-success .empty-reminder-icon').waitFor({state:'visible'});
        app.mode('failure');await page.locator('#refresh').click();await page.locator('#sync-status.error').waitFor({timeout:15000});
        assert.equal(await page.locator('.empty-reminder-icon').count(),0);
        assert.equal(await page.locator('#sync-message').isVisible(),true);
        assert.match(await page.locator('#reminder-list').textContent(),/同步未成功/);
        app.mode('normal');await page.locator('#refresh').click();await page.locator('#sync-status.synced').waitFor({timeout:15000});
        await page.locator('#reminder-list .hw-card').first().waitFor();
        assert.equal(await page.locator('#reminder-list .hw-checkbox').first().isChecked(),true);

        await settings(page);const trigger=page.locator('#motion-style-glass-trigger');
        assert.equal(await page.locator('#motion-style').isHidden(),true);
        assert.equal(await trigger.getAttribute('role'),'combobox');await trigger.click();
        const chooser=page.locator('#better-sms-subject-picker');await chooser.waitFor({state:'visible'});
        assert.match(await chooser.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        assert.deepEqual(await page.locator('#motion-style option').evaluateAll(options=>options.map(x=>x.value)),['glass','slide','fade','off']);
        await page.keyboard.press('End');await page.keyboard.press('Enter');await waitSaved(page,{motionStyle:'off'});
        assert.equal(await page.locator('#motion-speed').isDisabled(),true);
        assert.equal(await page.locator('#settings-panel').isVisible(),true);
        await trigger.click();await page.keyboard.press('Home');await page.keyboard.press('Enter');await waitSaved(page,{motionStyle:'glass'});
        assert.equal(await page.locator('#motion-speed').isDisabled(),false);
        await page.locator('#motion-speed').evaluate(el=>{el.value='2';el.dispatchEvent(new Event('input',{bubbles:true}));});
        await waitSaved(page,{motionStyle:'glass',motionSpeed:'fast'});
        await page.locator('#motion-preview-button').click();assert.match(await page.locator('#motion-status').textContent(),/預覽|瀏覽器/);
        await page.locator('input[name="theme"][value="dark"]').check();await closeSettings(page);
        await clickTab(page,'reminders');
        assert.equal(await page.locator('#reminder-list .completion-badge').first().isVisible(),true);
        await image(page,'fictional-cards-dark.png');
        await page.emulateMedia({forcedColors:'active'});
        const contrast=await page.locator('#reminder-list .hw-card').first().evaluate(el=>({
            bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,border:getComputedStyle(el).borderStyle}));
        assert.notEqual(contrast.bg,contrast.color);assert.match(contrast.border,/dashed/);
        await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
        await settings(page);await trigger.click();assert.equal(await chooser.evaluate(el=>el.getAnimations().some(a=>a.id==='better-sms-ui-subject-picker')),false);
        await page.keyboard.press('Escape');await chooser.waitFor({state:'hidden'});await closeSettings(page);
        assert.deepEqual(app.errors,[]);
        console.log('PASS: compact sync, toolbar, MCED/IAE, completion, forecast, detention, empty/error states and accessible motion selector');
    } finally {await context.close();}
}
async function tiny() {
    const app=await start({width:240,height:240}),{page,context}=app;
    try {
        await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
        const geometry=await page.evaluate(()=>{
            const a=document.querySelector('#date-accordion > summary').getBoundingClientRect();
            const b=document.querySelector('#profile-accordion > summary').getBoundingClientRect();
            return {row:Math.abs(a.top-b.top)<2,right:b.right,width:innerWidth,
                noHorizontal:document.body.scrollWidth<=document.body.clientWidth+1};
        });
        assert.equal(geometry.row,true);assert.ok(geometry.right<=geometry.width+1);assert.equal(geometry.noHorizontal,true);
        await openDate(page);const panel=page.locator('#date-accordion .date-content');await panel.waitFor({state:'visible'});
        const bounds=await panel.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=241);
        await page.locator('#date-accordion .date-btn[data-date-filter="TODAY"]').click();
        await page.waitForFunction(()=>document.querySelector('#date-accordion').dataset.uiOpen==='false');
        await settings(page);const trigger=page.locator('#motion-style-glass-trigger');await trigger.scrollIntoViewIfNeeded();await trigger.click();
        const picker=page.locator('#better-sms-subject-picker');await picker.waitFor({state:'visible'});
        const box=await picker.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=241&&box.y+box.height<=241);
        await page.keyboard.press('End');await page.keyboard.press('Enter');await waitSaved(page,{motionStyle:'off'});
        assert.deepEqual(app.errors,[]);console.log('PASS: 240×240 compact toolbar, date panel and keyboard-accessible motion selector');
    } finally {await context.close();}
}
(async()=>{try{await main();await tiny();console.log('ALL REFINEMENT CHROMIUM CHECKS PASSED');}
    finally{fs.rmSync(scratch,{recursive:true,force:true});}})().catch(error=>{console.error('REFINEMENT CHECK FAILED:',error.stack||error.message);process.exitCode=1;});
