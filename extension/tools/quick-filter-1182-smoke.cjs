/* Focused 1.18.2 Alpha checks. Synthetic labels and data only. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const source = path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname, '..'));
const fixture = fs.readFileSync(path.join(source, 'tests/fixtures/sms-synthetic.html'), 'utf8');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bettersms-1182-alpha-'));
let counter = 0;
const initial = {dateFilter:'ALL',fromDate:'2026-10-29',mathGroup:'Gp2',x1:'PHY',x2:'TH',x3:'HIST',
    viewMode:'tabs',activeTab:'homework',theme:'light',motionStyle:'slide',motionSpeed:'fast',lowPerformance:false,futureFlag:'fictional-kept'};
async function launch(viewport={width:800,height:600}, {fallback=false, touch=false}={}) {
    const context = await chromium.launchPersistentContext(path.join(scratch, `profile-${++counter}`), {
        headless:false, viewport, locale:'zh-HK', timezoneId:'Asia/Hong_Kong', hasTouch:touch,
        args:[`--disable-extensions-except=${source}`,`--load-extension=${source}`,'--no-sandbox',
            '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
    });
    await context.route('**/*', async route => {
        const url = route.request().url();
        if (url.startsWith('chrome-extension:') || url.startsWith('data:')) return route.continue();
        if (url.startsWith('https://sms.twghlkss.edu.hk/student/records.php'))
            return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fixture});
        return route.abort();
    });
    await context.addInitScript(({fallback}) => {
        if (location.protocol !== 'chrome-extension:') return;
        const Real=window.Date, fixed=new Real('2026-10-29T02:00:00Z').getTime();
        window.Date=class extends Real { constructor(...a){if(a.length)super(...a);else super(fixed);} static now(){return fixed;} };
        if (fallback) {
            const missing=fallback==='motion' ? ['BetterSMSGlobalMotion'] :
                ['BetterSMSSubjectPicker','BetterSMSDatePicker','BetterSMSGlobalMotion'];
            for (const name of missing)
                Object.defineProperty(globalThis,name,{configurable:true,get:()=>undefined,set:()=>{}});
        }
    }, {fallback});
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});
    await worker.evaluate(async savedState => {
        for(let i=0;i<200;i++) { if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined) break; await new Promise(r=>setTimeout(r,25)); }
        await chrome.storage.local.set({savedState,completedHomeworkMap:{'fictional-completed-id':true},betterSmsTutorialV1:'done'});
    }, initial);
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
    await page.locator('#sync-status.synced').waitFor({timeout:15000});
    if(viewport.width<800) await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
    // Replace all original subject labels before any screenshot or assertion.
    await page.evaluate(() => {
        const names={PHY:'Physics',CHEM:'Chemistry',BIO:'Biology',ICT:'ICT',HIST:'History',CHIS:'Chinese History',
            JAP:'Japanese',GEOG:'Geography',BAFS:'BAFS',TH:'THS',ECON:'Economics',VA:'Visual Arts'};
        for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']) {
            const select=document.getElementById(id);
            for(const option of select.options) {
                if(option.value==='ALL') option.textContent=id==='profile-math'?'全部組別（未設定）':`全部 ${id.slice(-2).toUpperCase()}（未設定）`;
                else option.textContent=id==='profile-math'?`Group ${option.value.slice(2)}`:names[option.value];
            }
            select.dispatchEvent(new Event('change',{bubbles:true}));
        }
    });
    return {context,page,errors};
}
async function saved(page,fields) {
    await page.waitForFunction(expected => new Promise(resolve => chrome.storage.local.get('savedState', r => resolve(
        Object.entries(expected).every(([key,value]) => r.savedState?.[key]===value)))),fields,{timeout:10000});
}
async function settle(page) { await page.waitForTimeout(260); }
async function setSubject(page,id,value,{touch=false}={}) {
    const select=page.locator(`#profile-${id}`), trigger=page.locator(`#profile-${id}-glass-trigger`);
    const index=await select.evaluate((s,v)=>[...s.options].findIndex(o=>o.value===v),value); assert.ok(index>=0);
    await trigger.scrollIntoViewIfNeeded(); if(touch) await trigger.tap(); else await trigger.click();
    const panel=page.locator('#better-sms-subject-picker'); await panel.waitFor({state:'visible'});
    const row=panel.locator(`[data-index="${index}"]`);
    if(touch) {
        // The small list floats on touch screens too, so dispatch a genuine
        // touch at the row centre; pointerdown itself pauses the float.
        await row.evaluate(el=>{const list=el.parentElement; const a=el.getBoundingClientRect(),b=list.getBoundingClientRect();
            if(a.bottom>b.bottom) list.scrollTop+=a.bottom-b.bottom+3; else if(a.top<b.top) list.scrollTop-=b.top-a.top+3;});
        const box=await row.boundingBox(); assert.ok(box && box.width>0 && box.height>0);
        await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
    } else {
        const box=await panel.boundingBox(); await page.mouse.move(box.x+Math.min(20,box.width/2),box.y+Math.min(20,box.height/2));
        await row.scrollIntoViewIfNeeded(); await row.click();
    }
    await panel.waitFor({state:'hidden'}); await saved(page,{[id==='math'?'mathGroup':id]:value});
}
async function types(page) { return page.locator('.subject-ambient-segment').evaluateAll(nodes=>nodes.map(n=>n.dataset.type)); }
async function main() {
    const {context,page,errors}=await launch();
    try {
        const summary=page.locator('#date-accordion > summary'), details=page.locator('#date-accordion');
        assert.equal(await page.locator('#profile-accordion').count(),0);
        assert.match(await summary.innerText(),/日期及選科/);
        assert.equal(await summary.getAttribute('aria-controls'),'quick-filter-panel');
        assert.equal(await details.evaluate(d=>d.open),false);
        const before=await page.locator('#list-tabs').evaluate(e=>e.getBoundingClientRect().top);
        await summary.click(); await settle(page);
        assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await summary.getAttribute('aria-expanded'),'true');
        const layout=await page.evaluate(()=>{
            const panel=document.querySelector('#quick-filter-panel'), dates=document.querySelector('#quick-filter-panel .date-content');
            const subjects=document.querySelector('#profile-menu'), tabs=document.querySelector('#list-tabs');
            const ambient=document.querySelector('.subject-ambient');
            const r=e=>{const b=e.getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,height:b.height};};
            return {panel:r(panel),dates:r(dates),subjects:r(subjects),tabs:r(tabs),ambient:r(ambient),
                panelPosition:getComputedStyle(panel).position,datePosition:getComputedStyle(dates).position,subjectPosition:getComputedStyle(subjects).position,
                ambientParent:ambient.parentElement.id,scrollWidth:document.body.scrollWidth,clientWidth:document.body.clientWidth};
        });
        assert.equal(layout.ambientParent,'quick-filter-panel');
        assert.notEqual(layout.panelPosition,'absolute'); assert.notEqual(layout.datePosition,'absolute'); assert.notEqual(layout.subjectPosition,'absolute');
        assert.ok(layout.tabs.top>before+layout.panel.height-3,JSON.stringify(layout));
        assert.ok(layout.panel.bottom<=layout.tabs.top+1,JSON.stringify(layout));
        assert.ok(layout.dates.bottom<=layout.subjects.top+1,JSON.stringify(layout));
        assert.ok(Math.abs(layout.ambient.height-layout.panel.height)<3,JSON.stringify(layout));
        assert.ok(layout.scrollWidth<=layout.clientWidth+1,JSON.stringify(layout));
        assert.deepEqual(await types(page),['science','business','humanities']);
        const styles=await page.locator('.subject-ambient-segment').evaluateAll(nodes=>nodes.map(n=>{
            const tone=n.querySelector(`.tone-${n.dataset.type}`);return {opacity:parseFloat(getComputedStyle(tone).opacity),bg:getComputedStyle(tone).backgroundImage};}));
        assert.ok(styles.every(x=>x.opacity>.99&&x.bg.includes('gradient')));
        if(process.env.BETTERSMS_SCREENSHOT_DIR) {
            fs.mkdirSync(process.env.BETTERSMS_SCREENSHOT_DIR,{recursive:true});
            await page.locator('.quick-filter-row').screenshot({path:path.join(process.env.BETTERSMS_SCREENSHOT_DIR,'fictional-combined-filter.png')});
        }
        // A date selection leaves the same panel open for changing subjects.
        await page.locator('#quick-filter-panel [data-date-filter="NEXT_WEEK"]').click();
        await saved(page,{dateFilter:'NEXT_WEEK'}); assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await page.locator('#date-filter-summary').textContent(),'下星期');
        assert.ok((await page.locator('#hw-list .subject').allTextContents()).some(t=>/Physics/i.test(t)));
        await setSubject(page,'x1','HIST'); assert.deepEqual(await types(page),['humanities','business','humanities']);
        assert.ok((await page.locator('#hw-list .subject').allTextContents()).every(t=>!/Physics/i.test(t)));
        await page.locator('#quick-filter-panel [data-date-filter="TODAY"]').click();
        await saved(page,{dateFilter:'TODAY',x1:'HIST'}); assert.equal(await page.locator('#hw-list .hw-card').count(),0);
        await page.locator('#quick-filter-panel [data-date-filter="NEXT_WEEK"]').click(); await saved(page,{dateFilter:'NEXT_WEEK',x1:'HIST'});
        assert.ok(await page.locator('#hw-list .hw-card').count()>0);
        await setSubject(page,'x2','BIO'); assert.deepEqual(await types(page),['humanities','science','humanities']);
        await setSubject(page,'x3','ECON'); assert.deepEqual(await types(page),['humanities','science','business']);
        await setSubject(page,'x1','ALL'); assert.deepEqual(await types(page),['none','science','business']);
        assert.equal(await details.evaluate(d=>d.open),true); await saved(page,{dateFilter:'NEXT_WEEK',x1:'ALL',x2:'BIO',x3:'ECON',futureFlag:'fictional-kept'});
        assert.equal((await page.evaluate(()=>new Promise(r=>chrome.storage.local.get('completedHomeworkMap',r)))).completedHomeworkMap['fictional-completed-id'],true);
        // Both sections stay translucent over the same reactive surface in dark mode.
        await page.evaluate(()=>{const e=document.querySelector('input[name=theme][value=dark]');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));});
        await saved(page,{theme:'dark'}); await settle(page);
        const dark=await page.evaluate(()=>({date:getComputedStyle(document.querySelector('#quick-filter-panel .date-content')).backgroundColor,
            subjects:getComputedStyle(document.querySelector('#profile-menu')).backgroundColor, ambient:getComputedStyle(document.querySelector('.subject-ambient')).display}));
        assert.equal(dark.date,'rgba(0, 0, 0, 0)'); assert.equal(dark.subjects,'rgba(0, 0, 0, 0)'); assert.notEqual(dark.ambient,'none');
        if(process.env.BETTERSMS_SCREENSHOT_DIR) await page.locator('.quick-filter-row').screenshot({path:path.join(process.env.BETTERSMS_SCREENSHOT_DIR,'fictional-combined-dark.png')});
        await page.emulateMedia({forcedColors:'active'}); assert.equal(await page.locator('.subject-ambient').evaluate(e=>getComputedStyle(e).display),'none');
        await page.emulateMedia({forcedColors:'none'});
        // Escape closes the menu first, then the inline panel and returns focus.
        await page.locator('#profile-x3-glass-trigger').click();
        await page.keyboard.press('Escape'); await page.locator('#better-sms-subject-picker').waitFor({state:'hidden'});
        assert.equal(await details.evaluate(d=>d.open),true);
        await page.keyboard.press('Escape'); await settle(page);
        assert.equal(await details.evaluate(d=>d.open),false); assert.equal(await summary.evaluate(e=>document.activeElement===e),true);
        assert.deepEqual(errors,[]);
        console.log('PASS: one inline panel pushes tabs/homework downward; date and subjects share the full reactive three-zone background.');
        console.log('PASS: date and three subject changes stay open, preserve each other, legacy keys, unrelated state and completion tick; Escape closes in order.');
        // Actual preference switch to reduced motion makes the disclosure instant.
        await page.emulateMedia({reducedMotion:'reduce'}); await summary.click();
        assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await page.locator('#quick-filter-panel').evaluate(e=>e.getAnimations().some(a=>a.id==='better-sms-ui-disclosure')),false);
        await summary.click(); assert.equal(await details.evaluate(d=>d.open),false);
        await page.emulateMedia({reducedMotion:'no-preference'});
        await page.evaluate(()=>{const e=document.getElementById('motion-style');e.value='off';e.dispatchEvent(new Event('change',{bubbles:true}));});
        await saved(page,{motionStyle:'off'}); await summary.click();
        assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await page.locator('#quick-filter-panel').evaluate(e=>e.getAnimations().some(a=>a.id==='better-sms-ui-disclosure')),false);
        await summary.click(); assert.equal(await details.evaluate(d=>d.open),false);
        await page.evaluate(()=>{const s=document.getElementById('motion-style');s.value='slide';s.dispatchEvent(new Event('change',{bubbles:true}));
            const e=document.getElementById('low-performance');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));});
        await saved(page,{motionStyle:'slide',lowPerformance:true}); await summary.click();
        assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await page.locator('#quick-filter-panel').evaluate(e=>e.getAnimations().some(a=>a.id==='better-sms-ui-disclosure')),false);
        await summary.click(); assert.equal(await details.evaluate(d=>d.open),false);
        console.log('PASS: changed disclosure honours reduced motion, off and low-performance preferences; dark and forced colours are legible.');
    } finally {await context.close();}
}
async function narrowAndTouch() {
    const {context,page,errors}=await launch({width:378,height:410},{touch:true});
    try {
        const summary=page.locator('#date-accordion > summary'),details=page.locator('#date-accordion');
        const before=await page.locator('#list-tabs').evaluate(e=>e.offsetTop);
        await page.evaluate(()=>{window.__quickPointer=''; document.querySelector('#date-accordion summary').addEventListener('pointerdown',e=>window.__quickPointer=e.pointerType,{once:true});});
        await summary.tap(); await settle(page); assert.equal(await page.evaluate(()=>window.__quickPointer),'touch');
        assert.equal(await details.evaluate(d=>d.open),true);
        const geometry=await page.evaluate(()=>({
            tabs:document.querySelector('#list-tabs').offsetTop, outer:document.documentElement.scrollWidth, viewport:innerWidth,
            datePosition:getComputedStyle(document.querySelector('#quick-filter-panel .date-content')).position,
            profilePosition:getComputedStyle(document.querySelector('#profile-menu')).position,
            profileOverflow:getComputedStyle(document.querySelector('#profile-menu')).overflowY}));
        assert.ok(geometry.tabs>before+80,JSON.stringify(geometry));
        assert.ok(geometry.outer<=geometry.viewport+1,JSON.stringify(geometry));
        assert.notEqual(geometry.datePosition,'absolute'); assert.notEqual(geometry.profilePosition,'absolute');
        assert.notEqual(geometry.profileOverflow,'auto');
        await setSubject(page,'x1','CHEM',{touch:true}); assert.deepEqual(await types(page),['science','business','humanities']);
        // The last option requires scrolling inside the short floating menu.
        await setSubject(page,'x1','ECON',{touch:true}); assert.deepEqual(await types(page),['business','business','humanities']);
        await page.locator('#quick-filter-panel [data-date-filter="TODAY"]').scrollIntoViewIfNeeded();
        await page.locator('#quick-filter-panel [data-date-filter="TODAY"]').tap(); await saved(page,{dateFilter:'TODAY',x1:'ECON'});
        assert.equal(await details.evaluate(d=>d.open),true);
        await summary.scrollIntoViewIfNeeded(); await summary.tap(); await settle(page); assert.equal(await details.evaluate(d=>d.open),false);
        assert.deepEqual(errors,[]);
        console.log('PASS: 378×410 extension page, genuine touch to expand/date/close, scrolling and subject change without horizontal overflow.');
    } finally {await context.close();}
}
async function fallback() {
    const {context,page,errors}=await launch({width:800,height:600},{fallback:true});
    try {
        const summary=page.locator('#date-accordion > summary'), details=page.locator('#date-accordion');
        await summary.focus(); await page.keyboard.press('Enter');
        assert.equal(await details.evaluate(d=>d.open),true);
        assert.equal(await page.locator('#profile-x1').isVisible(),true);
        assert.equal(await page.locator('#custom-date').isVisible(),true);
        await page.locator('#profile-x1').selectOption('HIST'); await saved(page,{x1:'HIST'});
        await page.locator('#quick-filter-panel [data-date-filter="NEXT_WEEK"]').click(); await saved(page,{x1:'HIST',dateFilter:'NEXT_WEEK'});
        assert.equal(await details.evaluate(d=>d.open),true);
        await page.keyboard.press('Escape'); assert.equal(await details.evaluate(d=>d.open),false);
        // Multiple native open/Escape cycles must not be blocked by stale state.
        for(let i=0;i<2;i++){await summary.focus();await page.keyboard.press('Enter');assert.equal(await details.evaluate(d=>d.open),true);
            await page.keyboard.press('Escape');assert.equal(await details.evaluate(d=>d.open),false);}
        assert.deepEqual(errors,[]);
        console.log('PASS: native details, subject and date controls still work across repeated open/close when enhancements are unavailable.');
    } finally {await context.close();}
    const partial=await launch({width:800,height:600},{fallback:'motion'});
    try {
        const {page,errors}=partial, summary=page.locator('#date-accordion > summary'),details=page.locator('#date-accordion');
        for(let i=0;i<2;i++){
            await summary.click();assert.equal(await details.evaluate(d=>d.open),true);
            await page.locator('#profile-x1-glass-trigger').click();
            await page.locator('#better-sms-subject-picker').waitFor({state:'visible'});
            await summary.click();assert.equal(await details.evaluate(d=>d.open),false);
            await page.locator('#better-sms-subject-picker').waitFor({state:'hidden'});
        }
        assert.deepEqual(errors,[]); console.log('PASS: native disclosure still closes its enhanced subject menu if only the motion helper is unavailable.');
    } finally {await partial.context.close();}
}
(async()=>{try{await main();await narrowAndTouch();await fallback();}finally{fs.rmSync(scratch,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});
