/* Real Chromium regression checks for 1.17 BugFix. All records are fictional;
 * external traffic is blocked. Run with Playwright and xvfb-run. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const calendar = require('../tests/fixtures/calendar-synthetic.js');

const source = path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname, '..'));
const fixture = fs.readFileSync(path.join(source, 'tests/fixtures/sms-synthetic.html'), 'utf8');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bettersms-117-bugfix-'));
const screens = process.env.BETTERSMS_SCREENSHOT_DIR || '';
const date = '2026-10-29', teacher = '示例老師';
const initial = { dateFilter:'ALL', fromDate:date, mathGroup:'ALL', x1:'ALL', x2:'ALL', x3:'ALL',
    viewMode:'tabs', activeTab:'homework', theme:'light', motionStyle:'glass', motionSpeed:'slow', futureFlag:'fictional-kept' };
const idB = `29/10/2026_IAE_Task B_${teacher}`;
const idR1 = `reminder:29/10/2026_MCED_Reminder 1_${teacher}`;
let number = 0;

function records(fromDate) {
    const row = (n, subject, content) => `<tr><td>29/10/2026</td><td>${n}</td><td>${subject}</td><td>${content}</td><td>10 分鐘</td><td>${teacher}</td></tr>`;
    const hw = `<tbody>${row(1,'MCED','Task A')}${row(2,'IAE','Task B')}${row(3,'STEAM','Task C')}${row(4,'English','Task D')}</tbody>`;
    const reminders = `<tbody>${row(1,'MCED','Reminder 1')}${row(2,'IAE','Reminder 2')}</tbody>`;
    let index = 0;
    return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g, () => [hw, reminders][index++] || '<tbody></tbody>')
        .replaceAll('value="2026-10-29"', `value="${fromDate}"`);
}
async function start(viewport, noPopover=false) {
    const profile = path.join(scratch, `profile-${++number}`);
    const context = await chromium.launchPersistentContext(profile, {
        headless:false, viewport, locale:'zh-HK', timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${source}`, `--load-extension=${source}`, '--no-sandbox',
            '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']
    });
    await context.route('**/*', async route => {
        const url = route.request().url();
        if (url.startsWith('chrome-extension:') || url.startsWith('data:')) return route.continue();
        if (!url.startsWith('https://sms.twghlkss.edu.hk/')) return route.abort();
        const request = new URL(url);
        if (request.pathname === '/student/records.php') return route.fulfill({status:200,
            contentType:'text/html; charset=utf-8', body:records(request.searchParams.get('date') || date)});
        if (request.pathname === '/student/detention-calendar.php') return route.fulfill({status:200,
            contentType:'text/html; charset=utf-8', body:calendar.detention(request.searchParams.get('month'))});
        if (request.pathname === '/student/exam-calendar.php') return route.fulfill({status:200,
            contentType:'text/html; charset=utf-8', body:calendar.quiz(request.searchParams.get('month'),{events:[]})});
        return route.abort();
    });
    await context.addInitScript(() => {
        if (location.protocol !== 'chrome-extension:') return;
        const Original = window.Date, fixed = new Original('2026-10-29T02:00:00.000Z').getTime();
        window.Date = class extends Original { constructor(...args) { if (args.length) super(...args); else super(fixed); } static now() { return fixed; } };
    });
    if (noPopover) await context.addInitScript(() => {
        // Simulate the enhancement failing to initialize without changing the
        // source files or altering any stored records.
        Object.defineProperty(globalThis,'BetterSMSCompactPopover',{configurable:true,get:()=>undefined,set:()=>{}});
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout:15000});
    await worker.evaluate(async ({initial, idB, idR1}) => {
        // Wait until the tutorial's first-run initialization has finished.
        for (let n=0; n<200; n++) {
            if ((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1 !== undefined) break;
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        await chrome.storage.local.set({ savedState:initial, completedHomeworkMap:{[idB]:true,[idR1]:true}, betterSmsTutorialV1:'done' });
    }, {initial, idB, idR1});
    const id = new URL(worker.url()).host, page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.locator('#sync-status.synced').waitFor({timeout:15000});
    if (viewport.width < 800) await page.waitForFunction(() => document.documentElement.classList.contains('constrained-screen'));
    // Never expose actual option labels in captures or error output.
    await page.evaluate(() => {
        for (const id of ['profile-math','profile-x1','profile-x2','profile-x3']) {
            const select = document.getElementById(id);
            [...select.options].forEach((option,index) => { option.textContent = index ? `虛構選項 ${index}` : '全部（虛構）'; });
            select.dispatchEvent(new Event('change', {bubbles:true}));
        }
    });
    return {context, page, errors};
}
async function saved(page) { return page.evaluate(() => new Promise(resolve => chrome.storage.local.get(null, resolve))); }
async function waitSaved(page, expected) {
    await page.waitForFunction(expected => new Promise(resolve => chrome.storage.local.get('savedState', data => resolve(
        Object.entries(expected).every(([key,value]) => data.savedState?.[key] === value)))), expected);
}
async function settings(page) {
    const panel = page.locator('#settings-panel');
    if (await panel.isHidden()) await page.locator('#settings-button').click();
    await panel.waitFor({state:'visible'});
}
async function closeSettings(page) {
    if (await page.locator('#settings-panel').isVisible()) await page.locator('#settings-close').click();
    await page.locator('#settings-panel').waitFor({state:'hidden'});
}
async function clickTab(page, name) {
    await page.locator(`#tab-${name}`).click();
    await page.locator(`#tab-${name}[aria-selected="true"]`).waitFor();
}
async function order(page, id) { return page.locator(`#${id} .hw-card .content`).allTextContents(); }
async function screenshot(page,name) {
    if (!screens) return;
    fs.mkdirSync(screens,{recursive:true});
    await page.screenshot({path:path.join(screens,name)});
}

async function checkHeader(page) {
    const result = await page.evaluate(() => {
        let spacer = document.querySelector('#fictional-scroll-spacer');
        if (!spacer) { spacer = document.createElement('div'); spacer.id = 'fictional-scroll-spacer'; spacer.style.height = '1500px'; document.body.append(spacer); }
        const title=document.querySelector('#brand-title'), sync=document.querySelector('#sync-info-button'), refresh=document.querySelector('#refresh');
        const points=[],bad=[];let baseline=null;
        for(let y=0;y<=180;y+=5){
            document.body.scrollTop=y;
            const a=title.getBoundingClientRect(),b=sync.getBoundingClientRect(),c=refresh.getBoundingClientRect();
            const current=[a.top,b.top,c.top];if(baseline===null)baseline=current;
            for(const [i,node] of [title,sync,refresh].entries()){
                const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
                if(!hit||!node.contains(hit)||Math.abs(current[i]-baseline[i])>1)bad.push({scroll:y,id:node.id,hit:hit?.id||''});
            }
            if(!(b.top>=a.bottom-1))bad.push({scroll:y,issue:'sync is not below title'});
            points.push(document.body.scrollTop);
        }
        document.body.scrollTop=0;return {points,bad};
    });
    assert.ok(Math.max(...result.points)>=150,'sticky-header test failed to scroll');
    assert.deepEqual(result.bad, [], 'title, sync or refresh moved or became obscured while scrolling');
}

async function main() {
    const app = await start({width:800,height:600}), {page,context} = app;
    try {
        const manifest = await page.evaluate(() => chrome.runtime.getManifest());
        assert.equal(manifest.version,'1.17.1');assert.equal(manifest.version_name,'BetterSMS 1.17 BugFix');
        const title = page.locator('#brand-title');
        assert.equal(await title.textContent(),'Better.SMS');assert.equal(await title.getAttribute('title'),null);
        assert.equal(await page.getByRole('heading',{name:'BetterSMS 1.17 BugFix',exact:true}).count(),1);
        assert.equal(await page.locator('.author').count(),0);
        const tip=page.locator('#brand-version-info');assert.equal(await tip.isHidden(),true);
        await title.hover();await tip.waitFor({state:'visible'});assert.equal(await tip.textContent(),'BetterSMS 1.17 BugFix');
        await screenshot(page,'fictional-version-tooltip.png');
        await page.mouse.move(790,590);await tip.waitFor({state:'hidden'});
        // Keyboard focus, Enter, Escape and hover-only Escape must all work;
        // dismissing a hover-only tip must not steal an unrelated focus.
        await title.focus();await tip.waitFor({state:'visible'});await page.keyboard.press('Escape');
        assert.equal(await tip.isHidden(),true);assert.equal(await title.evaluate(el=>document.activeElement===el),true);
        await page.keyboard.press('Enter');await tip.waitFor({state:'visible'});await page.keyboard.press('Escape');
        await tip.waitFor({state:'hidden'});
        await page.locator('#refresh').focus();await title.hover();await tip.waitFor({state:'visible'});
        await page.keyboard.press('Escape');assert.equal(await tip.isHidden(),true);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'refresh');await page.mouse.move(790,590);
        // Drive real touch events, rather than just calling click() in script.
        const cdp=await context.newCDPSession(page);
        try {
            await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
            const r=await title.boundingBox();const x=r.x+r.width/2,y=r.y+r.height/2;
            const tap=async(x,y)=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
                await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
            await tap(x,y);await tip.waitFor({state:'visible'});
            await tap(x,y);await tip.waitFor({state:'hidden'});
            await tap(x,y);await tip.waitFor({state:'visible'});await tap(400,550);await tip.waitFor({state:'hidden'});
        } finally { await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach(); }
        await page.evaluate(() => { for (let n=0;n<12;n++) document.querySelector('#brand-title').click(); });
        assert.equal(await title.textContent(),'Better.SMS');
        await checkHeader(page);
        if (screens) { await page.evaluate(() => { document.body.scrollTop=40; });await screenshot(page,'fictional-header-scrolled.png');
            await page.evaluate(() => { document.body.scrollTop=0; }); }
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'visible'});
        assert.equal(await page.locator('#open-sms').isVisible(),true);
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'hidden'});
        console.log('PASS: immediate custom version popover, removed title easter egg, title and sync controls stay pinned');

        assert.deepEqual(await order(page,'hw-list'),['Task A','Task C','Task D','Task B']);
        assert.deepEqual(await order(page,'reminder-list'),['Reminder 1','Reminder 2']);
        const card = content => page.locator('#hw-list .hw-card').filter({hasText:content});
        const checkC = card('Task C').locator('.hw-checkbox');await checkC.focus();
        const beforeScroll = await page.evaluate(() => document.body.scrollTop);
        await page.keyboard.press('Space');
        assert.deepEqual(await order(page,'hw-list'),['Task A','Task D','Task B','Task C']);
        assert.equal(await checkC.evaluate(el => document.activeElement === el),true);
        assert.equal(await page.evaluate(() => document.body.scrollTop),beforeScroll);
        assert.equal(await card('Task C').locator('.completion-badge').isVisible(),true);
        const checkB = card('Task B').locator('.hw-checkbox');await checkB.focus();await page.keyboard.press('Space');
        assert.deepEqual(await order(page,'hw-list'),['Task A','Task B','Task D','Task C']);
        assert.equal(await checkB.evaluate(el => document.activeElement === el),true);
        await clickTab(page,'reminders');await page.locator('#reminder-list .hw-card').filter({hasText:'Reminder 2'}).locator('.hw-checkbox').check();
        assert.deepEqual(await order(page,'reminder-list'),['Reminder 1','Reminder 2']);
        await clickTab(page,'homework');
        assert.deepEqual(await order(page,'hw-list'),['Task A','Task B','Task D','Task C']);
        console.log('PASS: stable immediate homework ordering, keyboard focus, persisted completion and unchanged reminder ordering');

        const beforeGlass = await page.locator('#liquid-glass-indicator').evaluate(el => getComputedStyle(el).backdropFilter);
        const beforeCard = await page.locator('#hw-list .hw-card').first().evaluate(el => getComputedStyle(el).backdropFilter);
        assert.match(beforeGlass,/better-sms-liquid-lens/);assert.match(beforeCard,/blur/);
        await settings(page);
        assert.equal(await page.locator('#motion-style option[value="glass"]').textContent(),'液態玻璃');
        const canceled = await page.evaluate(() => {
            const target = document.querySelector('#motion-preview-card');
            const owned = BetterSMSMotion.play(target,{style:'glass',speed:'slow',id:'better-sms-motion-preview'}).animation;
            const external = target.animate([{opacity:1},{opacity:.9}],{duration:5000});external.id = 'external-sample';
            document.querySelector('#low-performance').click();
            const result = {owned:owned.playState,external:external.playState,flag:document.documentElement.dataset.lowPerformance,
                style:document.querySelector('#motion-style').value,speed:document.querySelector('#motion-speed').value};
            external.cancel();return result;
        });
        assert.deepEqual(canceled,{owned:'idle',external:'running',flag:'true',style:'glass',speed:'0'});
        await waitSaved(page,{lowPerformance:true,motionStyle:'glass',motionSpeed:'slow',futureFlag:'fictional-kept'});
        assert.match(await page.locator('#motion-status').textContent(),/低性能模式已開啟/);
        await screenshot(page,'fictional-settings-low.png');
        const values = await page.evaluate(() => ({
            reduced:BetterSMSMotion.reducedMotion(),
            glass:getComputedStyle(document.querySelector('#liquid-glass-indicator')).backdropFilter,
            card:getComputedStyle(document.querySelector('#hw-list .hw-card')).backdropFilter,
            transition:getComputedStyle(document.querySelector('#motion-preview-button')).transitionDuration,
            animation:getComputedStyle(document.querySelector('#motion-preview-button')).animationName
        }));
        assert.equal(values.reduced,true);assert.equal(values.glass,beforeGlass);assert.equal(values.card,beforeCard);
        assert.equal(values.transition,'0s');assert.equal(values.animation,'none');
        await page.locator('#motion-preview-button').click();
        assert.match(await page.locator('#motion-status').textContent(),/低性能模式已開啟/);
        await closeSettings(page);
        const quiet = await page.evaluate(() => {
            document.querySelector('#date-accordion > summary').click();
            const open = document.querySelector('#date-accordion').open;
            document.querySelector('#date-accordion > summary').click();
            document.querySelector('#profile-accordion > summary').click();
            const profileOpen = document.querySelector('#profile-accordion').open;
            document.querySelector('#profile-accordion > summary').click();
            return {open,profileOpen,ids:document.getAnimations().map(a=>a.id).filter(id=>id.startsWith('better-sms-'))};
        });
        assert.equal(quiet.open,true);assert.equal(quiet.profileOpen,true);assert.deepEqual(quiet.ids,[]);
        await clickTab(page,'analysis');assert.equal(await page.locator('#analysis-total').textContent(),'30 分鐘');
        await clickTab(page,'calendar');await page.locator('#calendar-content .calendar-grid').waitFor({timeout:15000});
        await page.locator('#calendar-quiz').click();await page.locator('#calendar-quiz[aria-pressed="true"]').waitFor();
        assert.equal(await page.locator('.calendar-mode').evaluate(el=>getComputedStyle(el,'::before').transitionDuration),'0s');
        await page.locator('#calendar-month-picker-trigger').click();
        const datePicker=page.locator('#better-sms-date-picker');await datePicker.waitFor({state:'visible'});
        assert.match(await datePicker.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        assert.equal(await datePicker.evaluate(el=>el.getAnimations().some(a=>a.id.startsWith('better-sms-'))),false);
        await page.keyboard.press('Escape');await datePicker.waitFor({state:'hidden'});
        await settings(page);await page.locator('#motion-style-glass-trigger').click();
        const chooser=page.locator('#better-sms-subject-picker');await chooser.waitFor({state:'visible'});
        assert.match(await chooser.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        assert.equal(await chooser.evaluate(el=>el.getAnimations().some(a=>a.id.startsWith('better-sms-'))),false);
        await page.keyboard.press('Escape');await chooser.waitFor({state:'hidden'});
        await page.locator('#tutorial-replay').click();await page.locator('#tutorial-layer').waitFor({state:'visible'});
        assert.equal(await page.locator('#tutorial-card').evaluate(el=>getComputedStyle(el).animationName),'none');
        for(let i=0;i<6;i++)await page.locator('#tutorial-next').click();
        assert.equal(await page.locator('#tutorial-layer').isHidden(),true);
        await page.evaluate(() => { document.body.scrollTop=0; });await clickTab(page,'homework');
        const active = await page.locator('#tab-homework').boundingBox(), next = await page.locator('#tab-reminders').boundingBox();
        const transform = await page.locator('#liquid-glass-indicator').evaluate(el=>el.style.transform);
        await page.mouse.move(active.x+active.width/2,active.y+active.height/2);await page.mouse.down();
        await page.mouse.move(next.x+next.width/2,next.y+next.height/2,{steps:6});
        assert.equal(await page.locator('#liquid-glass-indicator').evaluate(el=>el.style.transform),transform);
        await page.mouse.up();await page.locator('#tab-reminders[aria-selected="true"]').waitFor();
        assert.notEqual(await page.locator('#liquid-glass-indicator').evaluate(el=>el.style.transform),transform);
        await page.reload();await page.locator('#sync-status.synced').waitFor({timeout:15000});
        assert.equal(await page.locator('#low-performance').isChecked(),true);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.lowPerformance),'true');
        await clickTab(page,'homework');assert.deepEqual(await order(page,'hw-list'),['Task A','Task B','Task D','Task C']);
        await settings(page);await page.locator('#low-performance').uncheck();await waitSaved(page,{lowPerformance:false,motionStyle:'glass',motionSpeed:'slow'});
        const restored = await page.evaluate(() => {
            const result=BetterSMSMotion.play(document.querySelector('#motion-preview-card'),{style:'glass',speed:'slow'});
            const duration=result.animation?.effect.getTiming().duration;result.animation?.cancel();
            return {played:result.played,duration,reduced:BetterSMSMotion.reducedMotion()};
        });
        assert.deepEqual(restored,{played:true,duration:520,reduced:false});
        const after = await saved(page);assert.equal(after.savedState.futureFlag,'fictional-kept');
        assert.equal(after.completedHomeworkMap[idR1],true);assert.equal(after.completedHomeworkMap[idB],undefined);
        assert.deepEqual(app.errors,[]);
        console.log('PASS: low performance suppresses CSS, Web Animations, feedback and moving glass while retaining appearance, settings and gestures');
    } finally { await context.close(); }
}
async function tiny() {
    const app = await start({width:240,height:240}), {page,context} = app;
    try {
        await checkHeader(page);
        const stress=await page.evaluate(() => {
            const nav=document.querySelector('#header-breadcrumb'),label=document.querySelector('#breadcrumb-page'),count=document.querySelector('#total-count');
            const before=[label.textContent,count.textContent];label.textContent='功課＋提醒';count.textContent='9999 項';
            const box=nav.getBoundingClientRect(),badge=count.getBoundingClientRect();
            label.textContent=before[0];count.textContent=before[1];return {left:box.left,right:box.right,badgeRight:badge.right,width:innerWidth};
        });
        assert.ok(stress.left>=0&&stress.right<=stress.width+1&&stress.badgeRight<=stress.width+1,JSON.stringify(stress));
        await screenshot(page,'fictional-header-240.png');
        await page.locator('#brand-title').hover();await page.locator('#brand-version-info').waitFor({state:'visible'});
        await screenshot(page,'fictional-version-240.png');
        await page.mouse.move(235,235);await page.locator('#brand-version-info').waitFor({state:'hidden'});
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'visible'});
        const syncBounds=await page.locator('#sync-details').boundingBox();
        assert.ok(syncBounds.x>=0&&syncBounds.y>=0&&syncBounds.x+syncBounds.width<=241&&syncBounds.y+syncBounds.height<=241);
        await page.locator('#open-sms').scrollIntoViewIfNeeded();assert.equal(await page.locator('#open-sms').isVisible(),true);
        await page.locator('#sync-info-button').click();await page.locator('#sync-details').waitFor({state:'hidden'});
        // The real pointer must be able to reach every tab on a tiny screen;
        // no forced clicks that could hide an overlapping settings button.
        for(const [tab,label,count] of [['homework','功課','4 項'],['reminders','提醒','2 項'],
            ['analysis','時間分析','3 項'],['calendar','月曆・留堂','0 項']]) {
            await page.locator(`#tab-${tab}`).click({timeout:5000});
            await page.waitForFunction(({label,count})=>document.querySelector('#breadcrumb-page').textContent===label &&
                document.querySelector('#total-count').textContent===count,{label,count},{timeout:6000});
            await checkHeader(page);
        }
        await settings(page);const low=page.locator('#low-performance');await low.scrollIntoViewIfNeeded();await low.check();
        await waitSaved(page,{lowPerformance:true,motionStyle:'glass',motionSpeed:'slow'});
        assert.equal(await page.evaluate(() => document.documentElement.dataset.lowPerformance),'true');
        const positions=await page.evaluate(() => {
            const header=document.querySelector('.header').getBoundingClientRect(),panel=document.querySelector('#settings-panel').getBoundingClientRect();
            const sync=document.querySelector('#sync-info-button'),r=sync.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return {headerBottom:header.bottom,panelTop:panel.top,syncUsable:!!hit&&sync.contains(hit)};
        });
        assert.ok(positions.panelTop>=positions.headerBottom-1,JSON.stringify(positions));assert.equal(positions.syncUsable,true);
        await screenshot(page,'fictional-settings-low-240.png');
        assert.deepEqual(app.errors,[]);
        console.log('PASS: 240×240 sticky header, sync details and low-performance setting');
    } finally { await context.close(); }
}
async function fallback() {
    const app=await start({width:800,height:600},true),{page,context}=app;
    try {
        const title=page.locator('#brand-title'),tip=page.locator('#brand-version-info');
        assert.equal(await page.locator('#brand-title-group').evaluate(el=>el.classList.contains('is-fallback')),true);
        assert.equal(await tip.isHidden(),true);await title.hover();await tip.waitFor({state:'visible'});
        assert.equal(await tip.textContent(),'BetterSMS 1.17 BugFix');
        await page.mouse.move(790,590);await tip.waitFor({state:'hidden'});
        await title.focus();await tip.waitFor({state:'visible'});await page.locator('#refresh').focus();await tip.waitFor({state:'hidden'});
        const trigger=page.locator('#sync-info-button'),details=page.locator('#sync-details');
        assert.equal(await details.isHidden(),true);assert.equal(await trigger.isDisabled(),false);
        await trigger.hover();await details.waitFor({state:'visible'});await page.mouse.move(790,590);await details.waitFor({state:'hidden'});
        await trigger.focus();await details.waitFor({state:'visible'});await page.locator('#refresh').focus();await details.waitFor({state:'hidden'});
        await checkHeader(page);
        assert.deepEqual(app.errors,[]);console.log('PASS: CSS version and sync hover/focus fallback without popover enhancement');
    } finally {await context.close();}
}
async function fallbackTiny() {
    const app=await start({width:240,height:240},true),{page,context}=app;
    try {
        await checkHeader(page);
        await page.locator('#sync-info-button').focus();await page.locator('#sync-details').waitFor({state:'visible'});
        const box=await page.locator('#sync-details').boundingBox();
        assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=241&&box.y+box.height<=241);
        await page.locator('#refresh').focus();await page.locator('#sync-details').waitFor({state:'hidden'});
        for(const tab of ['homework','reminders','analysis','calendar'])await page.locator(`#tab-${tab}`).click({timeout:5000});
        await checkHeader(page);assert.deepEqual(app.errors,[]);
        console.log('PASS: 240×240 fallback keeps both header rows and all tabs accessible');
    } finally {await context.close();}
}
(async () => {
    try { await main();await tiny();await fallback();await fallbackTiny();console.log('ALL 1.17 BUGFIX CHROMIUM CHECKS PASSED'); }
    finally { fs.rmSync(scratch,{recursive:true,force:true}); }
})().catch(error => { console.error('BUGFIX CHECK FAILED:',error.stack || error.message);process.exitCode=1; });
