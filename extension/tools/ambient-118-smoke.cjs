/* 1.18 real Chromium checks. Only fictional records and option labels are used;
 * all non-extension network traffic is intercepted. Supports the unpacked ZIP. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const source = path.resolve(process.env.BETTERSMS_EXTENSION || path.join(__dirname,'..'));
const fixture = fs.readFileSync(path.join(source,'tests/fixtures/sms-synthetic.html'),'utf8');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-118-ambient-'));
const screens = process.env.BETTERSMS_SCREENSHOT_DIR || '';
const day='29/10/2026', from='2026-10-29', teacher='示例老師';
const completedB=`${day}_IAE_Task B_${teacher}`;
const initial={dateFilter:'ALL',fromDate:from,mathGroup:'ALL',x1:'ALL',x2:'ALL',x3:'ALL',
    viewMode:'tabs',activeTab:'homework',theme:'light',motionStyle:'glass',motionSpeed:'slow',lowPerformance:false,futureFlag:'fictional-kept'};
let n=0;
function fakeRecords(dataset='default') {
    const row=(i,subject,name,time='10 分鐘')=>`<tr><td>${day}</td><td>${i}</td><td>${subject}</td><td>${name}</td><td>${time}</td><td>${teacher}</td></tr>`;
    // Two rows have different times but share the historic completion ID:
    // its date, subject, content and teacher are deliberately identical.
    const many=Array.from({length:200},(_,i)=>row(i+1,'MCED',i===3||i===198?'Shared':`Task ${String(i).padStart(3,'0')}`,
        i===198?'20 分鐘':'10 分鐘')).join('');
    const hw=dataset==='stress'?`<tbody>${many}</tbody>`:`<tbody>${row(1,'MCED','Task A')}${row(2,'IAE','Task B')}${row(3,'STEAM','Task C')}${row(4,'English','Task D')}</tbody>`;
    const rem=`<tbody>${row(1,'MCED','Reminder A')}${row(2,'IAE','Reminder B')}</tbody>`;
    let idx=0;return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g,()=>[hw,rem][idx++]||'<tbody></tbody>');
}
async function open(viewport={width:800,height:600},dataset='default',failSubject=false) {
    const profile=path.join(scratch,`profile-${++n}`);
    const context=await chromium.launchPersistentContext(profile,{headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${source}`,`--load-extension=${source}`,'--no-sandbox',
            '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    await context.route('**/*',async route=>{
        const url=route.request().url();
        if(url.startsWith('chrome-extension:')||url.startsWith('data:'))return route.continue();
        if(url.startsWith('https://sms.twghlkss.edu.hk/student/records.php')) return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fakeRecords(dataset)});
        return route.abort();
    });
    await context.addInitScript(()=>{
        if(location.protocol!=='chrome-extension:')return;
        const Real=window.Date,fixed=new Real('2026-10-29T02:00:00Z').getTime();
        window.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(fixed);}static now(){return fixed;}};
    });
    if(failSubject)await context.addInitScript(()=>{
        if(location.protocol==='chrome-extension:')Object.defineProperty(globalThis,'BetterSMSSubjectPicker',{
            configurable:true,get:()=>undefined,set:()=>{}});
    });
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
    await worker.evaluate(async ({initial,completedB})=>{
        for(let i=0;i<200;i++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,25));}
        await chrome.storage.local.set({savedState:initial,completedHomeworkMap:{[completedB]:true},betterSmsTutorialV1:'done'});
    },{initial,completedB});
    const id=new URL(worker.url()).host,page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`chrome-extension://${id}/popup.html`);await page.locator('#sync-status.synced').waitFor({timeout:15000});
    if(viewport.width<800) await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
    // Replace labels in this isolated profile only; never screenshot actual labels.
    await page.evaluate(()=>{
        for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
            const el=document.getElementById(id);
            [...el.options].forEach((opt,i)=>{opt.textContent=i?`${opt.value} · 虛構例子`:'全部（虛構）';});
            el.dispatchEvent(new Event('change',{bubbles:true}));
        }
    });
    return {context,page,errors};
}
async function screenshot(locator,name){if(!screens)return;fs.mkdirSync(screens,{recursive:true});await locator.screenshot({path:path.join(screens,name)});}
async function saved(page){return page.evaluate(()=>new Promise(resolve=>chrome.storage.local.get(null,resolve)));}
async function waitSaved(page, expected) {
    await page.waitForFunction(expected=>new Promise(resolve=>chrome.storage.local.get('savedState',r=>resolve(
        Object.entries(expected).every(([k,v])=>r.savedState?.[k]===v)))),expected,{timeout:10000});
}
async function showProfile(page) {
    const details=page.locator('#profile-accordion');
    if(!await details.evaluate(x=>x.open))await details.locator('summary').click();
    await page.locator('#profile-menu').waitFor({state:'visible'});
}
async function choose(page,id,value) {
    await showProfile(page);const trigger=page.locator(`#${id}-glass-trigger`);await trigger.click();
    const row=page.locator('#better-sms-subject-options [role=option]').filter({has:page.locator('.subject-card-code',{hasText:value})});
    await row.click();await page.locator('#better-sms-subject-picker').waitFor({state:'hidden'});
}
async function settings(page) {
    if(await page.locator('#settings-panel').isHidden())await page.locator('#settings-button').click();
    await page.locator('#settings-panel').waitFor({state:'visible'});
}
async function closeSettings(page) {
    if(await page.locator('#settings-panel').isVisible())await page.locator('#settings-close').click();
    await page.locator('#settings-panel').waitFor({state:'hidden'});
}
async function run() {
    const {context,page,errors}=await open();
    try{
        // One in-flow version line: never a right-hand floating card.
        const brand=page.locator('#brand-title'),line=page.locator('#brand-version-info');
        await page.mouse.move(780,580);assert.equal(await line.isHidden(),true);
        await brand.hover();await line.waitFor({state:'visible'});
        const geometry=await page.evaluate(()=>{
            const b=document.querySelector('#brand-title').getBoundingClientRect(),v=document.querySelector('#brand-version-info').getBoundingClientRect();
            const s=document.querySelector('#sync-info-button').getBoundingClientRect(),css=getComputedStyle(document.querySelector('#brand-version-info'));
            return {brandBottom:b.bottom,versionTop:v.top,versionBottom:v.bottom,syncTop:s.top,position:css.position,border:css.borderTopWidth,shadow:css.boxShadow};
        });
        assert.ok(geometry.versionTop>=geometry.brandBottom-.1,JSON.stringify(geometry));
        assert.ok(geometry.syncTop>=geometry.versionBottom-.1,JSON.stringify(geometry));
        assert.equal(geometry.position,'static');assert.equal(geometry.border,'0px');assert.equal(geometry.shadow,'none');
        await brand.click();await page.mouse.move(780,580);await line.waitFor({state:'hidden'});
        await page.locator('#refresh').focus();await brand.focus();await line.waitFor({state:'visible'});
        await page.keyboard.press('Escape');await line.waitFor({state:'hidden'});
        await page.locator('#refresh').focus();
        console.log('PASS: inline version line, pointer exit after click and keyboard Escape');

        // Options retain their native values; only subjects, not motion settings,
        // use matte cards. Fictional labels were installed before opening.
        await showProfile(page);await page.locator('#profile-x1-glass-trigger').click();
        const picker=page.locator('#better-sms-subject-picker');await picker.waitFor({state:'visible'});
        assert.equal(await picker.getAttribute('data-picker'),'subjects');
        const rows=page.locator('#better-sms-subject-options .subject-game-card');assert.equal(await rows.count(),7);
        const descriptors=await rows.evaluateAll(nodes=>nodes.map(x=>({code:x.querySelector('.subject-card-code').textContent,
            group:x.dataset.subjectGroup,role:x.getAttribute('role'),selected:x.getAttribute('aria-selected')})));
        assert.deepEqual(descriptors.map(x=>x.code),['ALL','PHY','CHEM','HIST','CHIS','JAP','ECON']);
        assert.deepEqual(descriptors.map(x=>x.group),['all','science','other','humanities','other','other','other']);
        assert.equal(descriptors.every(x=>x.role==='option'),true);assert.equal(descriptors[0].selected,'true');
        const labelFits=await rows.evaluateAll(nodes=>nodes.map(el=>{const box=el.getBoundingClientRect(),label=el.querySelector('.glass-subject-option-label').getBoundingClientRect();
            return {code:el.querySelector('.subject-card-code').textContent,fit:label.bottom<=box.bottom-3&&label.right<=box.right-3};}));
        assert.ok(labelFits.every(x=>x.fit),JSON.stringify(labelFits));
        const effects=await rows.evaluateAll(nodes=>[1,3,5].map(i=>({bg:getComputedStyle(nodes[i]).backgroundImage,
            shadow:getComputedStyle(nodes[i]).boxShadow,blur:getComputedStyle(nodes[i]).backdropFilter})));
        assert.equal(new Set(effects.map(x=>x.bg)).size,3);assert.ok(effects.every(x=>/blur/.test(x.blur)&&x.shadow!=='none'));
        await screenshot(picker,'fictional-cards-light.png');
        await rows.filter({has:page.locator('.subject-card-code',{hasText:'PHY'})}).click();await waitSaved(page,{x1:'PHY'});
        assert.equal(await page.locator('#profile-x1-glass-trigger').getAttribute('data-subject-short'),'PHY');
        await choose(page,'profile-x2','BAFS');await waitSaved(page,{x1:'PHY',x2:'BAFS'});
        assert.equal(await page.locator('#profile-x2-glass-trigger').getAttribute('data-subject-group'),'business');
        await choose(page,'profile-x2','THS');await waitSaved(page,{x2:'TH'});
        assert.equal(await page.locator('#profile-x2-glass-trigger').getAttribute('data-subject-short'),'THS');
        await choose(page,'profile-x2','CHEM');await waitSaved(page,{x1:'PHY',x2:'CHEM'});
        await choose(page,'profile-x3','ICT');await waitSaved(page,{x1:'PHY',x2:'CHEM',x3:'ICT'});
        await choose(page,'profile-math','Gp6');await waitSaved(page,{mathGroup:'Gp6',x1:'PHY',x2:'CHEM',x3:'ICT'});
        await page.locator('#profile-x1-glass-trigger').click();await picker.waitFor({state:'visible'});
        assert.equal(await rows.filter({has:page.locator('.subject-card-code',{hasText:'PHY'})}).getAttribute('aria-selected'),'true');
        await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
        await waitSaved(page,{x1:'PHY'});
        await page.locator('#profile-accordion > summary').click();
        await settings(page);await page.locator('#motion-style-glass-trigger').click();await picker.waitFor({state:'visible'});
        assert.equal(await picker.getAttribute('data-picker'),'motion');assert.equal(await picker.locator('.subject-game-card').count(),0);
        await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
        // Set dark mode through the existing preference, preserving subject data.
        await page.locator('input[name=theme][value=dark]').check();await waitSaved(page,{theme:'dark',x1:'PHY',x2:'CHEM',x3:'ICT',mathGroup:'Gp6'});
        await closeSettings(page);await showProfile(page);await page.locator('#profile-x2-glass-trigger').click();await picker.waitFor({state:'visible'});
        const otherGroups=await picker.locator('.subject-game-card').evaluateAll(nodes=>nodes.map(el=>({code:el.querySelector('.subject-card-code').textContent,group:el.dataset.subjectGroup})));
        assert.deepEqual(otherGroups,[{code:'ALL',group:'all'},{code:'BAFS',group:'business'},{code:'BIO',group:'other'},
            {code:'CHEM',group:'other'},{code:'CHIS',group:'other'},{code:'THS',group:'other'},{code:'VA',group:'other'}]);
        await screenshot(picker,'fictional-cards-dark.png');
        const dark=await picker.locator('[data-subject-group=business]').first().evaluate(el=>({background:getComputedStyle(el).backgroundImage,
            color:getComputedStyle(el.querySelector('.subject-card-code')).color,blur:getComputedStyle(el).backdropFilter}));
        assert.match(dark.background,/gradient/);assert.match(dark.blur,/blur/);assert.notEqual(dark.color,'');
        // Keep a selected card distinct from the keyboard-active card while
        // checking the system reduced-transparency preference in dark mode.
        await page.keyboard.press('End');
        const cdp=await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
        assert.equal(await page.evaluate(()=>matchMedia('(prefers-reduced-transparency: reduce)').matches),true);
        const reducedTransparency=await picker.locator('.subject-game-card').evaluateAll(nodes=>nodes.map(el=>({
            selected:el.getAttribute('aria-selected'),bg:getComputedStyle(el).backgroundImage,blur:getComputedStyle(el).backdropFilter})));
        assert.ok(reducedTransparency.every(x=>x.bg==='none'&&x.blur==='none'),JSON.stringify(reducedTransparency));
        await cdp.send('Emulation.setEmulatedMedia',{features:[]});await cdp.detach();
        await page.emulateMedia({forcedColors:'active'});
        const forced=await picker.locator('.subject-game-card').first().evaluate(el=>({bg:getComputedStyle(el).backgroundImage,shadow:getComputedStyle(el).boxShadow,blur:getComputedStyle(el).backdropFilter}));
        assert.equal(forced.bg,'none');assert.equal(forced.shadow,'none');assert.equal(forced.blur,'none');
        const forcedSelected=await picker.locator('.subject-game-card[aria-selected=true]').evaluate(el=>({
            bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el.querySelector('.glass-subject-option-label')).color}));
        assert.notEqual(forcedSelected.bg,forcedSelected.color,JSON.stringify(forcedSelected));
        await page.emulateMedia({forcedColors:'none'});await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
        await page.locator('#profile-accordion > summary').click();
        // Restore all filters for the fictional homework order tests.
        await page.evaluate(()=>{for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
            const el=document.getElementById(id);el.value='ALL';el.dispatchEvent(new Event('change',{bubbles:true}));}});
        await waitSaved(page,{mathGroup:'ALL',x1:'ALL',x2:'ALL',x3:'ALL'});
        console.log('PASS: scoped matte cards, category colours, dark/forced colours, keyboard, independent selection and unchanged motion picker');

        const getOrder=()=>page.locator('#hw-list .hw-card .content').allTextContents();
        assert.deepEqual(await getOrder(),['Task A','Task C','Task D','Task B']);
        const grid=await page.locator('#hw-list').evaluate(el=>({display:getComputedStyle(el).display,columns:getComputedStyle(el).gridTemplateColumns.split(' ').length}));
        assert.deepEqual(grid,{display:'grid',columns:2});
        const first=await page.evaluate(()=>{
            const find=name=>[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent===name);
            const card=find('Task C'),checkbox=card.querySelector('input');checkbox.focus();document.body.scrollTop=27;const scroll=document.body.scrollTop;
            checkbox.click();
            return {order:[...document.querySelectorAll('#hw-list .content')].map(x=>x.textContent),
                active:document.activeElement===checkbox,same:find('Task C')===card,scrollBefore:scroll,scrollAfter:document.body.scrollTop,
                anim:[...document.querySelectorAll('#hw-list .hw-card')].map(el=>({name:el.querySelector('.content').textContent,
                    animations:el.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').map(a=>({duration:a.effect.getTiming().duration,frames:a.effect.getKeyframes()}))}))};
        });
        assert.deepEqual(first.order,['Task A','Task D','Task B','Task C']);assert.equal(first.active,true);assert.equal(first.same,true);assert.equal(first.scrollBefore,first.scrollAfter);
        const moving=first.anim.filter(x=>x.animations.length);assert.ok(moving.length>=2,JSON.stringify(first));
        assert.ok(moving.some(x=>x.name==='Task C'));assert.ok(moving.some(x=>x.name!=='Task C'));
        assert.ok(moving.every(x=>x.animations[0].duration===520));
        assert.ok(moving.every(x=>x.animations[0].frames[0].transform!==x.animations[0].frames.at(-1).transform));
        // The wide layout really moves cards between columns, not only down a list.
        assert.ok(moving.some(x=>Math.abs(parseFloat(x.animations[0].frames[0].transform.match(/^translate\(\s*(-?[\d.]+)/)?.[1]||'0'))>1),JSON.stringify(moving));
        // Freeze every animation half-way; reversing must begin at the same
        // visual position rather than jumping to its previous layout position.
        const midpoint=await page.evaluate(()=>{
            const cards=[...document.querySelectorAll('#hw-list .hw-card')];
            for(const card of cards)for(const a of card.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder'))a.currentTime=260;
            const before=cards.map(card=>card.getBoundingClientRect());
            cards.find(x=>x.querySelector('.content').textContent==='Task C').querySelector('input').click();
            return {order:[...document.querySelectorAll('#hw-list .content')].map(x=>x.textContent),
                deltas:cards.map((card,i)=>{const r=card.getBoundingClientRect();return {x:Math.abs(r.left-before[i].left),y:Math.abs(r.top-before[i].top)};})};
        });
        assert.deepEqual(midpoint.order,['Task A','Task C','Task D','Task B']);
        assert.ok(midpoint.deltas.every(d=>d.x<2&&d.y<2),JSON.stringify(midpoint));
        // Multiple reversals must not accumulate animations or lose state.
        const rapid=await page.evaluate(()=>{
            const card=[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C');
            card.querySelector('input').click();card.querySelector('input').click();card.querySelector('input').click();
            return {order:[...document.querySelectorAll('#hw-list .content')].map(x=>x.textContent),
                count:[...document.querySelectorAll('#hw-list .hw-card')].map(el=>el.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length)};
        });
        assert.deepEqual(rapid.order,['Task A','Task D','Task B','Task C']);assert.ok(rapid.count.every(x=>x<=1));
        // The same pause settings that govern other motion also govern sorting.
        await settings(page);await page.evaluate(()=>{const el=document.querySelector('#motion-style');el.value='off';el.dispatchEvent(new Event('change',{bubbles:true}));});
        await waitSaved(page,{motionStyle:'off'});await closeSettings(page);
        const quietOff=await page.evaluate(()=>{const el=[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C');
            el.querySelector('input').click();return document.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length;});
        assert.equal(quietOff,0);assert.deepEqual(await getOrder(),['Task A','Task C','Task D','Task B']);
        await settings(page);await page.evaluate(()=>{const el=document.querySelector('#motion-style');el.value='glass';el.dispatchEvent(new Event('change',{bubbles:true}));});
        await page.locator('#low-performance').check();await waitSaved(page,{motionStyle:'glass',lowPerformance:true});await closeSettings(page);
        const quietLow=await page.evaluate(()=>{const el=[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C');
            el.querySelector('input').click();return document.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length;});
        assert.equal(quietLow,0);
        await settings(page);await page.locator('#low-performance').uncheck();await waitSaved(page,{lowPerformance:false});await closeSettings(page);
        await page.emulateMedia({reducedMotion:'reduce'});
        const quietReduced=await page.evaluate(()=>{const el=[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C');
            el.querySelector('input').click();return document.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length;});
        assert.equal(quietReduced,0);await page.emulateMedia({reducedMotion:'no-preference'});
        for(const [position,speed,duration] of [['1','normal',320],['2','fast',180],['0','slow',520]]){
            await settings(page);await page.locator('#motion-speed').fill(position);await waitSaved(page,{motionSpeed:speed});await closeSettings(page);
            const timings=await page.evaluate(()=>{
                const card=[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C');
                card.querySelector('input').click();
                return [...document.querySelectorAll('#hw-list .hw-card')].flatMap(el=>el.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').map(a=>a.effect.getTiming().duration));
            });
            assert.ok(timings.length>=2&&timings.every(n=>n===duration),JSON.stringify({speed,timings}));
            await page.evaluate(()=>{[...document.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent==='Task C').querySelector('input').click();});
        }
        const state=await saved(page);assert.equal(state.savedState.futureFlag,'fictional-kept');assert.equal(state.completedHomeworkMap[completedB],true);
        assert.deepEqual(await page.locator('#reminder-list .content').allTextContents(),['Reminder A','Reminder B']);
        await page.reload();await page.locator('#sync-status.synced').waitFor({timeout:15000});
        assert.deepEqual(await getOrder(),['Task A','Task C','Task D','Task B']);assert.deepEqual(errors,[]);
        console.log('PASS: FLIP moves selected and displaced live cards, rapid reversal, speed, off, low performance, reduced motion, persistence');
    }finally{await context.close();}
}
async function tiny(){
    const {context,page,errors}=await open({width:240,height:240});
    try{
        await showProfile(page);const trigger=page.locator('#profile-x3-glass-trigger');await trigger.scrollIntoViewIfNeeded();await trigger.click();
        const picker=page.locator('#better-sms-subject-picker');await picker.waitFor({state:'visible'});
        const r=await picker.boundingBox();assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=241&&r.y+r.height<=241,JSON.stringify(r));
        const cards=picker.locator('.subject-game-card');assert.ok(await cards.count()>1);
        const labelFits=await cards.evaluateAll(nodes=>nodes.map(el=>{const box=el.getBoundingClientRect(),label=el.querySelector('.glass-subject-option-label').getBoundingClientRect();
            return {code:el.querySelector('.subject-card-code').textContent,fit:label.bottom<=box.bottom-3&&label.right<=box.right-3};}));
        assert.ok(labelFits.every(x=>x.fit),JSON.stringify(labelFits));
        await screenshot(picker,'fictional-cards-240.png');
        await page.keyboard.press('End');await page.keyboard.press('Enter');await waitSaved(page,{x3:'PHY'});
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');assert.deepEqual(errors,[]);
        console.log('PASS: 240×240 extension page, bounded scrollable subject cards and keyboard selection');
    }finally{await context.close();}
}
async function stress(){
    const {context,page,errors}=await open({width:800,height:600},'stress');
    try{
        await page.locator('#hw-list .hw-card').nth(199).waitFor({state:'attached'});
        const before=await page.locator('#hw-list .content').allTextContents();assert.equal(before.length,200);
        assert.equal(before.filter(x=>x==='Shared').length,2);
        const result=await page.evaluate(()=>{
            const cards=[...document.querySelectorAll('#hw-list .hw-card')],shared=cards.filter(x=>x.querySelector('.content').textContent==='Shared');
            const checkbox=shared[0].querySelector('input');checkbox.focus({preventScroll:true});
            const start=performance.now();checkbox.click();const elapsed=performance.now()-start;
            const order=[...document.querySelectorAll('#hw-list .content')].map(x=>x.textContent);
            return {order,checked:shared.map(x=>x.querySelector('input').checked),active:document.activeElement===checkbox,
                count:document.querySelectorAll('#hw-list .hw-card').length,elapsed,
                animated:document.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length};
        });
        assert.deepEqual(result.order,[...before.filter(x=>x!=='Shared'),...before.filter(x=>x==='Shared')]);
        assert.deepEqual(result.checked,[true,true]);assert.equal(result.active,true);assert.equal(result.count,200);
        assert.ok(result.animated>0&&result.animated<50,JSON.stringify(result));
        await page.waitForFunction(key=>new Promise(resolve=>chrome.storage.local.get('completedHomeworkMap',r=>resolve(r.completedHomeworkMap?.[key]===true))),`${day}_MCED_Shared_${teacher}`);
        await page.waitForTimeout(600); // let the first fictional reorder finish
        const scroll=await page.evaluate(()=>{
            document.body.scrollTop=1600;
            const cards=[...document.querySelectorAll('#hw-list .hw-card')];
            const card=cards.find(el=>{const r=el.getBoundingClientRect();return r.top>180&&r.bottom<innerHeight-30;});
            if(!card)return {error:'no visible card',scroll:document.body.scrollTop};
            const checkbox=card.querySelector('input');checkbox.focus({preventScroll:true});
            const before=document.body.scrollTop;checkbox.click();
            return {before,after:document.body.scrollTop,active:document.activeElement===checkbox,
                count:document.querySelectorAll('#hw-list .hw-card').length};
        });
        assert.ok(scroll.before>1000,JSON.stringify(scroll));assert.equal(scroll.after,scroll.before);assert.equal(scroll.active,true);assert.equal(scroll.count,200);
        await page.reload();await page.locator('#sync-status.synced').waitFor({timeout:15000});
        assert.equal(await page.locator('#hw-list .hw-card').filter({hasText:'Shared'}).count(),2);
        for(const checkbox of await page.locator('#hw-list .hw-card').filter({hasText:'Shared'}).locator('input').all())assert.equal(await checkbox.isChecked(),true);
        assert.deepEqual(await page.locator('#reminder-list .content').allTextContents(),['Reminder A','Reminder B']);assert.deepEqual(errors,[]);
        console.log(`PASS: 200 fictional cards, duplicate legacy IDs, visible animations ${result.animated}, nonzero scroll/focus and reload`);
    }finally{await context.close();}
}
async function subjectFallback(){
    const {context,page,errors}=await open({width:800,height:600},'default',true);
    try{
        await showProfile(page);
        assert.equal(await page.locator('#profile-x1-glass-trigger').count(),0);
        assert.equal(await page.locator('#profile-x1').isVisible(),true);
        await page.locator('#profile-x1').selectOption('PHY');await waitSaved(page,{x1:'PHY'});
        await page.locator('#profile-x2').selectOption('TH');await waitSaved(page,{x1:'PHY',x2:'TH'});
        await page.locator('#profile-accordion > summary').click();await settings(page);
        assert.equal(await page.locator('#motion-style').isVisible(),true);
        assert.deepEqual(errors,[]);console.log('PASS: native subject and motion controls remain functional when enhancement is unavailable');
    }finally{await context.close();}
}
(async()=>{try{await run();await tiny();await stress();await subjectFallback();console.log('ALL 1.18 AMBIENT CHECKS PASSED');}finally{fs.rmSync(scratch,{recursive:true,force:true});}})()
    .catch(err=>{console.error('1.18 AMBIENT CHECK FAILED:',err.stack||err.message);process.exitCode=1;});
