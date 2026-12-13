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
const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-1140-smoke-'));
const screens = process.env.BETTERSMS_SCREENSHOT_DIR || '';
const oldExtensions = (process.env.BETTERSMS_OLD_EXTENSIONS || '').split(path.delimiter).filter(Boolean);
const fixedDate = '2026-10-29';
const fictionalTeacher = '示例老師', fictionalName = '虛構閱讀練習';
const completedId = `29/10/2026_English_${fictionalName}_${fictionalTeacher}`;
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
async function launch(extension, viewport={width:800,height:600}) {
    const dir=path.join(scratch,`profile-${++contextNumber}`);
    const context=await chromium.launchPersistentContext(dir,{headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-sandbox',
            '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    await context.route('**/*',async route=>{
        const url=route.request().url();
        if (url.startsWith('chrome-extension:') || url.startsWith('data:')) return route.continue();
        if (!url.startsWith('https://sms.twghlkss.edu.hk/')) return route.abort();
        const request=new URL(url); let body='';
        if (request.pathname==='/student/records.php') body=fakeRecords(request.searchParams.get('date') || fixedDate);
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
async function settings(page) {if(await page.locator('#settings-panel').isHidden()) await page.locator('#settings-button').click();}
async function closeSettings(page) {if(await page.locator('#settings-panel').isVisible()) await page.locator('#settings-close').click();}
async function synced(page) {await page.locator('#sync-status.synced').waitFor({state:'visible',timeout:15000});}
async function stored(page) {return page.evaluate(()=>new Promise(resolve=>chrome.storage.local.get(null,resolve)));}
async function waitSaved(page, fields) {
    await page.waitForFunction(expected=>new Promise(resolve=>chrome.storage.local.get('savedState',data=>resolve(
        Object.entries(expected).every(([key,value])=>data.savedState && data.savedState[key]===value)))),fields,{timeout:10000});
}
async function chooseStyle(page,style,speed='normal') {
    await settings(page); await page.locator('#motion-style').selectOption(style);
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
    const menu=await page.evaluate(()=>{
        const summary=document.querySelector('#profile-accordion > summary'),panel=document.querySelector('#profile-menu');
        summary.click();const a=panel.getAnimations().find(animation=>animation.id==='better-sms-profile-menu');
        return {expanded:summary.getAttribute('aria-expanded'),duration:a?.effect.getTiming().duration,interactive:!panel.inert};
    });
    assert.deepEqual(menu,{expanded:'true',duration:520,interactive:true});
    await page.locator('#profile-math').selectOption('Gp2');await waitSaved(page,{mathGroup:'Gp2'});
    await page.locator('#profile-math').selectOption('ALL');await waitSaved(page,{mathGroup:'ALL'});
    await page.locator('#profile-accordion > summary').click();
    await page.locator('#date-accordion > summary').click();
    await page.locator('#date-accordion .date-btn[data-date-filter="TODAY"]').click();
    assert.equal(await page.locator('#date-filter-summary').textContent(),'今天');
    assert.equal(await page.locator('#hw-list .hw-card').count(),1);
    await page.locator('#date-accordion .date-btn[data-date-filter="ALL"]').click();
    await page.locator('#date-accordion > summary').click();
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
    await clickTab(page,'homework');assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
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
    }finally{
        await cdp.send('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});await cdp.detach();
    }
}
async function mainBrowser() {
    const context=await launch(source), errors=[];
    try {
        const worker=await workerFor(context),id=new URL(worker.url()).host;
        await worker.evaluate(({initial,completedId})=>chrome.storage.local.set({savedState:initial,
            completedHomeworkMap:{[completedId]:true},betterSmsTutorialV1:'done'}),{initial,completedId});
        const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
        await page.goto(`chrome-extension://${id}/popup.html`);await synced(page);
        assert.equal(await page.locator('#hw-list .hw-card').count(),2);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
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
        console.log('PASS: real toolbar action popup and native pointer drag');
        await clickTab(page,'homework');await dragTab(page,'homework','analysis');
        await dragTab(page,'analysis','calendar');await dragTab(page,'calendar','homework');
        console.log('PASS: liquid tab capsule follows pointer, stretches, snaps both directions and remains clickable');
        await dragContent(page,'left');await page.locator('#tab-reminders[aria-selected="true"]').waitFor();
        await touchSwipe(page,'right');await page.locator('#tab-homework[aria-selected="true"]').waitFor();
        await preserveTextSelection(page);await nestedScroller(page);
        const cb=page.locator('#hw-list .hw-checkbox').first();assert.equal(await cb.isChecked(),true);await cb.click();assert.equal(await cb.isChecked(),false);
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
        await settings(page);await page.locator('#motion-style').selectOption('glass');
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
async function upgradeBrowser(oldExtension,index,style) {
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
        const oldState={...initial,mathGroup:'ALL',viewMode:'stacked',theme:'dark',activeTab:'homework'};
        if(style){oldState.motionStyle=style;oldState.motionSpeed=style==='fade'?'fast':'slow';}
        else {delete oldState.motionStyle;delete oldState.motionSpeed;}
        await page.evaluate(({oldState,completedId})=>chrome.storage.local.set({savedState:oldState,
            completedHomeworkMap:{[completedId]:true},betterSmsTutorialV1:'done'}),{oldState,completedId});
        await page.reload();await synced(page);
        assert.equal(await page.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        const before=await stored(page);await page.close();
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
        assert.equal(await next.locator('#hw-list .hw-checkbox').first().isChecked(),true);
        const savedStyle=before.savedState?.motionStyle;
        assert.equal(await next.locator('#motion-style').inputValue(),savedStyle==='book'?'glass':savedStyle||'slide');
        assert.equal(await next.locator('#motion-speed').inputValue(),{slow:'0',normal:'1',fast:'2'}[before.savedState?.motionSpeed||'normal']);
        console.log(`PASS: same-ID update ${oldVersion} → ${version}, ${style||'legacy default'}, settings and completion retained`);
    }finally{await close(context);}
}
(async()=>{
    try{
        await mainBrowser();let index=0;
        for(const old of oldExtensions){
            const v=JSON.parse(fs.readFileSync(path.join(old,'manifest.json'),'utf8')).version;
            const cases=v==='1.13.2'?['book','slide','fade','off']:['1.13.0','1.13.1'].includes(v)?['book']:[null];
            for(const style of cases)await upgradeBrowser(old,++index,style);
        }
        console.log(`ALL CHROMIUM CHECKS PASSED (${index} same-ID updates)`);
    }finally{fs.rmSync(scratch,{recursive:true,force:true});}
})().catch(error=>{console.error('BROWSER CHECK FAILED:',error.stack||error.message);process.exitCode=1;});
