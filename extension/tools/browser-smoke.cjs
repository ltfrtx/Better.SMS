/* Optional browser integration test. Uses only fictional fixtures and blocks
 * all real HTTP traffic. Requires Playwright Chromium and a graphical display
 * (on Linux, run with xvfb-run). Set BETTERSMS_OLD_EXTENSIONS to colon-separated
 * paths of old unpacked versions to test real same-ID Chrome updates. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const calendar = require('../tests/fixtures/calendar-synthetic.js');

const source = path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname, '..'));
const fixture = fs.readFileSync(path.join(source, 'tests/fixtures/sms-synthetic.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(source, 'manifest.json'), 'utf8'));
const version = manifest.version, versionName = manifest.version_name || version;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bettersms-browser-'));
const screens = process.env.BETTERSMS_SCREENSHOT_DIR || '';
const oldExtensions = (process.env.BETTERSMS_OLD_EXTENSIONS || '').split(path.delimiter).filter(Boolean);
const fixedDate = '2026-10-29';
const fictionalTeacher = '示例老師';
const fictionalName = '虛構閱讀練習';
const completedId = `29/10/2026_English_${fictionalName}_${fictionalTeacher}`;
const originalState = {
    dateFilter:'ALL', fromDate:fixedDate, mathGroup:'ALL', x1:'ALL', x2:'ALL', x3:'ALL',
    viewMode:'tabs', activeTab:'homework', theme:'light', futureFlag:'fictional-preserved-value'
};
let contextCount = 0;

function fakeRecords(date) {
    const hw = `<tbody>
      <tr><td>29/10/2026</td><td>1</td><td>English</td><td>${fictionalName}</td><td>20 分鐘</td><td>${fictionalTeacher}</td></tr>
      <tr><td>30/10/2026</td><td>2</td><td>中文</td><td>虛構寫作練習</td><td>15 分鐘</td><td>${fictionalTeacher}</td></tr>
    </tbody>`;
    const reminders = `<tbody><tr><td>29/10/2026</td><td>1</td><td>English</td><td>虛構提示</td><td>5 分鐘</td><td>${fictionalTeacher}</td></tr></tbody>`;
    let index = 0;
    return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g, () => [hw, reminders][index++] || '<tbody></tbody>')
        .replaceAll('value="2026-10-29"', `value="${date}"`);
}

async function launch(extension, viewport = {width:800, height:600}) {
    const dir = path.join(scratch, `profile-${++contextCount}`);
    const context = await chromium.launchPersistentContext(dir, {
        headless:false, viewport, locale:'zh-HK', timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
            '--no-sandbox', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']
    });
    await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith('https://sms.twghlkss.edu.hk/')) {
            if (/^https?:/i.test(url)) return route.abort();
            return route.continue();
        }
        const request = new URL(url);
        let body = '';
        if (request.pathname === '/student/records.php') {
            body = fakeRecords(request.searchParams.get('date') || fixedDate);
        } else if (request.pathname === '/student/detention-calendar.php') {
            body = calendar.detention(request.searchParams.get('month'));
        } else if (request.pathname === '/student/exam-calendar.php') {
            body = calendar.quiz(request.searchParams.get('month'), { events:[
                { day:2, subject:'English', title:'Fictional quiz', category:'Quiz · Core', author:'Added by EXAMPLE', notes:'Fictional practice' }
            ] });
        } else return route.abort();
        return route.fulfill({status:200, contentType:'text/html; charset=utf-8', body});
    });
    await context.addInitScript(() => {
        // Keep fictional records and relative date filters deterministic.
        if (location.protocol === 'chrome-extension:') {
            const RealDate = window.Date, fixed = new RealDate('2026-10-29T02:00:00.000Z').getTime();
            window.Date = class FixedDate extends RealDate {
                constructor(...args) { if (args.length) super(...args); else super(fixed); }
                static now() { return fixed; }
            };
        }
        window.__betterSmsAnimationLog = [];
        const original = Element.prototype.animate;
        if (typeof original === 'function') Element.prototype.animate = function(frames, timing) {
            window.__betterSmsAnimationLog.push({elementId:this.id, frames, timing});
            return original.call(this, frames, timing);
        };
    });
    context.__testProfileDir = dir;
    return context;
}

async function workerFor(context) {
    return context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout:15000});
}
async function stableStorage(page, expected) {
    await page.waitForFunction(expected => new Promise(resolve => {
        chrome.storage.local.get(null, data => {
            const saved = Object.entries(expected.saved || {}).every(([key,value]) => data.savedState && data.savedState[key] === value);
            const tutorial = expected.tutorial === undefined || data.betterSmsTutorialV1 === expected.tutorial;
            resolve(saved && tutorial);
        });
    }), expected, {timeout:10000});
}
async function currentStorage(page) {
    return page.evaluate(() => new Promise(resolve => chrome.storage.local.get(null, resolve)));
}
async function settings(page) {
    if (await page.locator('#settings-panel').isHidden()) await page.locator('#settings-button').click();
    await page.locator('#motion-style').waitFor({state:'visible'});
}
async function closeSettings(page) {
    if (await page.locator('#settings-panel').isVisible()) await page.locator('#settings-close').click();
}
const speedPosition = {slow:'0', normal:'1', fast:'2'};
async function setSpeed(page, speed) {
    const value = speedPosition[speed];
    assert.notEqual(value, undefined);
    await page.locator('#motion-speed').evaluate((slider, position) => {
        slider.value = position;
        slider.dispatchEvent(new Event('input', {bubbles:true}));
        slider.dispatchEvent(new Event('change', {bubbles:true}));
    }, value);
}
async function waitSynced(page) { await page.locator('#sync-status.synced').waitFor({state:'visible', timeout:15000}); }
async function screenshot(page, name) {
    if (!screens) return;
    fs.mkdirSync(screens, {recursive:true});
    await page.screenshot({path:path.join(screens, name), timeout:12000});
}

async function checkSpeedSlider(page) {
    await settings(page);
    await page.locator('#motion-style').selectOption('slide');
    const slider = page.locator('#motion-speed');
    await slider.scrollIntoViewIfNeeded();
    await slider.focus();
    for (const [key, position, speed, label] of [
        ['Home','0','slow','慢'], ['ArrowRight','1','normal','中'], ['End','2','fast','快']
    ]) {
        await page.keyboard.press(key);
        await stableStorage(page, {saved:{motionStyle:'slide', motionSpeed:speed}});
        assert.equal(await slider.inputValue(),position);
        assert.equal(await slider.getAttribute('aria-valuetext'),label);
        assert.equal(await page.locator('#motion-speed-value').textContent(),label);
    }
    const r = await slider.boundingBox();
    await page.mouse.move(r.x + r.width - 7, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + 7, r.y + r.height / 2, {steps:8});
    await page.mouse.up();
    await stableStorage(page, {saved:{motionStyle:'slide', motionSpeed:'slow'}});
    assert.equal(await slider.inputValue(),'0');
    await setSpeed(page,'normal');
    await stableStorage(page, {saved:{motionStyle:'slide', motionSpeed:'normal'}});
    await screenshot(page,'slider-light.png');
    await closeSettings(page);
    console.log('PASS: three-stop range responds to keyboard and dragging, announces speed and persists');
}

async function verifyProfileMenu(page) {
    const scenarios = [
        {width:800,height:600,theme:'light',style:'slide',speed:'normal',duration:320,name:'wide-light'},
        {width:800,height:600,theme:'dark',style:'fade',speed:'fast',duration:180,name:'wide-dark'},
        {width:320,height:480,theme:'dark',style:'book',speed:'slow',duration:520,name:'narrow-dark'}
    ];
    for (const item of scenarios) {
        await page.setViewportSize({width:item.width,height:item.height});
        await page.waitForTimeout(160);
        await settings(page);
        await page.locator(`input[name="theme"][value="${item.theme}"]`).check();
        await page.locator('#motion-style').selectOption(item.style);
        await setSpeed(page,item.speed);
        await stableStorage(page,{saved:{motionStyle:item.style,motionSpeed:item.speed,theme:item.theme}});
        if (item.name === 'narrow-dark') await screenshot(page,'slider-narrow-dark.png');
        await closeSettings(page);
        await page.evaluate(() => { document.body.scrollTop = 0; });
        await page.locator('#profile-accordion > summary').scrollIntoViewIfNeeded();
        const opening = await page.evaluate(async () => {
            const details=document.querySelector('#profile-accordion'), summary=details.querySelector('summary'), panel=document.querySelector('#profile-menu');
            summary.click();
            const animation=panel.getAnimations().find(a=>a.id==='better-sms-profile-menu');
            if (!animation) return {error:'no menu opening animation'};
            animation.pause(); animation.currentTime=animation.effect.getTiming().duration/2;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const r=panel.getBoundingClientRect(), b=summary.getBoundingClientRect(), select=document.querySelector('#profile-math'), sr=select.getBoundingClientRect();
            const hit=document.elementFromPoint(sr.left+sr.width/2,sr.top+sr.height/2);
            return {duration:animation.effect.getTiming().duration,frames:animation.effect.getKeyframes(),
                open:details.open,expanded:summary.getAttribute('aria-expanded'),inert:panel.hasAttribute('inert'),
                left:r.left,right:r.right,top:r.top,buttonBottom:b.bottom,width:innerWidth,
                hit:hit===select || select.contains(hit),opacity:Number(getComputedStyle(panel).opacity),transform:getComputedStyle(panel).transform};
        });
        assert.ok(!opening.error,opening.error); assert.equal(opening.duration,item.duration);
        assert.equal(opening.open,true); assert.equal(opening.expanded,'true'); assert.equal(opening.inert,false);
        assert.equal(Number(opening.frames[0].opacity),0); assert.equal(Number(opening.frames.at(-1).opacity),1);
        assert.match(opening.frames[0].transform,/translateY/);
        assert.ok(opening.opacity > 0 && opening.opacity < 1); assert.notEqual(opening.transform,'none');
        assert.ok(opening.left>=-1 && opening.right<=opening.width+1,`menu exceeds ${item.name} viewport`);
        assert.ok(opening.top>=opening.buttonBottom-1,`menu overlaps its button in ${item.name}`);
        assert.equal(opening.hit,true,'real menu control not clickable while opening');
        await screenshot(page,`menu-${item.name}-mid.png`);
        await page.locator('#profile-math').selectOption('Gp2');
        await stableStorage(page,{saved:{mathGroup:'Gp2'}});
        await page.locator('#profile-math').selectOption('ALL');
        await stableStorage(page,{saved:{mathGroup:'ALL'}});
        const closing = await page.evaluate(async () => {
            const details=document.querySelector('#profile-accordion'), summary=details.querySelector('summary'), panel=document.querySelector('#profile-menu');
            panel.getAnimations().filter(a=>a.id==='better-sms-profile-menu').forEach(a=>a.finish());
            summary.click();
            const animation=panel.getAnimations().find(a=>a.id==='better-sms-profile-menu' && a.playState!=='idle');
            if (!animation) return {error:'no menu closing animation'};
            animation.pause(); animation.currentTime=animation.effect.getTiming().duration/2;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const r=panel.getBoundingClientRect(), hit=document.elementFromPoint(r.left+r.width/2,r.top+Math.min(r.height/2,40));
            return {duration:animation.effect.getTiming().duration,frames:animation.effect.getKeyframes(),open:details.open,
                expanded:summary.getAttribute('aria-expanded'),inert:panel.hasAttribute('inert'),ariaHidden:panel.getAttribute('aria-hidden'),
                pointer:getComputedStyle(panel).pointerEvents,hitInside:panel.contains(hit)};
        });
        assert.ok(!closing.error,closing.error); assert.equal(closing.duration,item.duration);
        assert.equal(Number(closing.frames.at(-1).opacity),0);
        assert.equal(closing.open,true); assert.equal(closing.expanded,'false');
        assert.equal(closing.inert,true); assert.equal(closing.ariaHidden,'true');
        assert.equal(closing.pointer,'none'); assert.equal(closing.hitInside,false);
        await page.evaluate(() => document.querySelector('#profile-menu').getAnimations().filter(a=>a.id==='better-sms-profile-menu').forEach(a=>a.finish()));
        await page.waitForFunction(()=>!document.querySelector('#profile-accordion').open && !document.querySelector('#profile-menu').hasAttribute('inert'));
    }
    await page.setViewportSize({width:800,height:600});
    await page.waitForTimeout(160);
    await settings(page); await page.locator('input[name="theme"][value="light"]').check();
    await page.locator('#motion-style').selectOption('slide'); await setSpeed(page,'slow'); await closeSettings(page);
    const reversal = await page.evaluate(() => {
        const details=document.querySelector('#profile-accordion'), summary=details.querySelector('summary'), panel=document.querySelector('#profile-menu');
        summary.click(); const first=panel.getAnimations().find(a=>a.id==='better-sms-profile-menu'); first.pause(); first.currentTime=100;
        summary.click(); const second=panel.getAnimations().find(a=>a.id==='better-sms-profile-menu' && a.playState!=='idle'); second.pause(); second.currentTime=90;
        summary.click(); const third=panel.getAnimations().find(a=>a.id==='better-sms-profile-menu' && a.playState!=='idle');
        const result={first:first.playState,second:second.playState,third:third.playState,open:details.open,
            expanded:summary.getAttribute('aria-expanded'),inert:panel.hasAttribute('inert')};
        third.finish(); return result;
    });
    assert.deepEqual(reversal,{first:'idle',second:'idle',third:'running',open:true,expanded:'true',inert:false});
    await page.waitForFunction(()=>!document.querySelector('#profile-menu').getAnimations().some(a=>a.id==='better-sms-profile-menu'));
    await page.locator('#profile-accordion > summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#profile-accordion > summary').getAttribute('aria-expanded'),'false');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#profile-accordion > summary').getAttribute('aria-expanded'),'true');
    await page.evaluate(() => document.querySelector('#profile-menu').getAnimations().filter(a=>a.id==='better-sms-profile-menu').forEach(a=>a.finish()));
    await page.waitForFunction(()=>!document.querySelector('#profile-menu').getAnimations().some(a=>a.id==='better-sms-profile-menu'));
    await page.locator('#profile-accordion > summary').click();
    await page.evaluate(() => document.querySelector('#profile-menu').getAnimations().filter(a=>a.id==='better-sms-profile-menu').forEach(a=>a.finish()));
    await page.waitForFunction(()=>!document.querySelector('#profile-accordion').open);

    await settings(page); await page.locator('#motion-style').selectOption('off'); await closeSettings(page);
    const off=await page.evaluate(()=>{ const d=document.querySelector('#profile-accordion'), s=d.querySelector('summary'), p=document.querySelector('#profile-menu');
        s.click(); const open=d.open, count=p.getAnimations().filter(a=>a.id==='better-sms-profile-menu').length;
        s.click(); return {open,count,closed:!d.open}; });
    assert.deepEqual(off,{open:true,count:0,closed:true});

    await settings(page); await page.locator('#motion-style').selectOption('slide'); await setSpeed(page,'slow'); await closeSettings(page);
    await page.evaluate(()=>{ const s=document.querySelector('#profile-accordion > summary'), p=document.querySelector('#profile-menu');
        s.click(); const a=p.getAnimations().find(x=>x.id==='better-sms-profile-menu'); a.pause(); a.currentTime=120; });
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>document.querySelector('#profile-accordion').open &&
        !document.querySelector('#profile-menu').getAnimations().some(a=>a.id==='better-sms-profile-menu'));
    const reduced=await page.evaluate(()=>{ const d=document.querySelector('#profile-accordion'),s=d.querySelector('summary'),p=document.querySelector('#profile-menu');
        s.click(); const closed=!d.open; s.click(); return {closed,open:d.open,count:p.getAnimations().filter(a=>a.id==='better-sms-profile-menu').length}; });
    assert.deepEqual(reduced,{closed:true,open:true,count:0});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#profile-accordion > summary').click();
    await page.evaluate(()=>{ const a=document.querySelector('#profile-menu').getAnimations().find(x=>x.id==='better-sms-profile-menu'); a.pause(); a.currentTime=120; });
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>!document.querySelector('#profile-accordion').open &&
        !document.querySelector('#profile-menu').getAnimations().some(a=>a.id==='better-sms-profile-menu'));
    await page.emulateMedia({reducedMotion:'no-preference'});
    console.log('PASS: profile menu opening/closing at three speeds, light/dark/narrow, rapid reversal, keyboard, off and reduced motion');
}

async function completeTutorial(page) {
    const before = (await currentStorage(page)).completedHomeworkMap || {};
    for (let step = 1; step <= 6; step++) {
        assert.match(await page.locator('#tutorial-progress').textContent(), new RegExp(`第 ${step} 步，共 6 步`));
        if (step === 3) await page.locator('#tutorial-demo-check').check();
        await page.locator('#tutorial-next').click();
    }
    assert.equal(await page.locator('#tutorial-layer').isHidden(), true);
    assert.deepEqual((await currentStorage(page)).completedHomeworkMap || {}, before);
    await stableStorage(page, {tutorial:'done'});
}

async function nativePopupProbe(context, worker, regularPage, id) {
    const cdp = await context.newCDPSession(regularPage);
    const original = await cdp.send('Target.getTargets');
    const previous = new Set(original.targetInfos.map(t => t.targetId));
    await worker.evaluate(() => chrome.action.openPopup());
    let target;
    for (let n = 0; n < 100; n++) {
        const current = await cdp.send('Target.getTargets');
        target = current.targetInfos.find(t => !previous.has(t.targetId) && t.url === `chrome-extension://${id}/popup.html`);
        if (target) break;
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(target, 'real toolbar action popup not found');
    const { sessionId } = await cdp.send('Target.attachToTarget', {targetId:target.targetId, flatten:false});
    let commandId = 41;
    async function popupCommand(method, params = {}) {
        const current = ++commandId;
        const response = new Promise((resolve, reject) => {
            const timer = setTimeout(() => { cdp.off('Target.receivedMessageFromTarget', handler); reject(new Error('native popup inspection timed out')); }, 6000);
            const handler = event => {
                if (event.sessionId !== sessionId) return;
                const data = JSON.parse(event.message);
                if (data.id !== current) return;
                clearTimeout(timer); cdp.off('Target.receivedMessageFromTarget', handler);
                if (data.error) reject(new Error(`${method}: ${data.error.message}`)); else resolve(data.result);
            };
            cdp.on('Target.receivedMessageFromTarget', handler);
        });
        await cdp.send('Target.sendMessageToTarget', {sessionId, message:JSON.stringify({id:current, method, params})});
        return response;
    }
    try {
        await popupCommand('Page.enable');
        const expression = `new Promise(resolve => setTimeout(() => {
            const button = document.querySelector('#settings-button'); button.click();
            const settings = document.querySelector('#settings-panel'); const r = settings.getBoundingClientRect();
            const before = {width:innerWidth,height:innerHeight,htmlWidth:document.documentElement.scrollWidth,
                open:!settings.hidden,left:r.left,right:r.right,hasControls:!!document.querySelector('#motion-style') && !!document.querySelector('#motion-speed'),speedType:document.querySelector('#motion-speed').type};
            const style = document.querySelector('#motion-style'), speed = document.querySelector('#motion-speed');
            style.value = 'book'; style.dispatchEvent(new Event('change', {bubbles:true}));
            speed.value = '0'; speed.dispatchEvent(new Event('input', {bubbles:true}));
            document.querySelector('#settings-close').click();
            const summary = document.querySelector('#profile-accordion > summary'), menu = document.querySelector('#profile-menu');
            summary.click();
            const menuOpen = menu.getAnimations().find(a => a.id === 'better-sms-profile-menu');
            before.menuDuration = menuOpen && menuOpen.effect.getTiming().duration;
            before.menuExpanded = summary.getAttribute('aria-expanded');
            if (menuOpen) menuOpen.finish();
            summary.click();
            const menuClose = menu.getAnimations().find(a => a.id === 'better-sms-profile-menu' && a.playState !== 'idle');
            before.menuCloseDuration = menuClose && menuClose.effect.getTiming().duration;
            if (menuClose) menuClose.finish();
            setTimeout(() => {
                document.querySelector('#tab-analysis').click();
                const panel = document.querySelector('#analysis-section');
                const animation = panel.getAnimations().find(a => a.id === 'better-sms-tab');
                if (!animation) { resolve({...before, error:'no native book animation'}); return; }
                animation.pause(); animation.currentTime = animation.effect.getTiming().duration / 2;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const nav = document.querySelector('#list-tabs').getBoundingClientRect();
                    const host = document.querySelector('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]');
                    const box = host && host.getBoundingClientRect();
                    const target = document.elementFromPoint(nav.left + nav.width * .5, nav.top + nav.height * .5);
                    resolve({...before, selected:document.querySelector('#tab-analysis').getAttribute('aria-selected'),
                        duration:animation.effect.getTiming().duration, transform:getComputedStyle(panel).transform,
                        overlay:!!host, direction:host && host.dataset.direction, progress:host && host.dataset.progress,
                        overlayTop:box && box.top, tabsBottom:nav.bottom, tabHit:!!target.closest('#list-tabs'),
                        previewLeftovers:document.querySelectorAll('[data-better-sms-book-overlay][data-animation-id="better-sms-motion-preview"]').length});
                }));
            }, 80);
        }, 300))`;
        const data = await popupCommand('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
        assert.ok(!data.exceptionDetails, `native popup evaluation failed: ${JSON.stringify(data.exceptionDetails)}`);
        const result = data.result.value;
        assert.ok(!result.error, result.error);
        assert.ok(result.width >= 240 && result.width <= 800 && result.height >= 200 && result.height <= 600);
        assert.equal(result.open, true); assert.equal(result.hasControls, true);
        assert.equal(result.speedType,'range'); assert.equal(result.menuExpanded,'true');
        assert.equal(result.menuDuration,520); assert.equal(result.menuCloseDuration,520);
        assert.ok(result.left >= -1 && result.right <= result.width + 1);
        assert.ok(result.htmlWidth <= result.width + 1, 'native popup has horizontal overflow');
        assert.equal(result.selected, 'true'); assert.equal(result.duration, 520);
        assert.equal(result.transform, 'none'); assert.equal(result.overlay, true);
        assert.equal(result.direction, 'forward'); assert.ok(Number(result.progress) > .35 && Number(result.progress) < .65);
        assert.ok(result.overlayTop >= result.tabsBottom - .5, 'native popup curl reached its tabs');
        assert.equal(result.tabHit, true); assert.equal(result.previewLeftovers, 0);
        if (screens) {
            fs.mkdirSync(screens, {recursive:true});
            const shot = await popupCommand('Page.captureScreenshot', {format:'png', fromSurface:true});
            fs.writeFileSync(path.join(screens, 'native-popup-book-slow.png'), Buffer.from(shot.data, 'base64'));
        }
    } finally {
        await cdp.send('Target.closeTarget', {targetId:target.targetId}).catch(() => {});
        await cdp.detach();
    }
}

async function measurePressedSummary(page, selector) {
    const summary = page.locator(selector);
    await summary.scrollIntoViewIfNeeded();
    const box = await summary.boundingBox();
    await page.mouse.move(box.x + box.width * .35, box.y + box.height / 2);
    await page.waitForTimeout(200);
    const before = await summary.evaluate(el => {
        const r = el.getBoundingClientRect(); return {left:r.left, width:r.width, background:getComputedStyle(el).backgroundColor, transform:getComputedStyle(el).transform};
    });
    await page.mouse.down();
    await page.waitForTimeout(90);
    const pressed = await summary.evaluate(el => {
        const r = el.getBoundingClientRect(); return {left:r.left, width:r.width, background:getComputedStyle(el).backgroundColor, transform:getComputedStyle(el).transform};
    });
    assert.equal(before.transform, 'none'); assert.equal(pressed.transform, 'none');
    assert.ok(Math.abs(before.left - pressed.left) < .25 && Math.abs(before.width - pressed.width) < .25, 'summary moved when pressed');
    assert.notEqual(before.background, pressed.background, 'summary press has no colour feedback');
    await page.mouse.up();
    assert.equal(await summary.evaluate(el => el.parentElement.open), true);
    const after = await summary.evaluate(el => { const r = el.getBoundingClientRect(); return {left:r.left, width:r.width}; });
    assert.ok(Math.abs(before.left - after.left) < .25 && Math.abs(before.width - after.width) < .25);
}

async function clickAndInspect(page, selector, paneId, freeze = false) {
    return page.evaluate(({selector,paneId,freeze}) => {
        window.__betterSmsAnimationLog.length = 0;
        document.querySelector(selector).click();
        const pane = document.getElementById(paneId);
        const animation = pane.getAnimations().find(a => a.id === 'better-sms-tab');
        if (animation && freeze) { animation.pause(); animation.currentTime = animation.effect.getTiming().duration / 2; }
        const host = document.querySelector('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]');
        const nav = document.querySelector('#list-tabs').getBoundingClientRect();
        const box = host && host.getBoundingClientRect();
        return { selected:document.querySelector(selector).getAttribute('aria-selected'), hidden:pane.hidden,
            animation:animation ? {duration:animation.effect.getTiming().duration, frames:animation.effect.getKeyframes()} : null,
            scene:host ? {direction:host.dataset.direction, top:box.top, bottom:box.bottom, tabsBottom:nav.bottom, liveTransform:getComputedStyle(pane).transform} : null,
            log:window.__betterSmsAnimationLog.map(item => item.elementId) };
    }, {selector,paneId,freeze});
}
function checkFrame(style, result, sign = 1) {
    assert.ok(result.animation, `${style} transition was not played`);
    const frame = result.animation.frames[0], transform = frame.transform;
    if (style === 'book') {
        assert.equal(frame['--better-sms-book-progress'], '0');
        assert.ok(!transform || transform === 'none', 'book must not transform the real panel');
        if (result.scene) {
            assert.equal(result.scene.direction, sign > 0 ? 'forward' : 'backward');
            assert.equal(result.scene.liveTransform, 'none');
            assert.ok(result.scene.top >= result.scene.tabsBottom - .5, 'curl overlaps the tab bar');
        }
    }
    if (style === 'slide') assert.match(transform, sign > 0 ? /translateX\(22px\)/ : /translateX\(-22px\)/);
    if (style === 'fade') assert.match(transform, /translateY\(4px\)/);
}

// Pause the actual slow transition at seven moments. Inspect the clipped
// overlay, hit-testing, selection and real panel geometry in both directions.
async function verifyCurlFrames(page, from, to, paneId, direction, label) {
    await page.evaluate(name => document.getElementById(`tab-${name}`).click(), from);
    await page.waitForTimeout(40);
    const initial = await page.evaluate(({to,paneId}) => {
        document.getElementById(`tab-${to}`).click();
        const pane = document.getElementById(paneId);
        const a = pane.getAnimations().find(item => item.id === 'better-sms-tab');
        if (!a) return null;
        a.pause(); window.__bookGeometryAnimation = a;
        const nav = document.getElementById('list-tabs').getBoundingClientRect();
        return {left:nav.left, top:nav.top, right:nav.right, bottom:nav.bottom};
    }, {to,paneId});
    assert.ok(initial, `${label}: missing slow book animation`);
    let previousProgress = -1;
    for (const fraction of [.08,.20,.35,.50,.65,.80,.94]) {
        await page.evaluate(fraction => { const a = window.__bookGeometryAnimation; a.currentTime = a.effect.getTiming().duration * fraction; }, fraction);
        await page.waitForTimeout(45);
        const measured = await page.evaluate(({paneId,to}) => {
            const pane=document.getElementById(paneId), nav=document.getElementById('list-tabs').getBoundingClientRect();
            const host=document.querySelector('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]');
            if (!host) return null;
            const box=host.getBoundingClientRect(), shadow=host.shadowRoot;
            const hit=document.elementFromPoint(nav.left+nav.width/2,nav.top+nav.height/2);
            const snapshot=shadow.querySelector('[part="page-front"] > :first-child');
            return {nav:{left:nav.left,top:nav.top,right:nav.right,bottom:nav.bottom},
                box:{left:box.left,top:box.top,right:box.right,bottom:box.bottom}, direction:host.dataset.direction,
                progress:Number(host.dataset.progress), liveTransform:getComputedStyle(pane).transform,
                selected:document.getElementById(`tab-${to}`).getAttribute('aria-selected'),
                hostCount:document.querySelectorAll('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]').length,
                hidden:host.getAttribute('aria-hidden'), inert:snapshot && snapshot.inert,
                uniquePanel:document.querySelectorAll(`#${paneId}`).length,
                paneRight:pane.getBoundingClientRect().right, navTransform:getComputedStyle(document.getElementById('list-tabs')).transform,
                clip:shadow.querySelector('[part="page-front"]').style.clipPath,
                path:shadow.querySelector('svg[data-better-sms-curl] path').getAttribute('d'), hitTab:!!hit.closest('#list-tabs')};
        }, {paneId,to});
        assert.ok(measured, `${label}: overlay disappeared at ${fraction}`);
        assert.equal(measured.direction,direction); assert.equal(measured.liveTransform,'none');
        assert.equal(measured.selected,'true'); assert.equal(measured.hidden,'true'); assert.equal(measured.inert,true);
        assert.equal(measured.hostCount,1); assert.equal(measured.uniquePanel,1); assert.equal(measured.hitTab,true);
        assert.ok(measured.box.top >= measured.nav.bottom - .5, `${label}: curl overlaps the tab bar`);
        assert.ok(measured.box.left >= -1 && measured.box.right <= await page.evaluate(() => innerWidth) + 1);
        assert.ok(measured.box.bottom <= await page.evaluate(() => innerHeight) + .5);
        // The browser may add/remove its 15px scrollbar as calendar data
        // arrives. It may resize the row but must never rotate or move it up.
        for (const key of ['left','top','bottom']) assert.ok(Math.abs(measured.nav[key]-initial[key]) < .5, `${label}: tab bar moved: ${key} ${initial[key]} → ${measured.nav[key]}`);
        assert.equal(measured.navTransform,'none');
        assert.ok(Math.abs(measured.box.right-measured.paneRight) < 1, `${label}: curl did not follow the content width`);
        assert.match(measured.clip,/^polygon\(/); assert.match(measured.path,/^M /);
        assert.ok(measured.progress > previousProgress, `${label}: curl progress is not increasing`);
        previousProgress=measured.progress;
        if (screens && [.20,.50,.80].includes(fraction)) await screenshot(page,`curl-${label}-${Math.round(fraction*100)}.png`);
    }
    await page.evaluate(() => window.__bookGeometryAnimation.finish());
    await page.waitForTimeout(40);
    assert.equal(await page.locator('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]').count(),0);
}

async function mainBrowser() {
    const context = await launch(source);
    const errors = [];
    try {
        const worker = await workerFor(context), id = new URL(worker.url()).host;
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`chrome-extension://${id}/popup.html`);
        await page.locator('#tutorial-layer:not([hidden])').waitFor({state:'visible',timeout:15000});
        await completeTutorial(page);
        await page.evaluate(({originalState,completedId}) => chrome.storage.local.set({
            savedState:originalState, completedHomeworkMap:{[completedId]:true}, betterSmsTutorialV1:'done'
        }), {originalState,completedId});
        await page.reload(); await waitSynced(page);
        assert.equal(await page.locator('#hw-list .hw-card').count(), 2);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(), true);
        assert.equal(await page.locator('#motion-style').inputValue(), 'slide');
        assert.equal(await page.locator('#motion-speed').inputValue(), '1');
        await nativePopupProbe(context, worker, page, id);
        console.log('PASS: real toolbar popup, fresh six-step tutorial and fictional completion');

        await measurePressedSummary(page, '#date-accordion > summary');
        await page.locator('#date-accordion .date-btn[data-date-filter="TODAY"]').click();
        assert.equal(await page.locator('#date-filter-summary').textContent(), '今天');
        assert.equal(await page.locator('#analysis-date-summary').textContent(), '今天');
        assert.equal(await page.locator('#hw-list .hw-card').count(),1);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        await page.locator('#date-accordion .date-btn[data-date-filter="TOMORROW"]').click();
        assert.equal(await page.locator('#hw-list .hw-card').count(),1);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),false);
        await page.locator('#date-accordion .date-btn[data-date-filter="ALL"]').click();
        assert.equal(await page.locator('#hw-list .hw-card').count(),2);
        await page.locator('#date-accordion > summary').click();
        await page.locator('#tab-analysis').click();
        await measurePressedSummary(page, '#analysis-date-accordion > summary');
        await page.locator('#analysis-date-accordion .date-btn[data-date-filter="TODAY"]').click();
        assert.equal(await page.locator('#date-filter-summary').textContent(), '今天');
        await page.locator('#analysis-date-accordion .date-btn[data-date-filter="ALL"]').click();
        await page.locator('#analysis-date-accordion > summary').click();
        await page.locator('#tab-homework').click();
        console.log('PASS: both date summaries stay fixed on press, expand and share filter state');

        await checkSpeedSlider(page);
        await verifyProfileMenu(page);

        // Inspect real in-page animation frames with fictional records. The
        // native toolbar action is separately exercised by nativePopupProbe.
        await settings(page);
        await page.locator('#motion-style').selectOption('book');
        await setSpeed(page,'slow');
        await closeSettings(page);
        await verifyCurlFrames(page,'homework','analysis','analysis-section','forward','wide-light-forward');
        await verifyCurlFrames(page,'analysis','homework','homework-section','backward','wide-light-backward');
        await verifyCurlFrames(page,'homework','calendar','calendar-section','forward','wide-calendar-forward');
        await page.locator('#calendar-content .calendar-grid').waitFor({state:'visible'});
        await verifyCurlFrames(page,'calendar','homework','homework-section','backward','wide-calendar-backward');
        await settings(page); await page.locator('input[name="theme"][value="dark"]').check(); await closeSettings(page);
        await verifyCurlFrames(page,'homework','analysis','analysis-section','forward','wide-dark-forward');
        await page.setViewportSize({width:320,height:480}); await page.waitForTimeout(160);
        await verifyCurlFrames(page,'analysis','homework','homework-section','backward','narrow-dark-backward');
        await settings(page); await page.locator('input[name="theme"][value="light"]').check(); await closeSettings(page);
        await page.setViewportSize({width:800,height:600}); await page.waitForTimeout(160);
        console.log('PASS: slow curl is clipped below stationary tabs in both directions, light/dark and narrow; seven frames each');

        await settings(page);
        assert.deepEqual(await page.locator('#motion-style option').allTextContents(), ['翻書頁','左右滑動','柔和淡入','關閉']);
        const slider = page.locator('#motion-speed');
        assert.equal(await slider.getAttribute('type'),'range');
        assert.equal(await slider.getAttribute('min'),'0'); assert.equal(await slider.getAttribute('max'),'2');
        assert.equal(await slider.getAttribute('step'),'1');
        assert.deepEqual(await page.locator('.motion-speed-marks span').allTextContents(), ['慢','中','快']);
        const durations = {fast:180,normal:320,slow:520};
        for (const style of ['book','slide','fade']) {
            for (const [speed,duration] of Object.entries(durations)) {
                await settings(page);
                await page.locator('#motion-style').selectOption(style);
                await setSpeed(page,speed);
                await stableStorage(page, {saved:{motionStyle:style,motionSpeed:speed}});
                const preview = await page.evaluate(() => {
                    document.querySelector('#motion-preview-button').click();
                    const a = document.querySelector('#motion-preview-card').getAnimations().find(x => x.id === 'better-sms-motion-preview');
                    return a && {duration:a.effect.getTiming().duration,frames:a.effect.getKeyframes()};
                });
                assert.ok(preview); assert.equal(preview.duration,duration);
                checkFrame(style, {animation:preview});
                if (style === 'book') {
                    const box = await page.evaluate(() => {
                        const host=document.querySelector('[data-better-sms-book-overlay][data-animation-id="better-sms-motion-preview"]');
                        const card=document.getElementById('motion-preview-card').getBoundingClientRect();
                        const r=host && host.getBoundingClientRect();
                        return host && {z:getComputedStyle(host).zIndex,top:r.top,bottom:r.bottom,cardTop:card.top,cardBottom:card.bottom};
                    });
                    assert.ok(box); assert.equal(box.z,'7');
                    assert.ok(Math.abs(box.top-box.cardTop)<1 && Math.abs(box.bottom-box.cardBottom)<1);
                }
                await closeSettings(page);
                await page.evaluate(() => document.querySelector('#tab-homework').click());
                const freeze = Boolean(screens && speed === 'slow');
                const forward = await clickAndInspect(page,'#tab-reminders','reminders-section',freeze);
                assert.equal(forward.selected,'true'); assert.equal(forward.hidden,false);
                assert.equal(forward.animation.duration,duration); checkFrame(style,forward,1);
                if (freeze) {
                    await screenshot(page,`${style}-mid.png`);
                    await page.evaluate(() => document.querySelector('#reminders-section').getAnimations().filter(a=>a.id==='better-sms-tab').forEach(a=>a.finish()));
                }
                const backwards = await clickAndInspect(page,'#tab-homework','homework-section');
                assert.equal(backwards.selected,'true'); assert.equal(backwards.hidden,false);
                assert.equal(backwards.animation.duration,duration); checkFrame(style,backwards,-1);
                await stableStorage(page, {saved:{motionStyle:style,motionSpeed:speed,activeTab:'homework'}});
                await page.reload(); await waitSynced(page);
                assert.equal(await page.locator('#motion-style').inputValue(),style);
                assert.equal(await page.locator('#motion-speed').inputValue(),speedPosition[speed]);
                assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
            }
            console.log(`PASS: ${style}, three speeds, both directions, preview and saved settings`);
        }

        await settings(page);
        await page.locator('#motion-style').selectOption('off');
        assert.equal(await page.locator('#motion-speed').isDisabled(),true);
        await closeSettings(page);
        const off = await clickAndInspect(page,'#tab-reminders','reminders-section');
        assert.equal(off.animation,null); assert.ok(off.log.includes('tab-reminders'), 'button click feedback missing when tabs are off');
        await stableStorage(page, {saved:{motionStyle:'off',motionSpeed:'slow',activeTab:'reminders'}});
        await page.reload(); await waitSynced(page);
        assert.equal(await page.locator('#motion-style').inputValue(),'off');
        assert.equal(await page.locator('#motion-speed').inputValue(),'0');
        console.log('PASS: transition off persists while button feedback remains');

        await settings(page);
        await page.locator('#motion-style').selectOption('book');
        await setSpeed(page,'slow');
        await closeSettings(page);
        await page.evaluate(() => document.querySelector('#tab-homework').click());
        const beforeReduce = await clickAndInspect(page,'#tab-reminders','reminders-section',true);
        assert.ok(beforeReduce.animation);
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches &&
            !document.getAnimations().some(a => ['better-sms-tab','better-sms-click','better-sms-motion-preview'].includes(a.id)));
        assert.equal(await page.locator('[data-better-sms-book-overlay]').count(),0);
        const reduced = await clickAndInspect(page,'#tab-homework','homework-section');
        assert.equal(reduced.animation,null); assert.equal(reduced.log.includes('tab-homework'),false);
        await settings(page);
        await page.locator('#motion-preview-button').click();
        assert.match(await page.locator('#motion-status').textContent(),/系統已設定減少動態/);
        await closeSettings(page);
        await page.emulateMedia({reducedMotion:'no-preference'});
        await page.waitForFunction(() => document.querySelector('#motion-status').textContent.includes('跟隨系統'));
        const resumed = await clickAndInspect(page,'#tab-reminders','reminders-section');
        checkFrame('book',resumed,1);
        console.log('PASS: reduced motion interrupts active effects and normal motion resumes');

        await settings(page);
        await page.locator('input[name="view-mode"][value="stacked"]').check();
        await closeSettings(page);
        await page.evaluate(() => document.querySelector('#tab-analysis').click());
        const stacked = await clickAndInspect(page,'#tab-homework','lists-panel');
        checkFrame('book',stacked,-1);
        assert.equal(await page.locator('#tab-reminders').isHidden(),true);
        assert.equal(await page.locator('#homework-section').isVisible(),true);
        assert.equal(await page.locator('#reminders-section').isVisible(),true);
        await settings(page);
        await page.locator('input[name="view-mode"][value="tabs"]').check();
        await closeSettings(page);
        const rapid = await page.evaluate(() => {
            ['calendar','reminders','analysis','homework'].forEach(name => document.getElementById(`tab-${name}`).click());
            const ids = ['lists-panel','homework-section','reminders-section','analysis-section','calendar-section'];
            return { selected:document.querySelector('[role="tab"][aria-selected="true"]').id,
                active:ids.flatMap(id => document.getElementById(id).getAnimations().filter(a=>a.id==='better-sms-tab').map(()=>id)),
                overlays:document.querySelectorAll('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]').length };
        });
        assert.equal(rapid.selected,'tab-homework'); assert.deepEqual(rapid.active,['homework-section']);
        assert.equal(rapid.overlays,1, 'exactly one curl overlay should exist at the time of rapid switching');
        await page.locator('#tab-homework').focus(); await page.keyboard.press('ArrowRight');
        assert.equal(await page.locator('#tab-reminders').getAttribute('aria-selected'),'true');
        assert.equal(await page.evaluate(() => document.activeElement.id),'tab-reminders');
        await page.keyboard.press('End'); assert.equal(await page.locator('#tab-calendar').getAttribute('aria-selected'),'true');
        await page.keyboard.press('Home'); assert.equal(await page.locator('#tab-homework').getAttribute('aria-selected'),'true');
        console.log('PASS: stacked mode, rapid tab switching and keyboard navigation');

        // A quick click on the new page interrupts the visual copy, then the
        // native control still receives the same click.
        await page.evaluate(() => document.querySelector('#tab-analysis').click());
        await page.locator('#analysis-date-accordion > summary').click();
        assert.equal(await page.locator('#analysis-date-accordion').evaluate(el => el.open),true);
        assert.equal(await page.locator('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]').count(),0);
        await page.locator('#analysis-date-accordion > summary').click();
        console.log('PASS: interaction during a curl immediately reveals the live control and is not lost');

        await page.locator('#tab-calendar').click();
        assert.doesNotMatch(await page.locator('#tab-calendar').textContent(),/Beta|正在適配/i);
        assert.doesNotMatch(await page.locator('#calendar-section').textContent(),/Beta|正在適配/i);
        await page.locator('#calendar-content .calendar-grid').waitFor({state:'visible'});
        await page.locator('#calendar-quiz').click();
        await page.waitForFunction(() => document.querySelector('#calendar-quiz').getAttribute('aria-pressed') === 'true' &&
            document.querySelector('#calendar-content').textContent.includes('Fictional quiz'));
        const month = await page.locator('#calendar-month').inputValue();
        await page.locator('#calendar-previous').click();
        await page.waitForFunction(old => document.querySelector('#calendar-month').value !== old,month);
        await page.locator('#tab-homework').click();
        console.log('PASS: calendar labels removed; fictional detention, quiz and month navigation work');

        await settings(page);
        await page.locator('input[name="theme"][value="dark"]').check();
        await page.waitForTimeout(300);
        await screenshot(page,'settings-dark.png');
        const dark = await page.evaluate(() => ({theme:document.documentElement.dataset.theme,
            panel:getComputedStyle(document.querySelector('#settings-panel')).backgroundColor,
            card:getComputedStyle(document.querySelector('#hw-list .hw-card')).backgroundColor}));
        assert.equal(dark.theme,'dark'); assert.notEqual(dark.panel,'rgb(255, 255, 255)'); assert.notEqual(dark.card,'rgb(255, 255, 255)');
        await page.locator('input[name="theme"][value="light"]').check();
        await page.waitForTimeout(250); await screenshot(page,'settings-light.png');
        await closeSettings(page);
        await page.setViewportSize({width:320,height:480});
        await page.waitForTimeout(350);
        await settings(page);
        const narrow = await page.evaluate(() => {
            const r=document.querySelector('#settings-panel').getBoundingClientRect();
            return {width:innerWidth,left:r.left,right:r.right,root:document.documentElement.scrollWidth};
        });
        assert.equal(narrow.width,320); assert.ok(narrow.left>=-1 && narrow.right<=321); assert.ok(narrow.root<=321);
        await page.locator('#motion-style').selectOption('slide');
        await setSpeed(page,'fast');
        await stableStorage(page, {saved:{motionStyle:'slide',motionSpeed:'fast'}});
        await screenshot(page,'settings-narrow.png');
        await closeSettings(page);
        await page.setViewportSize({width:800,height:600}); await page.reload(); await waitSynced(page);
        assert.equal(await page.locator('#motion-style').inputValue(),'slide');
        assert.equal(await page.locator('#motion-speed').inputValue(),'2');
        console.log('PASS: light/dark, narrow settings layout and preference persistence');

        await settings(page); await page.locator('#tutorial-replay').click();
        await page.locator('#tutorial-layer:not([hidden])').waitFor({state:'visible'});
        await completeTutorial(page);
        const data = await currentStorage(page);
        assert.deepEqual(data.completedHomeworkMap,{[completedId]:true});
        assert.equal(data.savedState.futureFlag,'fictional-preserved-value');
        assert.deepEqual(errors,[]);
        console.log('PASS: replayed tutorial and motion changes preserve fictional profile and completion data');

        // Long fictional lists can make Chrome clamp scroll position when a
        // shorter tab is selected. Test geometry after that layout change too.
        await settings(page);
        await page.locator('#motion-style').selectOption('book');
        await setSpeed(page,'slow');
        await closeSettings(page);
        await page.evaluate(() => document.getElementById('tab-homework').click());
        await page.evaluate(() => new Promise(resolve => chrome.storage.local.get(['homeworkList'], result => {
            const source = result.homeworkList || [];
            const list = Array.from({length:200}, (_, index) => ({...source[index % source.length], content:`虛構壓力測試 ${index + 1}`}));
            chrome.storage.local.set({homeworkList:list}, resolve);
        })));
        await page.waitForFunction(() => document.querySelectorAll('#hw-list .hw-card').length === 200);
        await page.evaluate(() => { document.body.scrollTop = document.body.scrollHeight; });
        await page.waitForTimeout(100);
        const longList = await page.evaluate(() => {
            const start=performance.now(); document.querySelector('#tab-analysis').click();
            const elapsed=performance.now()-start;
            const nav=document.getElementById('list-tabs').getBoundingClientRect();
            const header=document.querySelector('.header').getBoundingClientRect();
            const host=document.querySelector('[data-better-sms-book-overlay][data-animation-id="better-sms-tab"]');
            const box=host && host.getBoundingClientRect();
            return {elapsed,host:!!host,top:box && box.top,navBottom:nav.bottom,headerBottom:header.bottom,
                targetTransform:getComputedStyle(document.getElementById('analysis-section')).transform,
                selected:document.querySelector('#tab-analysis').getAttribute('aria-selected')};
        });
        assert.equal(longList.selected,'true'); assert.equal(longList.targetTransform,'none');
        if (longList.host) assert.ok(longList.top >= Math.max(0,longList.navBottom,longList.headerBottom)-.5,
            'scroll-clamped curl overlaps the tab bar or sticky header');
        assert.ok(longList.elapsed < 5000, 'long-list transition did not return promptly');
        await page.waitForTimeout(650);
        assert.equal(await page.locator('[data-better-sms-book-overlay]').count(),0);
        assert.deepEqual(errors,[]);
        console.log(`PASS: 200 fictional records, scroll-clamped transition and cleanup (${Math.round(longList.elapsed)} ms synchronous)`);
    } finally { await context.close(); fs.rmSync(context.__testProfileDir,{recursive:true,force:true}); }
}

async function upgradeBrowser(oldExtension, index) {
    const destination = path.join(scratch,`upgrade-extension-${index}`);
    fs.cpSync(oldExtension,destination,{recursive:true});
    const oldVersion = JSON.parse(fs.readFileSync(path.join(destination,'manifest.json'),'utf8')).version;
    const context = await launch(destination,{width:1000,height:800});
    try {
        const manager = await context.newPage(); await manager.goto('chrome://extensions/');
        const toggle = manager.locator('#devMode');
        if (!await toggle.evaluate(el => el.checked)) await toggle.click();
        const item = manager.locator('extensions-item').first(); await item.waitFor({state:'attached'});
        const id = await item.getAttribute('id'); assert.ok(id);
        const page = await context.newPage(); await page.goto(`chrome-extension://${id}/popup.html`);
        const oldState = {...originalState, mathGroup:'Gp6', viewMode:'stacked', theme:'dark'};
        if (['1.13.0','1.13.1'].includes(oldVersion)) {
            const alternative = oldExtension.includes('1131-fade');
            oldState.motionStyle = alternative ? 'fade' : 'book'; oldState.motionSpeed = alternative ? 'fast' : 'slow';
        }
        const seed = {savedState:oldState, completedHomeworkMap:{[completedId]:true}};
        if (oldVersion !== '1.10.1') seed.betterSmsTutorialV1 = 'done';
        await page.evaluate(seed => chrome.storage.local.set(seed),seed);
        await page.reload(); await waitSynced(page);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        const before = await currentStorage(page);
        await page.close();
        fs.cpSync(source,destination,{recursive:true,force:true,filter:file => !file.split(path.sep).includes('node_modules')});
        await item.locator('#dev-reload-button').click();
        let updated = false;
        for (let n = 0; n < 100; n++) {
            updated = await item.evaluate((el, expected) => el.data && [expected.version, expected.versionName].includes(el.data.version), {version,versionName}).catch(() => false);
            if (updated) break;
            await new Promise(resolve => setTimeout(resolve,50));
        }
        assert.ok(updated,'Chrome did not reload the new extension version');
        assert.equal(await item.getAttribute('id'),id,'extension ID changed');
        const updatedPage = await context.newPage(); await updatedPage.goto(`chrome-extension://${id}/popup.html`);
        await waitSynced(updatedPage);
        assert.equal(await updatedPage.evaluate(() => chrome.runtime.getManifest().version),version);
        const after = await currentStorage(updatedPage);
        for (const key of Object.keys(oldState)) assert.equal(after.savedState[key],before.savedState[key],`upgrade changed ${key}`);
        assert.deepEqual(after.completedHomeworkMap,before.completedHomeworkMap);
        assert.equal(await updatedPage.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        assert.equal(await updatedPage.locator('#tutorial-layer').isHidden(),true);
        assert.notEqual(after.betterSmsTutorialV1,'pending');
        assert.equal(await updatedPage.locator('#motion-style').inputValue(),oldState.motionStyle || 'slide');
        assert.equal(await updatedPage.locator('#motion-speed').inputValue(),speedPosition[oldState.motionSpeed || 'normal']);
        console.log(`PASS: Chrome same-ID update ${oldVersion} → ${version}, settings and completion preserved`);
    } finally { await context.close(); fs.rmSync(context.__testProfileDir,{recursive:true,force:true}); }
}

(async () => {
    try {
        await mainBrowser();
        for (let i=0;i<oldExtensions.length;i++) await upgradeBrowser(oldExtensions[i],i);
        console.log(`ALL BROWSER CHECKS PASSED (${oldExtensions.length} same-ID updates)`);
    } finally { fs.rmSync(scratch,{recursive:true,force:true}); }
})().catch(error => { console.error('BROWSER CHECK FAILED:',error.stack || error.message); process.exitCode=1; });
