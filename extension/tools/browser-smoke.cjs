/* Optional real Chromium integration test. All records and image probes are
 * fictional; external traffic is blocked. Run with Playwright + xvfb-run.
 * BETTERSMS_EXTENSION can point at the actual unpacked delivery ZIP.
 * BETTERSMS_OLD_EXTENSIONS is a colon-separated list of old unpacked versions. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const calendar = require('../tests/fixtures/calendar-synthetic.js');

const source = path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname,'..'));
const manifest = JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
const version = manifest.version, versionName = manifest.version_name || version;
const fixture = fs.readFileSync(path.join(source,'tests/fixtures/sms-synthetic.html'),'utf8');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-117-smoke-'));
const screens = process.env.BETTERSMS_SCREENSHOT_DIR || '';
const oldExtensions = (process.env.BETTERSMS_OLD_EXTENSIONS || '').split(path.delimiter).filter(Boolean);
const fixedDate = '2026-10-29';
const fictionalTeacher = '示例老師', fictionalName = '虛構閱讀練習';
const completedId = `29/10/2026_English_${fictionalName}_${fictionalTeacher}`;
const completedReminderId = `reminder:29/10/2026_English_虛構提示_${fictionalTeacher}`;
const initial = {dateFilter:'ALL',fromDate:fixedDate,mathGroup:'ALL',x1:'ALL',x2:'ALL',x3:'ALL',
    viewMode:'tabs',activeTab:'homework',theme:'light',motionStyle:'glass',motionSpeed:'normal',futureFlag:'fictional-kept'};
let contextNumber=0;

function fakeRecords(date) {
    const hw = `<tbody><tr><td>29/10/2026</td><td>1</td><td>English</td><td>${fictionalName}</td><td>20 分鐘</td><td>${fictionalTeacher}</td></tr>`+
        `<tr><td>30/10/2026</td><td>2</td><td>中文</td><td>虛構寫作練習</td><td>15 分鐘</td><td>${fictionalTeacher}</td></tr></tbody>`;
    const reminders = `<tbody><tr><td>29/10/2026</td><td>1</td><td>English</td><td>虛構提示</td><td>5 分鐘</td><td>${fictionalTeacher}</td></tr></tbody>`;
    let index=0;
    return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g,()=>[hw,reminders][index++]||'<tbody></tbody>')
        .replaceAll('value="2026-10-29"',`value="${date}"`);
}
function fakeGroupRecords(date) {
    const rows = (kind) => `<tbody>`+['Gp1','Gp2'].map((group,index)=>
        `<tr><td>29/10/2026</td><td>${index+1}</td><td>Mathematics</td><td>${group} fictional ${kind}</td><td>10 分鐘</td><td>示例老師</td></tr>`
    ).join('')+`</tbody>`;
    let index=0;
    return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g,()=>[rows('homework'),rows('reminder')][index++]||'<tbody></tbody>')
        .replaceAll('value="2026-10-29"',`value="${date}"`);
}
async function launch(extension, viewport={width:800,height:600}, fixtureType='default') {
    const dir=path.join(scratch,`profile-${++contextNumber}`);
    const context=await chromium.launchPersistentContext(dir,{headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-sandbox',
            '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
            ...(process.env.BETTERSMS_DEVICE_SCALE?[`--force-device-scale-factor=${process.env.BETTERSMS_DEVICE_SCALE}`]:[])]});
    await context.route('**/*',async route=>{
        const url=route.request().url();
        if (url.startsWith('chrome-extension:') || url.startsWith('data:')) return route.continue();
        if (!url.startsWith('https://sms.twghlkss.edu.hk/')) return route.abort();
        const request=new URL(url); let body='';
        if (request.pathname==='/student/records.php') {
            const date=request.searchParams.get('date') || fixedDate;
            body=fixtureType==='groups'?fakeGroupRecords(date):fakeRecords(date);
        }
        else if (request.pathname==='/student/detention-calendar.php') body=calendar.detention(request.searchParams.get('month'));
        else if (request.pathname==='/student/exam-calendar.php') body=calendar.quiz(request.searchParams.get('month'),{events:[
            {day:2,subject:'English',title:'Fictional quiz',category:'Quiz · Core',author:'Added by EXAMPLE',notes:'Fictional practice'}]});
        else return route.abort();
        return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body});
    });
    await context.addInitScript(()=>{
        if (location.protocol !== 'chrome-extension:') return;
        const RealDate=window.Date, fixed=new RealDate('2026-10-29T02:00:00.000Z').getTime();
        window.Date=class extends RealDate {constructor(...args){if(args.length)super(...args);else super(fixed);} static now(){return fixed;}};
    });
    context.__profile=dir; return context;
}
async function close(context) {await context.close();fs.rmSync(context.__profile,{recursive:true,force:true});}
async function workerFor(context) {return context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:15000});}
// The menu deliberately floats until hovered; place the real pointer on it
// before Playwright's stability check, just as a user would when selecting.
async function pauseSubjectMenu(page) {
    const panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});
    const r=await panel.boundingBox();await page.mouse.move(r.x+12,r.y+12);
}
async function settings(page) {
    const panel=page.locator('#settings-panel');
    if(await panel.getAttribute('data-closing')==='true') await panel.waitFor({state:'hidden'});
    if(await panel.isHidden()) await page.locator('#settings-button').click();
    await panel.waitFor({state:'visible'});
}
async function closeSettings(page) {
    const panel=page.locator('#settings-panel');
    if(await panel.isVisible() && await panel.getAttribute('data-closing')!=='true') await page.locator('#settings-close').click();
    await panel.waitFor({state:'hidden'});
}
async function synced(page) {await page.locator('#sync-status.synced').waitFor({state:'visible',timeout:15000});}
async function stored(page) {return page.evaluate(()=>new Promise(resolve=>chrome.storage.local.get(null,resolve)));}
async function waitSaved(page, fields) {
    await page.waitForFunction(expected=>new Promise(resolve=>chrome.storage.local.get('savedState',data=>resolve(
        Object.entries(expected).every(([key,value])=>data.savedState && data.savedState[key]===value)))),fields,{timeout:10000});
}
async function selectMotionStyle(page,style) {
    const trigger=page.locator('#motion-style-glass-trigger');
    if (await trigger.isVisible()) {
        await trigger.click();
        const index=['glass','slide','fade','off'].indexOf(style);
        assert.ok(index>=0, `Unknown motion style ${style}`);
        await pauseSubjectMenu(page);await page.locator(`#better-sms-subject-options [data-index="${index}"]`).click();
        await page.locator('#better-sms-subject-picker').waitFor({state:'hidden'});
    } else await page.locator('#motion-style').selectOption(style);
}
async function chooseStyle(page,style,speed='normal') {
    await settings(page); await selectMotionStyle(page,style);
    await page.locator('#motion-speed').evaluate((el,position)=>{el.value=position;el.dispatchEvent(new Event('input',{bubbles:true}));},
        {slow:'0',normal:'1',fast:'2'}[speed]);
    await waitSaved(page,{motionStyle:style,motionSpeed:speed}); await closeSettings(page);
}
async function clickTab(page,name) {
    await page.locator(`#tab-${name}`).click();
    await page.locator(`#tab-${name}[aria-selected="true"]`).waitFor({state:'visible'});
}
async function alignment(page,name) {
    await page.waitForFunction(name=>{
        const p=document.querySelector('#liquid-glass-indicator'), b=document.querySelector(`#tab-${name}`);
        if(!p || !b || p.dataset.ready!=='true') return false;
        const x=p.getBoundingClientRect(),y=b.getBoundingClientRect();
        return Math.abs(x.left-y.left)<1.5 && Math.abs(x.top-y.top)<1.5 && Math.abs(x.width-y.width)<1.5;
    },name,{timeout:5000}).catch(async error=>{
        const state=await page.evaluate(name=>{const p=document.querySelector('#liquid-glass-indicator'),b=document.querySelector(`#tab-${name}`),bar=document.querySelector('#list-tabs');
            return {pill:p.getBoundingClientRect().toJSON(),tab:b.getBoundingClientRect().toJSON(),bar:bar.getBoundingClientRect().toJSON(),
                transform:p.style.transform,ready:p.dataset.ready,barReady:bar.dataset.glassReady,selected:document.querySelector('[role=tab][aria-selected=true]')?.id,
                mode:document.documentElement.dataset.motionStyle,scrollTop:document.body.scrollTop,viewport:[innerWidth,innerHeight]};},name);
        console.error('Alignment geometry',JSON.stringify(state)); throw error;
    });
}
async function tabScreenshot(page,label) {
    if(!screens) return;
    fs.mkdirSync(screens,{recursive:true});
    // Only the four navigation labels/counters are captured: no records,
    // selection menus, profile options, uploads or other user information.
    await page.locator('#list-tabs').screenshot({path:path.join(screens,`${label}.png`)});
}
async function opticalProbe(page) {
    await clickTab(page,'homework'); await alignment(page,'homework');
    await page.evaluate(()=>{
        const p=document.createElement('div');p.id='fictional-optics-probe';
        p.style.cssText='position:fixed;z-index:9999;top:0;left:0;width:250px;height:70px;background-color:#fff;'+
            'background-image:repeating-conic-gradient(#163f62 0% 25%,#f1fbff 0% 50%);background-size:12px 12px';
        const lens=document.createElement('span');lens.className='liquid-glass-indicator';lens.dataset.lens='ready';
        const actual=document.querySelector('#liquid-glass-indicator').getBoundingClientRect();
        lens.style.cssText=`display:block;width:${actual.width}px;height:${actual.height}px;transform:translate(30px,18px)`;
        p.append(lens);document.body.append(p);
    });
    await page.waitForTimeout(80);
    const withLens=await page.locator('#fictional-optics-probe').screenshot();
    await page.locator('#fictional-optics-probe span').evaluate(el=>{
        el.style.backdropFilter='blur(1px) saturate(1.32)';el.style.webkitBackdropFilter='blur(1px) saturate(1.32)';
    });
    const withoutLens=await page.locator('#fictional-optics-probe').screenshot();
    const report=await page.evaluate(async({on,off})=>{
        const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=src;});
        const [a,b]=await Promise.all([load(on),load(off)]),canvas=document.createElement('canvas');
        canvas.width=a.width;canvas.height=a.height;const ctx=canvas.getContext('2d');
        ctx.drawImage(a,0,0);const one=ctx.getImageData(0,0,a.width,a.height).data;
        ctx.clearRect(0,0,a.width,a.height);ctx.drawImage(b,0,0);const two=ctx.getImageData(0,0,a.width,a.height).data;
        function mean(x1,y1,x2,y2){let sum=0,n=0;for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++)for(let c=0;c<3;c++){
            const index=(y*a.width+x)*4+c;sum+=Math.abs(one[index]-two[index]);n++;}return sum/n;}
        return {center:mean(65,29,175,40),edge:mean(37,19,205,24)};
    },{on:`data:image/png;base64,${withLens.toString('base64')}`,off:`data:image/png;base64,${withoutLens.toString('base64')}`});
    await page.locator('#fictional-optics-probe').evaluate(el=>el.remove());
    assert.ok(report.center<2,`refraction distorts the middle instead of the edge: ${JSON.stringify(report)}`);
    assert.ok(report.edge>.10,`edge refraction did not render: ${JSON.stringify(report)}`);
    return report;
}
async function dragTab(page,from,to) {
    await clickTab(page,from); await alignment(page,from);
    const a=await page.locator(`#tab-${from}`).boundingBox(),b=await page.locator(`#tab-${to}`).boundingBox();
    const x=a.x+a.width/2,y=a.y+a.height/2,end=b.x+b.width/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.evaluate(()=>{window.__fictionalGlassFrames=[];let count=0;const tick=()=>{
        const p=document.querySelector('#liquid-glass-indicator');window.__fictionalGlassFrames.push(p.style.transform);
        if(++count<15)requestAnimationFrame(tick);};requestAnimationFrame(tick);});
    await page.mouse.move(end,y,{steps:5}); await page.waitForTimeout(200);
    const during=await page.evaluate(()=>({drag:document.querySelector('#list-tabs').dataset.dragging,
        transforms:window.__fictionalGlassFrames,active:document.querySelector('[role="tab"][aria-selected="true"]').id}));
    assert.equal(during.drag,'true');assert.equal(during.active,`tab-${from}`);
    assert.ok(new Set(during.transforms).size>2,'indicator did not continuously follow the drag');
    assert.ok(during.transforms.some(t=>{const m=t.match(/scale\(([\d.]+),/);return m && Number(m[1])>1.005;}),'no stretch during motion');
    await page.mouse.up(); await page.locator(`#tab-${to}[aria-selected="true"]`).waitFor({state:'visible'});
    await alignment(page,to);
}
async function installSwipeSurface(page) {
    await page.evaluate(()=>{
        document.querySelector('#fictional-swipe-surface')?.remove();
        const host=document.querySelector('#lists-panel');
        const blank=document.createElement('div');blank.id='fictional-swipe-surface';blank.textContent='';
        blank.style.cssText='height:105px;margin:6px;border-radius:8px;background:rgba(110,170,200,.08)';host.append(blank);
    });
    await page.locator('#fictional-swipe-surface').scrollIntoViewIfNeeded();
    return page.locator('#fictional-swipe-surface').boundingBox();
}
async function dragContent(page,direction) {
    const r=await installSwipeSurface(page),y=r.y+r.height/2;
    const x=r.x+(direction==='left'?r.width*.72:r.width*.28),end=x+(direction==='left'?-110:110);
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(end,y,{steps:8});
    const moving=await page.locator('#lists-panel').getAttribute('data-swiping');assert.equal(moving,'true');
    await page.mouse.up();
}
async function touchSwipe(page,direction) {
    const r=await installSwipeSurface(page),y=r.y+r.height/2;
    const x=r.x+(direction==='left'?r.width*.72:r.width*.28),end=x+(direction==='left'?-130:130);
    const cdp=await page.context().newCDPSession(page);
    try {
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
        for(let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(end-x)*i/6,y,id:1}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } finally {await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false}).catch(()=>{});await cdp.detach();}
}
async function preserveTextSelection(page) {
    await clickTab(page,'homework');
    const text=page.locator('#hw-list .hw-card .content').first();
    await text.evaluate(el=>{el.textContent='Fictional words that should remain selectable by dragging across the homework description.';});
    await text.scrollIntoViewIfNeeded();
    const r=await text.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);return range.getClientRects()[0].toJSON();});
    await page.evaluate(()=>window.getSelection().removeAllRanges());
    await page.mouse.move(r.x+5,r.y+r.height/2);await page.mouse.down();
    await page.mouse.move(r.x+145,r.y+r.height/2,{steps:12});await page.mouse.up();
    const selected=await page.evaluate(()=>String(window.getSelection()));
    assert.ok(selected.length>5,'dragging text no longer creates a selection');
    assert.equal(await page.locator('#tab-homework').getAttribute('aria-selected'),'true','selecting text changed tab');
    await page.evaluate(()=>window.getSelection().removeAllRanges());
}
async function nestedScroller(page) {
    await page.evaluate(()=>{
        const box=document.createElement('div');box.id='fictional-horizontal-scroller';
        box.style.cssText='width:200px;height:45px;overflow-x:auto;overflow-y:hidden';
        const inside=document.createElement('div');inside.style.cssText='width:900px;height:35px';inside.textContent='Fictional scroll area';
        box.append(inside);document.querySelector('#lists-panel').append(box);
    });
    const box=page.locator('#fictional-horizontal-scroller');await box.scrollIntoViewIfNeeded();
    const r=await box.boundingBox();await page.mouse.move(r.x+50,r.y+20);await page.mouse.wheel(180,0);await page.waitForTimeout(120);
    assert.ok(await box.evaluate(el=>el.scrollLeft)>0,'horizontal scrollable child stopped working');
    assert.equal(await page.locator('#tab-homework').getAttribute('aria-selected'),'true');
    await box.evaluate(el=>el.remove());
}
async function verifyExistingFeatures(page) {
    await chooseStyle(page,'glass','slow');await clickTab(page,'homework');
    await page.locator('#profile-accordion > summary').scrollIntoViewIfNeeded();
    const menu=await page.evaluate(()=>{
        const summary=document.querySelector('#profile-accordion > summary'),panel=document.querySelector('#profile-menu');
        summary.click();const a=panel.getAnimations().find(animation=>animation.id==='better-sms-profile-menu');
        return {expanded:summary.getAttribute('aria-expanded'),duration:a?.effect.getTiming().duration,interactive:!panel.inert};
    });
    assert.deepEqual(menu,{expanded:'true',duration:520,interactive:true});
    await page.locator('#profile-math-glass-trigger').click();
    await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="2"]').click();await waitSaved(page,{mathGroup:'Gp2'});
    await page.locator('#profile-math-glass-trigger').click();
    await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="0"]').click();await waitSaved(page,{mathGroup:'ALL'});
    await page.locator('#profile-accordion > summary').click();
    await page.locator('#date-accordion > summary').click();
    await page.locator('#date-accordion .date-btn[data-date-filter="TODAY"]').click();
    assert.equal(await page.locator('#date-filter-summary').textContent(),'今天');
    assert.equal(await page.locator('#hw-list .hw-card').count(),1);
    await page.waitForFunction(()=>document.querySelector('#date-accordion').dataset.uiOpen==='false');
    await page.locator('#date-accordion > summary').click();
    await page.locator('#date-accordion .date-btn[data-date-filter="ALL"]').click();
    assert.equal(await page.locator('#hw-list .hw-card').count(),2);
    await clickTab(page,'analysis');
    await page.locator('#analysis-date-accordion > summary').click();
    await page.locator('#analysis-date-accordion .date-btn[data-date-filter="TODAY"]').click();
    assert.equal(await page.locator('#date-filter-summary').textContent(),'今天');
    await page.locator('#analysis-date-accordion .date-btn[data-date-filter="ALL"]').click();
    await page.locator('#analysis-date-accordion > summary').click();
    await clickTab(page,'calendar');
    await page.locator('#calendar-content .calendar-grid').waitFor({state:'visible',timeout:15000});
    const month=await page.locator('#calendar-month').inputValue();await page.locator('#calendar-next').click();
    assert.notEqual(await page.locator('#calendar-month').inputValue(),month);
    await settings(page);await page.locator('#tutorial-replay').click();
    await page.locator('#tutorial-layer').waitFor({state:'visible'});
    for(let i=0;i<6;i++)await page.locator('#tutorial-next').click();
    assert.equal(await page.locator('#tutorial-layer').isHidden(),true);
    await clickTab(page,'homework');assert.equal(await page.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.hw-checkbox').isChecked(),true);
}
async function pickerScreenshot(page,label) {
    if (!screens) return;
    fs.mkdirSync(screens,{recursive:true});
    // Capture only the fictional date picker, never a user-provided image or real record.
    await page.locator('#better-sms-date-picker').screenshot({path:path.join(screens,`${label}.png`)});
}
async function pickerBounds(page) {
    const box=await page.locator('#better-sms-date-picker').boundingBox();
    const viewport=page.viewportSize();
    assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=viewport.width+1 && box.y+box.height<=viewport.height+1,
        `date picker escapes the viewport: ${JSON.stringify({box,viewport})}`);
}
async function checkPickerAndGlobalMotion(page) {
    await chooseStyle(page,'glass','slow');await clickTab(page,'homework');
    const details=page.locator('#date-accordion');
    if (await details.evaluate(el=>el.open)) await details.locator('summary').click();
    await page.waitForTimeout(550);
    const disclosure=await page.evaluate(()=>{
        document.querySelector('#date-accordion > summary').click();
        const el=document.querySelector('#date-accordion .date-content'),a=el.getAnimations().find(a=>a.id==='better-sms-ui-disclosure');
        return {open:document.querySelector('#date-accordion').open,duration:a?.effect.getTiming().duration};
    });
    assert.deepEqual(disclosure,{open:true,duration:520});
    const rapid=await page.evaluate(()=>{const summary=document.querySelector('#date-accordion > summary');summary.click();summary.click();
        const d=document.querySelector('#date-accordion');return {target:d.dataset.uiOpen,expanded:summary.getAttribute('aria-expanded')};});
    assert.deepEqual(rapid,{target:'true',expanded:'true'});await page.waitForTimeout(550);
    assert.equal(await details.evaluate(el=>el.open),true);
    assert.equal(await page.locator('#date-accordion .date-content').evaluate(el=>el.hasAttribute('inert')),false);
    const picker=page.locator('#better-sms-date-picker'), trigger=page.locator('#custom-date-picker-trigger');
    assert.equal(await page.locator('#custom-date').isHidden(),true);
    await trigger.scrollIntoViewIfNeeded();
    const opening=await page.evaluate(()=>{
        document.querySelector('#custom-date-picker-trigger').click();
        const p=document.querySelector('#better-sms-date-picker'),a=p.getAnimations().find(a=>a.id==='better-sms-ui-date-picker');
        return {open:!p.hidden,duration:a?.effect.getTiming().duration,filter:getComputedStyle(p).backdropFilter};
    });
    assert.equal(opening.open,true);assert.equal(opening.duration,406);assert.match(opening.filter,/blur/);
    await page.waitForTimeout(450);await pickerBounds(page);await pickerScreenshot(page,'picker-wide-light');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.date),'2026-10-29');
    await page.keyboard.press('ArrowRight');assert.equal(await page.evaluate(()=>document.activeElement.dataset.date),'2026-10-30');
    await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    assert.equal(await page.locator('#custom-date').inputValue(),'');assert.equal(await page.evaluate(()=>document.activeElement.id),'custom-date-picker-trigger');
    await trigger.click();await picker.locator('[data-action="choose-month"]').click();
    const year=picker.locator('.glass-picker-year');await year.fill('2024');
    // Clicking a month directly after typing must work on the first click.
    await picker.locator('[data-month="2"]').click();
    assert.equal(await picker.locator('[data-date="2024-02-29"]').count(),1);
    await picker.locator('[data-date="2024-02-29"]').click();await picker.waitFor({state:'hidden'});
    assert.equal(await page.locator('#custom-date').inputValue(),'2024-02-29');
    assert.match(await trigger.textContent(),/2024年2月29日/);
    assert.equal((await stored(page)).savedState.dateFilter,'ALL','date selection applied a filter before confirmation');
    await page.locator('#apply-custom-date').click();await waitSaved(page,{dateFilter:'CUSTOM',customDate:'2024-02-29'});
    assert.equal(await page.locator('#analysis-custom-date').inputValue(),'2024-02-29');
    assert.match(await page.locator('#analysis-custom-date-picker-trigger').textContent(),/2024年2月29日/);
    await clickTab(page,'analysis');await page.locator('#analysis-date-accordion > summary').click();
    await page.locator('#analysis-custom-date-picker-trigger').click();
    await picker.locator('[data-action="clear"]').click();await picker.waitFor({state:'hidden'});
    assert.equal(await page.locator('#analysis-custom-date').inputValue(),'');
    assert.equal((await stored(page)).savedState.customDate,'2024-02-29');
    await clickTab(page,'homework');
    await page.locator('#date-accordion > summary').click();
    await page.locator('#date-accordion .date-btn[data-date-filter="ALL"]').click();await waitSaved(page,{dateFilter:'ALL'});
    await clickTab(page,'calendar');await page.locator('#calendar-content .calendar-grid').waitFor({state:'visible',timeout:15000});
    const slider=await page.evaluate(async()=>{
        const bar=document.querySelector('.calendar-mode'), before=getComputedStyle(bar,'::before').transform;
        document.querySelector('#calendar-quiz').click();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const transitions=bar.getAnimations({subtree:true}).filter(a=>a.constructor.name==='CSSTransition').map(a=>({property:a.transitionProperty,duration:a.effect.getTiming().duration}));
        return {before,mode:bar.dataset.mode,transitions};
    });
    assert.equal(slider.mode,'quiz');assert.ok(slider.transitions.some(a=>a.property==='transform'&&a.duration===520),JSON.stringify(slider));
    await page.waitForFunction(()=>document.querySelector('#calendar-content').getAnimations().some(a=>a.id==='better-sms-ui-calendar-content'),null,{timeout:10000});
    await page.waitForTimeout(560);
    const afterTransform=await page.locator('.calendar-mode').evaluate(el=>getComputedStyle(el,'::before').transform);
    assert.notEqual(afterTransform,slider.before);
    await page.locator('#calendar-content .calendar-event-button').first().waitFor({state:'visible',timeout:15000});
    const dialog=await page.evaluate(()=>{document.querySelector('#calendar-content .calendar-event-button').click();
        const d=document.querySelector('#calendar-dialog'),a=d.getAnimations().find(a=>a.id==='better-sms-ui-calendar-dialog');
        return {open:d.open,duration:a?.effect.getTiming().duration};});
    assert.deepEqual(dialog,{open:true,duration:416});
    await page.locator('#calendar-dialog-close').click();await page.locator('#calendar-dialog').waitFor({state:'hidden'});
    await page.locator('#calendar-month-picker-trigger').click();await picker.waitFor({state:'visible'});
    assert.equal(await picker.getAttribute('aria-label'),'選擇月份');assert.equal(await picker.locator('[data-month]').count(),12);
    await pickerScreenshot(page,'picker-month-light');
    await picker.locator('[data-month="12"]').click();await picker.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.querySelector('#calendar-month').value==='2026-12');
    assert.match(await page.locator('#calendar-month-picker-trigger').textContent(),/2026年12月/);
    await page.locator('#calendar-content .calendar-grid').waitFor({state:'visible',timeout:15000});
    await settings(page);const from=page.locator('#fetch-from-date-picker-trigger');await from.scrollIntoViewIfNeeded();await from.click();
    await picker.waitFor({state:'visible'});await picker.locator('[data-action="choose-month"]').click();
    assert.equal(await page.locator('#settings-panel').isVisible(),true,'portal click dismissed settings');
    await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    assert.equal(await page.locator('#settings-panel').isVisible(),true,'Escape should close only the picker first');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'fetch-from-date-picker-trigger');
    await from.click();await picker.locator('[data-action="today"]').click();await picker.waitFor({state:'hidden'});
    assert.equal(await page.locator('#fetch-from-date').inputValue(),'2026-10-29');
    await page.locator('#apply-from-date').click();await waitSaved(page,{fromDate:'2026-10-29'});
    await page.locator('#sync-status.synced').waitFor({state:'visible',timeout:15000});
    await page.locator('input[name="theme"][value="dark"]').check();await closeSettings(page);
    await page.setViewportSize({width:320,height:480});await clickTab(page,'homework');
    await page.locator('#date-accordion > summary').click();
    await trigger.scrollIntoViewIfNeeded();await trigger.click();await page.waitForTimeout(430);await pickerBounds(page);
    await pickerScreenshot(page,'picker-narrow-dark');
    await page.emulateMedia({forcedColors:'active'});
    const contrast=await picker.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,filter:getComputedStyle(el).backdropFilter}));
    assert.notEqual(contrast.bg,contrast.color);assert.equal(contrast.filter,'none');
    await page.emulateMedia({forcedColors:'none'});await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    const closing=await page.evaluate(()=>{document.querySelector('#date-accordion > summary').click();
        return document.querySelector('#date-accordion .date-content').getAnimations().some(a=>a.id==='better-sms-ui-disclosure');});
    assert.equal(closing,true);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>!document.querySelector('#date-accordion').open);
    assert.equal(await page.locator('#date-accordion .date-content').evaluate(el=>el.hasAttribute('inert')),false);
    // CSS custom-property specificity must not let slow/fast override the OS setting.
    const reducedDurations=await page.evaluate(()=>{
        const root=document.documentElement, prior=root.dataset.motionSpeed, result={};
        for(const speed of ['slow','normal','fast']){
            root.dataset.motionSpeed=speed;
            result[speed]={duration:getComputedStyle(root).getPropertyValue('--ui-duration').trim(),
                short:getComputedStyle(root).getPropertyValue('--ui-short-duration').trim(),
                summary:getComputedStyle(document.querySelector('#date-accordion > summary')).transitionDuration};
        }
        root.dataset.motionSpeed=prior;return result;
    });
    for(const value of Object.values(reducedDurations)){
        assert.equal(value.duration,'0ms');assert.equal(value.short,'0ms');
        // The pre-existing global accessibility rule uses 0.001ms rather than
        // exactly zero to let CSS finish immediately; either is effectively off.
        assert.ok(value.summary.split(',').every(duration=>parseFloat(duration)<=0.00001),value.summary);
    }
    await page.locator('#date-accordion > summary').click();await trigger.click();
    const reduced=await picker.evaluate(el=>el.getAnimations().some(a=>a.id.startsWith('better-sms-ui-')));
    assert.equal(reduced,false);await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    await page.emulateMedia({reducedMotion:'no-preference'});await page.setViewportSize({width:800,height:600});
    await chooseStyle(page,'off','slow');await clickTab(page,'homework');
    const off=await page.evaluate(()=>{
        const details=document.querySelector('#date-accordion');
        if (details.open) details.querySelector('summary').click();
        details.querySelector('summary').click();document.querySelector('#custom-date-picker-trigger').click();
        return {expanded:details.open,picker:!document.querySelector('#better-sms-date-picker').hidden,
            animations:document.getAnimations().filter(a=>a.id.startsWith('better-sms-ui-')).length,
            duration:getComputedStyle(document.documentElement).getPropertyValue('--ui-duration').trim(),
            short:getComputedStyle(document.documentElement).getPropertyValue('--ui-short-duration').trim()};
    });
    assert.equal(off.expanded,true);assert.equal(off.picker,true);assert.equal(off.animations,0);
    assert.equal(off.duration,'0ms');assert.equal(off.short,'0ms');
    await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    console.log('PASS: glass date/month pickers, leap year, keyboard, settings, calendar motion, speed, off and accessibility');
}
async function nativePopupProbe(context,worker,regularPage,id) {
    const cdp=await context.newCDPSession(regularPage),previous=new Set((await cdp.send('Target.getTargets')).targetInfos.map(t=>t.targetId));
    await worker.evaluate(()=>chrome.action.openPopup());
    let target;
    for(let n=0;n<100;n++){
        target=(await cdp.send('Target.getTargets')).targetInfos.find(t=>!previous.has(t.targetId)&&t.url===`chrome-extension://${id}/popup.html`);
        if(target)break;await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.ok(target,'native toolbar action popup not found');
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});
    let commandId=40;
    async function command(method,params={}) {
        const current=++commandId;
        const response=new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>{cdp.off('Target.receivedMessageFromTarget',handler);reject(new Error('native popup command timeout'));},6000);
            const handler=event=>{if(event.sessionId!==sessionId)return;const data=JSON.parse(event.message);if(data.id!==current)return;
                clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',handler);data.error?reject(new Error(data.error.message)):resolve(data.result);};
            cdp.on('Target.receivedMessageFromTarget',handler);
        });
        await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:current,method,params})});return response;
    }
    async function pressAt(point) {
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y,button:'none'});
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
    }
    async function sweepTabs(label) {
        const prepared=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {
            document.body.scrollTop=0;const spacer=document.createElement('div');spacer.id='fictional-native-header-spacer';
            spacer.style.height='1500px';document.body.append(spacer);return {width:innerWidth,height:innerHeight};})()`});
        assert.ok(!prepared.exceptionDetails);
        for(const [tab,expected] of [['homework','功課'],['reminders','提醒'],['analysis','時間分析'],['calendar','月曆・留堂']]) {
            const point=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {
                document.body.scrollTop=0;const e=document.querySelector('#tab-${tab}'),r=e.getBoundingClientRect();
                const x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);
                return {x,y,hit:!!hit&&e.contains(hit)};})()`});
            assert.ok(!point.exceptionDetails);assert.equal(point.result.value.hit,true,`${label} ${tab} tab is covered`);
            await pressAt(point.result.value);
            const checked=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
                const tab=document.querySelector('#tab-${tab}'),title=document.querySelector('#brand-title'),sync=document.querySelector('#sync-info-button'),
                    refresh=document.querySelector('#refresh'),crumb=document.querySelector('#header-breadcrumb');
                const nodes=[title,sync,refresh,crumb],initial=nodes.map(n=>n.getBoundingClientRect().top);let maxScroll=0;const bad=[];
                for(let y=0;y<=170;y+=10){document.body.scrollTop=y;maxScroll=Math.max(maxScroll,document.body.scrollTop);
                    nodes.forEach((n,i)=>{const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
                        if(!hit||!n.contains(hit)||Math.abs(r.top-initial[i])>1||r.left<0||r.right>innerWidth+1)bad.push(n.id);});}
                document.body.scrollTop=0;const h=[...document.querySelectorAll('#hw-list .hw-card')],r=[...document.querySelectorAll('#reminder-list .hw-card')];
                const expectedCount={'homework':h.length,'reminders':r.length,'analysis':h.filter(card=>!card.querySelector('.hw-checkbox').checked).length}['${tab}'];
                resolve({selected:tab.getAttribute('aria-selected'),page:document.querySelector('#breadcrumb-page').textContent,
                    count:document.querySelector('#total-count').textContent,expectedCount,maxScroll,bad});},450))`});
            assert.ok(!checked.exceptionDetails);const result=checked.result.value;
            assert.equal(result.selected,'true',`${label} ${tab} did not activate`);assert.equal(result.page,expected);
            assert.match(result.count,/^(?:--|\d+ 項)$/);if(tab!=='calendar')assert.equal(result.count,`${result.expectedCount} 項`);
            assert.ok(result.maxScroll>=150);assert.deepEqual(result.bad,[]);
        }
        await command('Runtime.evaluate',{returnByValue:true,expression:`document.querySelector('#fictional-native-header-spacer').remove()`});
        return prepared.result.value;
    }
    try {
        await command('Page.enable');
        const setup=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
            const style=document.querySelector('#motion-style');style.value='glass';style.dispatchEvent(new Event('change',{bubbles:true}));
            document.querySelector('#tab-homework').click();
            setTimeout(()=>{const a=document.querySelector('#tab-homework').getBoundingClientRect(),b=document.querySelector('#tab-analysis').getBoundingClientRect();
                resolve({width:innerWidth,height:innerHeight,htmlWidth:document.documentElement.scrollWidth,x:a.left+a.width/2,y:a.top+a.height/2,end:b.left+b.width/2,
                    indicator:document.querySelector('#liquid-glass-indicator').dataset.ready});},350);
        },450))`});
        assert.ok(!setup.exceptionDetails);const p=setup.result.value;
        assert.equal(p.indicator,'true');assert.ok(p.width>=240&&p.width<=800&&p.height>=200&&p.height<=600);
        assert.ok(p.htmlWidth<=p.width+1);
        // Check actual, visible popup behaviour, not merely a title attribute:
        // both header rows stay fixed and the custom version tooltip opens on
        // a genuine CDP mouse hover, then closes when the pointer moves away.
        const headerProbe=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {
            const spacer=document.createElement('div');spacer.style.height='1500px';document.body.append(spacer);
            const title=document.querySelector('#brand-title'),sync=document.querySelector('#sync-info-button'),refresh=document.querySelector('#refresh');
            const bad=[];let baseline=null,maxScroll=0;
            for(let y=0;y<=180;y+=5){document.body.scrollTop=y;maxScroll=Math.max(maxScroll,document.body.scrollTop);
                const nodes=[title,sync,refresh],boxes=nodes.map(node=>node.getBoundingClientRect());
                if(!baseline)baseline=boxes.map(r=>r.top);
                nodes.forEach((node,i)=>{const r=boxes[i],hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
                    if(!hit||!node.contains(hit)||Math.abs(r.top-baseline[i])>1)bad.push({y,id:node.id});});
                if(boxes[1].top<boxes[0].bottom-1)bad.push({y,issue:'sync not below title'});
            }
            document.body.scrollTop=0;spacer.remove();const r=title.getBoundingClientRect();
            return {maxScroll,bad,x:r.left+r.width/2,y:r.top+r.height/2,hidden:document.querySelector('#brand-version-info').hidden};})()`});
        assert.ok(!headerProbe.exceptionDetails);assert.ok(headerProbe.result.value.maxScroll>=150);
        assert.deepEqual(headerProbe.result.value.bad,[],'title or sync controls were obscured or scrolled away');
        assert.equal(headerProbe.result.value.hidden,true);
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:headerProbe.result.value.x,y:headerProbe.result.value.y,button:'none'});
        const shown=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {const e=document.querySelector('#brand-version-info'),r=e.getBoundingClientRect(),s=getComputedStyle(e);
            const brand=document.querySelector('#brand-title').getBoundingClientRect(),sync=document.querySelector('#sync-info-button').getBoundingClientRect();
            return {hidden:e.hidden,text:e.textContent,visibility:s.visibility,width:r.width,height:r.height,position:s.position,border:s.borderTopWidth,
                below:r.top>=brand.bottom-.1,aboveSync:sync.top>=r.bottom-.1,
                inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1};})()`});
        assert.ok(!shown.exceptionDetails);assert.deepEqual(shown.result.value,{hidden:false,text:versionName,visibility:'visible',width:shown.result.value.width,height:shown.result.value.height,
            position:'static',border:'0px',below:true,aboveSync:true,inside:true});
        assert.ok(shown.result.value.width>0&&shown.result.value.height>0);
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.width-3,y:p.height-3,button:'none'});
        const hidden=await command('Runtime.evaluate',{returnByValue:true,expression:`document.querySelector('#brand-version-info').hidden`});
        assert.equal(hidden.result.value,true);
        const syncPoint=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {const s=document.createElement('div');
            s.id='fictional-sync-spacer';s.style.height='1500px';document.body.append(s);document.body.scrollTop=120;
            const r=document.querySelector('#sync-info-button').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`});
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:syncPoint.result.value.x,y:syncPoint.result.value.y,button:'none'});
        const syncShown=await command('Runtime.evaluate',{returnByValue:true,expression:`(() => {const e=document.querySelector('#sync-details'),r=e.getBoundingClientRect();
            return {visible:!e.hidden&&getComputedStyle(e).visibility==='visible',inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1};})()`});
        assert.deepEqual(syncShown.result.value,{visible:true,inside:true});
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.width-3,y:p.height-3,button:'none'});
        await command('Runtime.evaluate',{returnByValue:true,expression:`document.body.scrollTop=0;document.querySelector('#fictional-sync-spacer').remove()`});
        const wide=await sweepTabs('native toolbar popup');assert.equal(wide.width,p.width);assert.equal(wide.height,p.height);
        console.log(`PASS: every tab and sticky rows in actual toolbar popup (${wide.width}×${wide.height})`);
        if(process.env.BETTERSMS_NATIVE_TINY==='1') {
            assert.ok(wide.width<=400,`expected physical narrow-screen popup, got ${wide.width}×${wide.height}`);
            return;
        }
        const restore=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>{
            document.querySelector('#tab-homework').click();setTimeout(()=>resolve(true),400);})`});
        assert.ok(!restore.exceptionDetails);
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'none'});
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1});
        for(let i=1;i<=5;i++) await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+(p.end-p.x)*i/5,y:p.y,button:'left',buttons:1});
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.end,y:p.y,button:'left',clickCount:1});
        const checked=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
            const pill=document.querySelector('#liquid-glass-indicator').getBoundingClientRect(),tab=document.querySelector('#tab-analysis').getBoundingClientRect();
            resolve({selected:document.querySelector('#tab-analysis').getAttribute('aria-selected'),delta:Math.abs(pill.left-tab.left),
                hit:!!document.elementFromPoint(tab.left+tab.width/2,tab.top+tab.height/2)?.closest('#list-tabs')});},700))`});
        assert.ok(!checked.exceptionDetails);assert.equal(checked.result.value.selected,'true');
        assert.ok(checked.result.value.delta<2);assert.equal(checked.result.value.hit,true);
        const prepare=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>{
            document.querySelector('#tab-homework').click();const d=document.querySelector('#date-accordion');
            if(!d.open)d.querySelector('summary').click();setTimeout(()=>{const r=document.querySelector('#custom-date-picker-trigger').getBoundingClientRect();
            resolve({x:r.left+r.width/2,y:r.top+r.height/2});},650);})`});
        assert.ok(!prepare.exceptionDetails);const pos=prepare.result.value;
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:pos.x,y:pos.y,button:'none'});
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:pos.x,y:pos.y,button:'left',clickCount:1});
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:pos.x,y:pos.y,button:'left',clickCount:1});
        const opened=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
            const p=document.querySelector('#better-sms-date-picker'),day=p.querySelector('.glass-picker-day:not(:disabled)'),r=day.getBoundingClientRect(),b=p.getBoundingClientRect();
            resolve({visible:!p.hidden,filter:getComputedStyle(p).backdropFilter,inside:b.left>=0&&b.top>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1,
                day:day.dataset.date,x:r.left+r.width/2,y:r.top+r.height/2});},450))`});
        assert.ok(!opened.exceptionDetails);const date=opened.result.value;
        assert.equal(date.visible,true);assert.equal(date.inside,true);assert.match(date.filter,/blur/);
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:date.x,y:date.y,button:'none'});
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:date.x,y:date.y,button:'left',clickCount:1});
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:date.x,y:date.y,button:'left',clickCount:1});
        const selected=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>resolve({
            value:document.querySelector('#custom-date').value,hidden:document.querySelector('#better-sms-date-picker').hidden}),450))`});
        assert.ok(!selected.exceptionDetails);assert.equal(selected.result.value.value,date.day);assert.equal(selected.result.value.hidden,true);
        const readySubject=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>{
            const d=document.querySelector('#profile-accordion');if(!d.open)d.querySelector('summary').click();
            setTimeout(()=>{const r=document.querySelector('#profile-math-glass-trigger').getBoundingClientRect();
                resolve({x:r.left+r.width/2,y:r.top+r.height/2});},650);})`});
        assert.ok(!readySubject.exceptionDetails);const subjectPoint=readySubject.result.value;
        async function nativeClick(point){
            await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y,button:'none'});
            await command('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
            await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
        }
        await nativeClick(subjectPoint);
        const subjectOption=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
            const p=document.querySelector('#better-sms-subject-picker'),r=p.querySelector('[data-index="1"]').getBoundingClientRect(),b=p.getBoundingClientRect();
            resolve({visible:!p.hidden,inside:b.left>=0&&b.top>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1,x:r.left+r.width/2,y:r.top+r.height/2});},450))`});
        assert.ok(!subjectOption.exceptionDetails);assert.equal(subjectOption.result.value.visible,true);assert.equal(subjectOption.result.value.inside,true);
        await nativeClick(subjectOption.result.value);
        const chosen=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>resolve({
            index:document.querySelector('#profile-math').selectedIndex,hidden:document.querySelector('#better-sms-subject-picker').hidden}),450))`});
        assert.ok(!chosen.exceptionDetails);assert.deepEqual(chosen.result.value,{index:1,hidden:true});
        await nativeClick(subjectPoint);
        const firstOption=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>{
            const r=document.querySelector('#better-sms-subject-options [data-index="0"]').getBoundingClientRect();resolve({x:r.left+r.width/2,y:r.top+r.height/2});},450))`});
        assert.ok(!firstOption.exceptionDetails);await nativeClick(firstOption.result.value);
        const reset=await command('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>setTimeout(()=>resolve({
            index:document.querySelector('#profile-math').selectedIndex,hidden:document.querySelector('#better-sms-subject-picker').hidden}),450))`});
        assert.ok(!reset.exceptionDetails);assert.deepEqual(reset.result.value,{index:0,hidden:true});
    }finally{
        await cdp.send('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});await cdp.detach();
    }
}
async function seedWorker(worker) {
    await worker.evaluate(async ({initial,completedId})=>{
        // Let the extension's first-install tutorial write finish before the
        // synthetic done flag, avoiding a nondeterministic guide overlay.
        let initialized=false;
        for(let n=0;n<200;n++){
            const state=await chrome.storage.local.get('betterSmsTutorialV1');
            if(state.betterSmsTutorialV1!==undefined){initialized=true;break;}
            await new Promise(resolve=>setTimeout(resolve,25));
        }
        if(!initialized)throw new Error('Tutorial install state did not initialize');
        await chrome.storage.local.set({savedState:initial,completedHomeworkMap:{[completedId]:true},betterSmsTutorialV1:'done'});
    },{initial,completedId});
}
async function tinyViewport() {
    const context=await launch(source,{width:240,height:240});
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;await seedWorker(worker);
        const page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
        const summary=page.locator('#date-accordion > summary');await summary.scrollIntoViewIfNeeded();await summary.click();
        const trigger=page.locator('#custom-date-picker-trigger');await trigger.scrollIntoViewIfNeeded();
        // August 31 falls in a sixth calendar row, below a very short viewport.
        await page.evaluate(()=>{document.querySelector('#custom-date').value='2026-08-31';});await trigger.click();
        const panel=page.locator('#better-sms-date-picker');await panel.waitFor({state:'visible'});await page.waitForTimeout(300);
        await pickerBounds(page);const focus=await page.evaluate(()=>{const p=document.querySelector('#better-sms-date-picker'),d=document.activeElement;
            const a=p.getBoundingClientRect(),b=d.getBoundingClientRect();return {date:d.dataset.date,scroll:p.scrollTop,inside:b.top>=a.top-1&&b.bottom<=a.bottom+1};});
        assert.equal(focus.date,'2026-08-31');assert.equal(focus.inside,true);assert.ok(focus.scroll>0);
        await pickerScreenshot(page,'picker-tiny-light');await page.keyboard.press('ArrowLeft');
        assert.equal(await page.evaluate(()=>document.activeElement.dataset.date),'2026-08-30');
        await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
        console.log('PASS: 240×240 popup keeps the focused date visible inside the scrollable glass picker');
    } finally {await close(context);}
}
async function mainBrowser() {
    const context=await launch(source), errors=[];
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;
        await seedWorker(worker);
        const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
        await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        assert.equal(await page.locator('#hw-list .hw-card').count(),2);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),false);
        assert.equal(await page.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.hw-checkbox').isChecked(),true);
        assert.equal(await page.locator('#motion-style').inputValue(),'glass');
        assert.deepEqual(await page.locator('#motion-style option').evaluateAll(options=>options.map(o=>o.value)),['glass','slide','fade','off']);
        const lens=await page.evaluate(()=>{const p=document.querySelector('#liquid-glass-indicator'),m=document.querySelector('#liquid-glass-map');
            return {ready:p.dataset.ready,lens:p.dataset.lens,filter:getComputedStyle(p).backdropFilter,width:Number(m.getAttribute('width')),
                height:Number(m.getAttribute('height'))};});
        assert.equal(lens.ready,'true');assert.equal(lens.lens,'ready');assert.match(lens.filter,/better-sms-liquid-lens/);
        assert.ok(lens.width>10&&lens.height>10);
        const optical=await opticalProbe(page);
        console.log(`PASS: real capsule edge refraction on synthetic checkerboard (edge ${optical.edge.toFixed(2)}, center ${optical.center.toFixed(2)})`);
        await nativePopupProbe(context,worker,page,id);
        console.log('PASS: real toolbar popup, visible version hover, pinned title and sync, native drag, date and subject selection');
        await clickTab(page,'homework');await dragTab(page,'homework','analysis');
        await dragTab(page,'analysis','calendar');await dragTab(page,'calendar','homework');
        console.log('PASS: liquid tab capsule follows pointer, stretches, snaps both directions and remains clickable');
        await dragContent(page,'left');await page.locator('#tab-reminders[aria-selected="true"]').waitFor();
        await touchSwipe(page,'right');await page.locator('#tab-homework[aria-selected="true"]').waitFor();
        await preserveTextSelection(page);await nestedScroller(page);
        const cb=page.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.hw-checkbox');assert.equal(await cb.isChecked(),true);await cb.click();assert.equal(await cb.isChecked(),false);
        await cb.click();assert.equal(await cb.isChecked(),true);
        console.log('PASS: mouse/touch content swipes, nested horizontal scrolling and completion controls');
        await clickTab(page,'homework');const surface=await installSwipeSurface(page);
        await page.mouse.move(surface.x+surface.width/2,surface.y+surface.height/2);await page.mouse.wheel(75,0);
        await page.locator('#tab-reminders[aria-selected="true"]').waitFor();
        await page.mouse.wheel(90,0);await page.waitForTimeout(100);
        assert.equal(await page.locator('#tab-reminders').getAttribute('aria-selected'),'true');
        console.log('PASS: trackpad horizontal gesture and one-switch momentum guard');
        await clickTab(page,'homework');
        await page.locator('#tab-homework').focus();await page.keyboard.press('ArrowRight');
        assert.equal(await page.locator('#tab-reminders').getAttribute('aria-selected'),'true');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'tab-reminders');
        await settings(page);await page.locator('input[name="view-mode"][value="stacked"]').check();await closeSettings(page);
        await clickTab(page,'homework');assert.equal(await page.locator('#tab-reminders').isHidden(),true);
        await dragContent(page,'left');await page.locator('#tab-analysis[aria-selected="true"]').waitFor();
        await settings(page);await page.locator('input[name="view-mode"][value="tabs"]').check();
        await page.locator('input[name="theme"][value="dark"]').check();await closeSettings(page);
        await clickTab(page,'homework');await alignment(page,'homework');await tabScreenshot(page,'tabs-wide-dark');
        await page.setViewportSize({width:320,height:480});await page.waitForTimeout(200);
        await alignment(page,'homework');await tabScreenshot(page,'tabs-narrow-dark');
        await settings(page);await page.locator('input[name="theme"][value="light"]').check();await closeSettings(page);
        await alignment(page,'homework');await tabScreenshot(page,'tabs-narrow-light');
        await page.setViewportSize({width:800,height:600});await page.waitForTimeout(200);
        console.log('PASS: keyboard, stacked layout, light/dark and narrow viewport');
        for(const [style,speed,duration] of [['slide','slow',520],['fade','fast',180],['glass','normal',320]]){
            await chooseStyle(page,style,speed);await clickTab(page,'homework');
            const result=await page.evaluate(()=>{document.querySelector('#tab-reminders').click();const a=document.querySelector('#reminders-section').getAnimations().find(a=>a.id==='better-sms-tab');
                return a?{duration:a.effect.getTiming().duration,frames:a.effect.getKeyframes().map(f=>({transform:f.transform,opacity:f.opacity}))}:null;});
            assert.ok(result);assert.equal(result.duration,duration);
            assert.match(result.frames[0].transform,style==='fade'?/translateY/:/translateX/);
        }
        await settings(page);await selectMotionStyle(page,'glass');
        const preview=await page.evaluate(()=>{document.querySelector('#motion-preview-button').click();const a=document.querySelector('#motion-preview-card').getAnimations().find(a=>a.id==='better-sms-motion-preview');
            return a?{frames:a.effect.getKeyframes().length,duration:a.effect.getTiming().duration}:null;});
        assert.equal(preview.frames,3);assert.equal(preview.duration,320);await closeSettings(page);
        await page.emulateMedia({reducedMotion:'reduce'});await clickTab(page,'homework');
        const reduced=await page.evaluate(()=>{document.querySelector('#tab-reminders').click();return document.querySelector('#reminders-section').getAnimations().some(a=>a.id==='better-sms-tab');});
        assert.equal(reduced,false);await alignment(page,'reminders');
        await page.emulateMedia({reducedMotion:'no-preference'});await chooseStyle(page,'off');
        assert.equal(await page.locator('#liquid-glass-indicator').isVisible(),false);
        await page.locator('#profile-accordion > summary').click();
        const menuAnimated=await page.locator('#profile-menu').evaluate(el=>el.getAnimations().some(a=>a.id==='better-sms-profile-menu'));
        assert.equal(menuAnimated,false);await page.locator('#profile-accordion > summary').click();
        await clickTab(page,'homework');await dragContent(page,'left');await page.locator('#tab-reminders[aria-selected="true"]').waitFor();
        await verifyExistingFeatures(page);
        await checkPickerAndGlobalMotion(page);
        await chooseStyle(page,'glass','normal');await clickTab(page,'homework');
        await page.emulateMedia({forcedColors:'active'});
        const contrast=await page.evaluate(()=>({filter:getComputedStyle(document.querySelector('#liquid-glass-indicator')).backdropFilter,
            pill:getComputedStyle(document.querySelector('#liquid-glass-indicator')).backgroundColor,
            text:getComputedStyle(document.querySelector('#tab-homework')).color}));
        assert.equal(contrast.filter,'none');assert.notEqual(contrast.pill,contrast.text);
        await page.emulateMedia({forcedColors:'none'});
        const after=await stored(page);assert.equal(after.savedState.futureFlag,'fictional-kept');assert.equal(after.completedHomeworkMap[completedId],true);
        assert.deepEqual(errors,[]);
        console.log('PASS: subject menu, date filters, analysis, calendar and six-step tutorial');
        console.log('PASS: existing slide/fade/off, speed, preview, reduced motion, menu and saved completion');
    } finally {await close(context);}
}
async function upgradeBrowser(oldExtension,index,style,lowPerformance) {
    const destination=path.join(scratch,`upgrade-${index}`);
    fs.cpSync(oldExtension,destination,{recursive:true,filter:file=>!file.split(path.sep).includes('node_modules')});
    const oldVersion=JSON.parse(fs.readFileSync(path.join(destination,'manifest.json'),'utf8')).version;
    const context=await launch(destination,{width:1000,height:800});
    try {
        const manager=await context.newPage();await manager.goto('chrome://extensions/');
        const toggle=manager.locator('#devMode');if(!await toggle.evaluate(el=>el.checked))await toggle.click();
        const item=manager.locator('extensions-item').first();await item.waitFor({state:'attached'});
        const id=await item.getAttribute('id');assert.ok(id);
        const page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);
        const oldState={...initial,dateFilter:'CUSTOM',customDate:fixedDate,mathGroup:'Gp6',x1:'PHY',x2:'CHEM',x3:'ICT',
            viewMode:'stacked',theme:'dark',activeTab:'homework'};
        if(style){oldState.motionStyle=style;oldState.motionSpeed=style==='fade'?'fast':'slow';}
        else {delete oldState.motionStyle;delete oldState.motionSpeed;}
        if(typeof lowPerformance==='boolean')oldState.lowPerformance=lowPerformance;
        await page.evaluate(({oldState,completedId,completedReminderId})=>chrome.storage.local.set({savedState:oldState,
            completedHomeworkMap:{[completedId]:true,[completedReminderId]:true},betterSmsTutorialV1:'done'}),{oldState,completedId,completedReminderId});
        await page.reload();await synced(page);
        if(['1.17.0','1.17.1','1.18.0'].includes(oldVersion))assert.equal(await page.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.hw-checkbox').isChecked(),true);
        else assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        assert.equal(await page.locator('#reminder-list .hw-checkbox').first().isChecked(),true);
        const before=await stored(page);
        for(const key of ['mathGroup','x1','x2','x3']) assert.equal(before.savedState[key],oldState[key]);
        await page.close();
        fs.cpSync(source,destination,{recursive:true,force:true,filter:file=>!file.split(path.sep).includes('node_modules')});
        await item.locator('#dev-reload-button').click();
        let updated=false;
        for(let n=0;n<100;n++){
            updated=await item.evaluate((el,expected)=>el.data&&[expected.version,expected.versionName].includes(el.data.version),{version,versionName}).catch(()=>false);
            if(updated)break;await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert.ok(updated,'Chrome did not reload new version');assert.equal(await item.getAttribute('id'),id);
        const next=await context.newPage();await next.goto(`chrome-extension://${id}/popup.html`);await synced(next);
        assert.equal(await next.evaluate(()=>chrome.runtime.getManifest().version),version);
        const after=await stored(next);
        for(const key of Object.keys(before.savedState||{})) assert.deepEqual(after.savedState[key],before.savedState[key],`upgrade changed ${key}`);
        assert.deepEqual(after.completedHomeworkMap,before.completedHomeworkMap);
        for(const [key,id] of [['mathGroup','profile-math'],['x1','profile-x1'],['x2','profile-x2'],['x3','profile-x3']]) {
            assert.equal(await next.locator(`#${id}`).inputValue(),oldState[key]);
            assert.equal(await next.locator(`#${id}-glass-trigger`).textContent(),
                await next.locator(`#${id}`).evaluate(el=>el.options[el.selectedIndex].label));
        }
        assert.equal(await next.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.hw-checkbox').isChecked(),true);
        assert.equal(await next.locator('#reminder-list .hw-checkbox').first().isChecked(),true);
        assert.equal(await next.locator('#hw-list .hw-card').filter({hasText:fictionalName}).locator('.completion-badge').isVisible(),true);
        assert.equal(await next.locator('#reminder-list .completion-badge').first().isVisible(),true);
        const savedStyle=before.savedState?.motionStyle;
        assert.equal(await next.locator('#motion-style').inputValue(),savedStyle==='book'?'glass':savedStyle||'slide');
        assert.equal(await next.locator('#motion-speed').inputValue(),{slow:'0',normal:'1',fast:'2'}[before.savedState?.motionSpeed||'normal']);
        assert.equal(await next.locator('#low-performance').isChecked(),before.savedState?.lowPerformance===true);
        assert.equal(await next.locator('#custom-date').inputValue(),fixedDate);
        assert.match(await next.locator('#custom-date-picker-trigger').textContent(),/2026年10月29日/);
        await next.locator('#date-accordion > summary').click();
        await next.locator('#custom-date-picker-trigger').click();
        await next.locator(`#better-sms-date-picker [data-date="${fixedDate}"]`).click();
        const afterPicker=await stored(next);
        for(const key of Object.keys(before.savedState||{})) assert.deepEqual(afterPicker.savedState[key],before.savedState[key],`date picker changed ${key}`);
        assert.deepEqual(afterPicker.completedHomeworkMap,before.completedHomeworkMap);
        console.log(`PASS: same-ID update ${oldVersion} → ${version}, ${style||'legacy default'}${typeof lowPerformance==='boolean'?`, low performance ${lowPerformance}`:''}, settings and completion retained`);
    }finally{await close(context);}
}
async function subjectAndCardsProbe(viewport={width:800,height:600}) {
    const context=await launch(source,viewport), errors=[];
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;await seedWorker(worker);
        const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
        await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        // Replace only labels in this isolated test profile; values and order remain untouched.
        // This guarantees that neither screenshots nor test failures show real option labels.
        await page.evaluate(()=>{
            for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
                const select=document.getElementById(id);
                [...select.options].forEach((option,index)=>{option.textContent=index===0?'全部（虛構）':`虛構選項 ${index}`;});
                select.dispatchEvent(new Event('change',{bubbles:true}));
            }
        });
        await waitSaved(page,{mathGroup:'ALL',x1:'ALL',x2:'ALL',x3:'ALL'});
        await clickTab(page,'homework');
        const cards=page.locator('#hw-list .hw-card');await cards.first().waitFor({state:'visible'});
        assert.equal(await cards.count(),2);
        const finished=cards.filter({hasText:fictionalName}),unfinished=page.locator('#hw-list .hw-card:not(.completed)');
        assert.equal(await finished.locator('.hw-checkbox').isChecked(),true);
        const completeStyle=await finished.evaluate(el=>({opacity:getComputedStyle(el).opacity,
            content:getComputedStyle(el.querySelector('.content')).textDecorationLine,
            subject:getComputedStyle(el.querySelector('.subject')).textDecorationLine,
            checkbox:el.querySelector('.hw-checkbox').checked}));
        assert.deepEqual(completeStyle,{opacity:'1',content:'none',subject:'none',checkbox:true});
        assert.equal(await unfinished.locator('.card-line-icon').count(),3);
        const pendingStyle=await unfinished.evaluate(el=>({background:getComputedStyle(el).backgroundImage,
            radius:getComputedStyle(el).borderTopLeftRadius,filter:getComputedStyle(el).backdropFilter}));
        assert.match(pendingStyle.background,/gradient/);assert.match(pendingStyle.filter,/blur/);
        if(screens){fs.mkdirSync(screens,{recursive:true});await finished.screenshot({path:path.join(screens,'fictional-card-completed-light.png')});
            await unfinished.screenshot({path:path.join(screens,'fictional-card-pending-light.png')});}
        await unfinished.locator('.content').evaluate(el=>{el.textContent='Fictional long description '.repeat(45);});
        const long=await unfinished.locator('.content').evaluate(el=>({wide:el.scrollWidth<=el.clientWidth+1,
            high:el.scrollHeight<=el.clientHeight+1,lines:el.getBoundingClientRect().height>40}));
        assert.deepEqual(long,{wide:true,high:true,lines:true});
        await finished.locator('.hw-checkbox').uncheck();
        await page.waitForFunction(id=>new Promise(resolve=>chrome.storage.local.get('completedHomeworkMap',data=>resolve(!data.completedHomeworkMap?.[id]))),completedId);
        await finished.locator('.hw-checkbox').check();
        await page.waitForFunction(id=>new Promise(resolve=>chrome.storage.local.get('completedHomeworkMap',data=>resolve(data.completedHomeworkMap?.[id]===true))),completedId);
        await clickTab(page,'reminders');const reminder=page.locator('#reminder-list .hw-card').first();await reminder.waitFor({state:'visible'});
        const reminderStyle=await reminder.evaluate(el=>({background:getComputedStyle(el).backgroundImage,
            radius:getComputedStyle(el).borderTopLeftRadius,filter:getComputedStyle(el).backdropFilter}));
        assert.deepEqual(reminderStyle,pendingStyle);assert.equal(await reminder.locator('.card-line-icon').count(),3);
        await reminder.locator('.hw-checkbox').check();
        assert.equal(await reminder.evaluate(el=>getComputedStyle(el.querySelector('.content')).textDecorationLine),'none');
        await reminder.locator('.hw-checkbox').uncheck();
        await clickTab(page,'homework');

        await chooseStyle(page,'glass','slow');
        const summary=page.locator('#profile-accordion > summary');await summary.scrollIntoViewIfNeeded();await summary.click();
        const profile=page.locator('#profile-menu');await profile.waitFor({state:'visible'});
        await page.waitForTimeout(550);
        assert.match(await profile.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        const math=page.locator('#profile-math-glass-trigger');assert.equal(await page.locator('#profile-math').isHidden(),true);
        assert.equal(await math.getAttribute('role'),'combobox');
        const opening=await page.evaluate(()=>{document.querySelector('#profile-math-glass-trigger').click();
            const panel=document.querySelector('#better-sms-subject-picker');const a=panel.getAnimations().find(x=>x.id==='better-sms-ui-subject-picker');
            return {visible:!panel.hidden,duration:a?.effect.getTiming().duration};});
        assert.deepEqual(opening,{visible:true,duration:406});
        const popup=page.locator('#better-sms-subject-picker');await popup.waitFor({state:'visible'});
        const popupBox=await popup.boundingBox(),rootBox=await page.locator('html').boundingBox();
        assert.ok(popupBox.x>=0&&popupBox.y>=0&&popupBox.x+popupBox.width<=rootBox.width+1&&popupBox.y+popupBox.height<=rootBox.height+1);
        assert.equal(await page.locator('#better-sms-subject-options').getAttribute('role'),'listbox');
        await page.keyboard.press('ArrowDown');assert.equal(await math.getAttribute('aria-activedescendant'),'better-sms-subject-option-1');
        await page.keyboard.press('Enter');await waitSaved(page,{mathGroup:'Gp1'});
        assert.equal(await page.locator('#profile-math').inputValue(),'Gp1');assert.equal(await math.getAttribute('aria-expanded'),'false');
        await math.click();await page.keyboard.press('End');await page.keyboard.press('Escape');
        assert.equal(await page.locator('#profile-math').inputValue(),'Gp1');assert.equal(await profile.isVisible(),true);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'profile-math-glass-trigger');
        await math.click();await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="0"]').click();await waitSaved(page,{mathGroup:'ALL'});
        // Immediate reversals must not leave a stale closing animation hiding
        // the newly opened picker or change any of the selected values.
        await page.evaluate(()=>{
            const first=document.querySelector('#profile-x1-glass-trigger'),second=document.querySelector('#profile-x2-glass-trigger');
            for(let n=0;n<5;n++){first.click();first.click();second.click();}
            first.click();
        });
        await page.waitForTimeout(550);
        assert.equal(await page.locator('#profile-x1-glass-trigger').getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('#profile-x2-glass-trigger').getAttribute('aria-expanded'),'false');
        assert.equal(await popup.isVisible(),true);assert.equal(await page.locator('#profile-x1').inputValue(),'ALL');
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        for(const key of ['x1','x2','x3']){
            const trigger=page.locator(`#profile-${key}-glass-trigger`);await trigger.click();
            await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="1"]').click();
            await page.waitForFunction(key=>new Promise(resolve=>chrome.storage.local.get('savedState',data=>resolve(
                data.savedState?.[key]===document.querySelector(`#profile-${key}`).value))),key);
            assert.equal(await page.locator(`#profile-${key}`).evaluate(el=>el.selectedIndex),1);
            await trigger.click();await pauseSubjectMenu(page);await page.locator('#better-sms-subject-options [data-index="0"]').click();await waitSaved(page,{[key]:'ALL'});
        }
        const trigger=page.locator('#profile-x1-glass-trigger');await trigger.click();await popup.waitFor({state:'visible'});
        await page.waitForTimeout(450);
        if(screens){await profile.screenshot({path:path.join(screens,'fictional-subject-panel-light.png')});
            await popup.screenshot({path:path.join(screens,'fictional-subject-options-light.png')});
            await page.screenshot({path:path.join(screens,'fictional-full-light.png')});}
        await summary.click();await popup.waitFor({state:'hidden'});assert.equal(await summary.getAttribute('aria-expanded'),'false');
        await chooseStyle(page,'off','slow');await summary.scrollIntoViewIfNeeded();await summary.click();
        const off=await page.evaluate(()=>{const trigger=document.querySelector('#profile-x2-glass-trigger');trigger.click();
            return {panel:document.querySelector('#better-sms-subject-picker').getAnimations().some(a=>a.id==='better-sms-ui-subject-picker'),
                click:trigger.getAnimations().some(a=>a.id==='better-sms-click')};});
        assert.deepEqual(off,{panel:false,click:false});await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await summary.click();
        for(const [speed,duration] of [['normal',250],['fast',140]]) {
            await chooseStyle(page,'glass',speed);await summary.scrollIntoViewIfNeeded();await summary.click();
            const actual=await page.evaluate(()=>{document.querySelector('#profile-x2-glass-trigger').click();
                return document.querySelector('#better-sms-subject-picker').getAnimations().find(a=>a.id==='better-sms-ui-subject-picker')?.effect.getTiming().duration;});
            assert.equal(actual,duration);await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await summary.click();
        }
        await chooseStyle(page,'glass','fast');await page.emulateMedia({reducedMotion:'reduce'});
        await summary.scrollIntoViewIfNeeded();await summary.click();
        const reduced=await page.evaluate(()=>{document.querySelector('#profile-x2-glass-trigger').click();
            return document.querySelector('#better-sms-subject-picker').getAnimations().some(a=>a.id==='better-sms-ui-subject-picker');});
        assert.equal(reduced,false);await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await summary.click();
        await page.emulateMedia({reducedMotion:'no-preference'});
        await settings(page);await page.locator('input[name="theme"][value="dark"]').check();await closeSettings(page);
        await clickTab(page,'homework');const darkCard=page.locator('#hw-list .hw-card.completed');
        if(screens)await darkCard.screenshot({path:path.join(screens,'fictional-card-completed-dark.png')});
        await summary.scrollIntoViewIfNeeded();await summary.click();await trigger.click();await popup.waitFor({state:'visible'});await page.waitForTimeout(220);
        if(screens)await popup.screenshot({path:path.join(screens,'fictional-subject-options-dark.png')});
        const media=await context.newCDPSession(page);
        await media.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
        const opaque=await page.evaluate(()=>({supported:matchMedia('(prefers-reduced-transparency: reduce)').matches,
            popup:getComputedStyle(document.querySelector('#better-sms-subject-picker')).backdropFilter,
            card:getComputedStyle(document.querySelector('#hw-list .hw-card')).backdropFilter,
            background:getComputedStyle(document.querySelector('#better-sms-subject-picker')).backgroundImage}));
        assert.equal(opaque.supported,true);assert.equal(opaque.popup,'none');assert.equal(opaque.card,'none');assert.equal(opaque.background,'none');
        await media.send('Emulation.setEmulatedMedia',{features:[]});await media.detach();
        await page.emulateMedia({forcedColors:'active'});
        const high=await popup.evaluate(el=>({filter:getComputedStyle(el).backdropFilter,
            bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
        assert.equal(high.filter,'none');assert.notEqual(high.bg,high.color);
        await page.emulateMedia({forcedColors:'none'});await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await summary.click();
        await page.setViewportSize({width:320,height:480});await page.waitForTimeout(250);
        await summary.scrollIntoViewIfNeeded();await summary.click();await profile.waitFor({state:'visible'});
        assert.equal(await page.locator('#profile-menu .profile-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
        await trigger.scrollIntoViewIfNeeded();await trigger.click();await popup.waitFor({state:'visible'});
        const small=await popup.boundingBox();assert.ok(small.x>=0&&small.y>=0&&small.x+small.width<=320+1&&small.y+small.height<=480+1);
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await summary.click();
        const end=await stored(page);assert.equal(end.savedState.futureFlag,'fictional-kept');assert.equal(end.completedHomeworkMap[completedId],true);
        assert.deepEqual(errors,[]);
        console.log('PASS: glass subjects and cards, keyboard, original values, both completion states, themes, motion and constrained layout');
    }finally{await close(context);}
}

async function subjectFilteringProbe() {
    const context=await launch(source,{width:800,height:600},'groups');
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;await seedWorker(worker);
        const page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        await clickTab(page,'homework');
        const homework=page.locator('#hw-list'),reminders=page.locator('#reminder-list');
        async function visibleContent(own,hidden) {
            for (const list of [homework,reminders]) {
                const text=await list.textContent();assert.match(text,new RegExp(`${own} fictional`));
                assert.doesNotMatch(text,new RegExp(`${hidden} fictional`));
            }
        }
        const summary=page.locator('#profile-accordion > summary');await summary.scrollIntoViewIfNeeded();await summary.click();
        const trigger=page.locator('#profile-math-glass-trigger');
        async function choose(index,value) {
            await trigger.click();await pauseSubjectMenu(page);await page.locator(`#better-sms-subject-options [data-index="${index}"]`).click();
            await waitSaved(page,{mathGroup:value});
        }
        assert.match(await homework.textContent(),/Gp1 fictional/);assert.match(await homework.textContent(),/Gp2 fictional/);
        await choose(1,'Gp1');await visibleContent('Gp1','Gp2');await summary.click();
        await homework.locator('.hw-checkbox').check();
        const afterCheck=await stored(page);assert.ok(Object.values(afterCheck.completedHomeworkMap).includes(true));
        await summary.click();await choose(2,'Gp2');await visibleContent('Gp2','Gp1');
        await choose(1,'Gp1');await visibleContent('Gp1','Gp2');
        assert.equal(await homework.locator('.hw-checkbox').isChecked(),true);
        await choose(0,'ALL');assert.match(await homework.textContent(),/Gp1 fictional/);assert.match(await homework.textContent(),/Gp2 fictional/);
        const after=await stored(page);assert.deepEqual(after.completedHomeworkMap,afterCheck.completedHomeworkMap);
        console.log('PASS: glass subject filtering works for homework and reminders and retains hidden completion');
    }finally{await close(context);}
}

async function subjectTinyProbe() {
    const context=await launch(source,{width:240,height:240});
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;await seedWorker(worker);
        const page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
        await page.evaluate(()=>{for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
            const select=document.getElementById(id);[...select.options].forEach((option,index)=>{option.textContent=index?'虛構選項 '+index:'全部（虛構）';});
            select.dispatchEvent(new Event('change',{bubbles:true}));
        }});
        const summary=page.locator('#profile-accordion > summary');await summary.scrollIntoViewIfNeeded();await summary.click();
        const trigger=page.locator('#profile-x3-glass-trigger');await trigger.scrollIntoViewIfNeeded();await trigger.click();
        const popup=page.locator('#better-sms-subject-picker');await popup.waitFor({state:'visible'});
        const r=await popup.boundingBox();assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=241&&r.y+r.height<=241);
        await page.keyboard.press('End');await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('#profile-x3').selectedIndex>0);
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        console.log('PASS: 240×240 subject picker, scrolling and keyboard selection');
    }finally{await close(context);}
}
async function nativeOnly() {
    const context=await launch(source,process.env.BETTERSMS_NATIVE_TINY==='1'?{width:240,height:240}:{width:800,height:600});
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;await seedWorker(worker);
        const page=await context.newPage();await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        await nativePopupProbe(context,worker,page,id);
    } finally {await close(context);}
}
(async()=>{
    try{
        if (process.env.BETTERSMS_NATIVE_ONLY === '1') { await nativeOnly(); return; }
        if (process.env.BETTERSMS_FILTER_ONLY === '1') { await subjectFilteringProbe(); return; }
        if (process.env.BETTERSMS_SUBJECT_TINY === '1') { await subjectTinyProbe(); return; }
        if (process.env.BETTERSMS_SUBJECT_ONLY === '1') { await subjectAndCardsProbe(); return; }
        if (process.env.BETTERSMS_TINY_ONLY === '1') { await tinyViewport(); return; }
        if (process.env.BETTERSMS_UPGRADE_ONLY !== '1') {
            await mainBrowser();await subjectAndCardsProbe();await subjectFilteringProbe();await subjectTinyProbe();await tinyViewport();
        }
        let index=0;
        for(const old of oldExtensions){
            const v=JSON.parse(fs.readFileSync(path.join(old,'manifest.json'),'utf8')).version;
            const cases=['1.14.0','1.15.0','1.16.0','1.16.1','1.17.0','1.17.1','1.18.0'].includes(v)?['glass','slide','fade','off']:v==='1.13.2'?['book','slide','fade','off']:
                ['1.13.0','1.13.1'].includes(v)?['book']:[null];
            for(const style of cases)for(const low of ['1.17.0','1.17.1','1.18.0'].includes(v)?[false,true]:[undefined])await upgradeBrowser(old,++index,style,low);
        }
        console.log(`ALL CHROMIUM CHECKS PASSED (${index} same-ID updates)`);
    }finally{fs.rmSync(scratch,{recursive:true,force:true});}
})().catch(error=>{console.error('BROWSER CHECK FAILED:',error.stack||error.message);process.exitCode=1;});
