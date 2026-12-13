/* 1.18.1 real Chromium subject-panel checks. Fictional labels and records only;
 * non-extension traffic is intercepted. Run on the unpacked delivery ZIP. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const source=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const fixture=fs.readFileSync(path.join(source,'tests/fixtures/sms-synthetic.html'),'utf8');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-1181-subjects-'));
const screenshots=process.env.BETTERSMS_SCREENSHOT_DIR||'';
let number=0;
const initial={dateFilter:'ALL',fromDate:'2026-10-29',mathGroup:'Gp5',x1:'PHY',x2:'TH',x3:'HIST',
    viewMode:'tabs',activeTab:'homework',theme:'dark',motionStyle:'slide',motionSpeed:'normal',lowPerformance:false,futureFlag:'fictional-kept'};
const expected={ALL:'none',PHY:'science',CHEM:'science',BIO:'science',ICT:'science',HIST:'humanities',CHIS:'humanities',
    JAP:'humanities',GEOG:'humanities',BAFS:'business',TH:'business',ECON:'business',VA:'business'};
async function launch(viewport={width:800,height:600},fallback=false){
    const profile=path.join(scratch,`profile-${++number}`);
    const context=await chromium.launchPersistentContext(profile,{headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
        args:[`--disable-extensions-except=${source}`,`--load-extension=${source}`,'--no-sandbox','--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND']});
    await context.route('**/*',async route=>{
        const u=route.request().url();
        if(u.startsWith('chrome-extension:')||u.startsWith('data:'))return route.continue();
        if(u.startsWith('https://sms.twghlkss.edu.hk/student/records.php'))return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fixture});
        return route.abort();
    });
    await context.addInitScript(()=>{
        if(location.protocol!=='chrome-extension:')return;
        const Real=window.Date,fixed=new Real('2026-10-29T02:00:00Z').getTime();
        window.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(fixed);}static now(){return fixed;}};
    });
    if(fallback)await context.addInitScript(()=>{
        if(location.protocol==='chrome-extension:')Object.defineProperty(globalThis,'BetterSMSSubjectPicker',
            {configurable:true,get:()=>undefined,set:()=>{}});
    });
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
    await worker.evaluate(async state=>{
        for(let i=0;i<200;i++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,25));}
        await chrome.storage.local.set({savedState:state,completedHomeworkMap:{'fictional-completed-id':true},betterSmsTutorialV1:'done'});
    },initial);
    const id=new URL(worker.url()).host,page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`chrome-extension://${id}/popup.html`);await page.locator('#sync-status.synced').waitFor({timeout:15000});
    if(viewport.width<800)await page.waitForFunction(()=>document.documentElement.classList.contains('constrained-screen'));
    // Replace original labels before any capture or text assertion; no actual
    // teacher codes or personal records leave this isolated browser profile.
    await page.evaluate(()=>{
        const names={PHY:'Physics',CHEM:'Chemistry',BIO:'Biology',ICT:'ICT',HIST:'History',CHIS:'Chinese History',
            JAP:'Japanese',GEOG:'Geography',BAFS:'BAFS',TH:'THS',ECON:'Economics',VA:'Visual Arts'};
        for(const id of ['profile-math','profile-x1','profile-x2','profile-x3']){
            const select=document.getElementById(id);
            for(const option of select.options){
                if(option.value==='ALL')option.textContent=id==='profile-math'?'全部組別（未設定）':`全部 ${id.slice(-2).toUpperCase()}（未設定）`;
                else option.textContent=id==='profile-math'?`Group ${option.value.slice(2)}`:names[option.value];
            }
            select.dispatchEvent(new Event('change',{bubbles:true}));
        }
    });
    return {context,page,errors};
}
async function showProfile(page){
    const details=page.locator('#profile-accordion');if(!await details.evaluate(x=>x.open))await details.locator('summary').click();
    await page.locator('#profile-menu').waitFor({state:'visible'});await page.waitForTimeout(380);
}
async function pauseFloat(page){
    const panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});
    const r=await panel.boundingBox();await page.mouse.move(r.x+Math.min(20,r.width/3),r.y+Math.min(20,r.height/3));
    await page.waitForTimeout(30);
}
async function waitSaved(page,fields){
    await page.waitForFunction(expected=>new Promise(resolve=>chrome.storage.local.get('savedState',r=>resolve(
        Object.entries(expected).every(([k,v])=>r.savedState?.[k]===v)))),fields,{timeout:10000});
}
async function menu(page,id){
    const trigger=page.locator(`#profile-${id}-glass-trigger`);await trigger.scrollIntoViewIfNeeded();await trigger.click();
    const panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});await pauseFloat(page);return panel;
}
async function selectValue(page,id,value){
    const select=page.locator(`#profile-${id}`);
    const index=await select.evaluate((node,want)=>[...node.options].findIndex(o=>o.value===want),value);assert.ok(index>=0);
    await menu(page,id);
    const row=page.locator(`#better-sms-subject-options [data-index="${index}"]`);await row.scrollIntoViewIfNeeded();await row.click();
    await page.locator('#better-sms-subject-picker').waitFor({state:'hidden'});
    await waitSaved(page,{[id==='math'?'mathGroup':id]:value});
}
async function regions(page){return page.locator('.subject-ambient-segment').evaluateAll(nodes=>nodes.map(n=>n.dataset.type));}
async function saveScreenshot(locator,name){if(!screenshots)return;fs.mkdirSync(screenshots,{recursive:true});await locator.screenshot({path:path.join(screenshots,name)});}
async function main(){
    const {context,page,errors}=await launch();
    try{
        await showProfile(page);assert.deepEqual(await regions(page),['science','business','humanities']);
        const tones=await page.locator('.subject-ambient-segment').evaluateAll(nodes=>nodes.map(n=>({
            type:n.dataset.type,opacity:parseFloat(getComputedStyle(n.querySelector(`.tone-${n.dataset.type}`)).opacity),
            bg:getComputedStyle(n.querySelector(`.tone-${n.dataset.type}`)).backgroundImage})));
        assert.ok(tones.every(t=>t.opacity>.99&&t.bg.includes('gradient')));assert.equal(new Set(tones.map(t=>t.bg)).size,3);
        await saveScreenshot(page.locator('#profile-menu'),'fictional-profile-dark.png');
        let panel=await menu(page,'math');
        const mathRows=panel.locator('[role=option]');assert.equal(await mathRows.count(),7);
        for(let i=1;i<=6;i++){
            assert.equal(await mathRows.nth(i).locator('.subject-option-badge').textContent(),`GP${i}`);
            assert.equal(await mathRows.nth(i).locator('.glass-subject-option-label').textContent(),`Group ${i}`);
            assert.equal(await mathRows.nth(i).getAttribute('aria-label'),`Group ${i}`);
        }
        assert.equal(await page.locator('#profile-math-glass-trigger').getAttribute('data-subject-short'),'GP5');
        await saveScreenshot(panel,'fictional-math-dark.png');
        await pauseFloat(page);await mathRows.nth(1).click();await waitSaved(page,{mathGroup:'Gp1'});assert.deepEqual(await regions(page),['science','business','humanities']);
        for(const [id,code] of [['x2','BAFS'],['x2','THS'],['x3','ICT']]){
            panel=await menu(page,id);const row=panel.locator(`[data-subject-short="${code}"]`);
            assert.equal(await row.locator('.subject-option-badge').textContent(),code);
            assert.equal(await row.locator('.subject-option-badge').getAttribute('aria-hidden'),'true');
            assert.equal(await row.locator('.glass-subject-option-label').textContent(),code);
            if(code==='THS')await saveScreenshot(panel,'fictional-x2-dark.png');
            await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
        }
        let count=0;
        for(const id of ['x1','x2','x3']){
            const values=await page.locator(`#profile-${id}`).evaluate(s=>[...s.options].map(o=>o.value));
            for(const value of values){
                const before=await regions(page);await selectValue(page,id,value);const after=await regions(page);
                const index=Number(id.slice(1))-1;assert.equal(after[index],expected[value],`${id}/${value}`);
                after.forEach((v,i)=>{if(i!==index)assert.equal(v,before[i],`${id} changed another zone`);});count++;
            }
        }
        assert.equal(count,21);
        // Each slot is independent; CHIS and TH persist exactly as legacy keys.
        await selectValue(page,'x1','CHIS');await selectValue(page,'x2','TH');await selectValue(page,'x3','ICT');
        assert.deepEqual(await regions(page),['humanities','business','science']);
        await page.reload();await page.locator('#sync-status.synced').waitFor({timeout:15000});
        await showProfile(page);assert.deepEqual(await regions(page),['humanities','business','science']);
        await waitSaved(page,{mathGroup:'Gp1',x1:'CHIS',x2:'TH',x3:'ICT',futureFlag:'fictional-kept'});
        assert.equal((await page.evaluate(()=>new Promise(r=>chrome.storage.local.get('completedHomeworkMap',r)))).completedHomeworkMap['fictional-completed-id'],true);
        // Keyboard selection, Escape/Tab, outside click, and focus restoration.
        const trigger=page.locator('#profile-x1-glass-trigger');await trigger.focus();await page.keyboard.press('Enter');
        assert.equal(await trigger.getAttribute('aria-expanded'),'true');await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
        await waitSaved(page,{x1:'PHY'});assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
        await trigger.click();await page.keyboard.press('End');await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
        assert.equal(await page.locator('#profile-x1').inputValue(),'PHY');
        await trigger.click();await page.keyboard.press('Tab');await panel.waitFor({state:'hidden'});
        await trigger.click();await page.mouse.click(5,590);await panel.waitFor({state:'hidden'});
        console.log(`PASS: ${count} visible subject choices, three independent ambient regions, Math full labels/GP1–GP6, BAFS/THS/ICT badges, persisted native values, keyboard and outside-close.`);
        // Floating animation, hover pause, existing speed/off/low/reduced controls.
        await trigger.click();panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});await page.waitForTimeout(380);
        assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'better-sms-subject-float');
        assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationDuration),'4.8s');
        await pauseFloat(page);assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationPlayState),'paused');
        assert.match(await panel.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        await page.evaluate(()=>document.documentElement.dataset.motionStyle='off');
        assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'none');
        await page.evaluate(()=>{document.documentElement.dataset.motionStyle='slide';document.documentElement.dataset.lowPerformance='true';});
        assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'none');
        assert.match(await panel.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/);
        await page.evaluate(()=>document.documentElement.dataset.lowPerformance='false');
        await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'none');
        await page.emulateMedia({reducedMotion:'no-preference'});
        const cdp=await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
        assert.equal(await panel.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
        await cdp.send('Emulation.setEmulatedMedia',{features:[]});await cdp.detach();
        await page.emulateMedia({forcedColors:'active'});
        const contrast=await panel.locator('[aria-selected=true]').evaluate(el=>({fg:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));
        assert.notEqual(contrast.fg,contrast.bg);assert.equal(await page.locator('.subject-ambient').evaluate(el=>getComputedStyle(el).display),'none');
        await page.emulateMedia({forcedColors:'none'});await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
        assert.deepEqual(errors,[]);
        console.log('PASS: blue frosted floating menu, hover pause, off/low-performance/reduced-motion, reduced-transparency and forced colours.');
    }finally{await context.close();}
}
async function sizes(){
    for(const viewport of [{width:378,height:410},{width:240,height:240}]){
        const {context,page,errors}=await launch(viewport);
        try{
            await showProfile(page);
            for(const id of ['math','x1','x2','x3']){
                const trigger=page.locator(`#profile-${id}-glass-trigger`);await trigger.scrollIntoViewIfNeeded();
                const panel=await menu(page,id),box=await panel.boundingBox();
                assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,JSON.stringify({viewport,id,box}));
                await page.keyboard.press('End');await page.keyboard.press('Enter');await panel.waitFor({state:'hidden'});
                assert.equal(await trigger.getAttribute('aria-expanded'),'false');
            }
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
            assert.deepEqual(errors,[]);console.log(`PASS: ${viewport.width}×${viewport.height} extension page: all menus bounded, scrollable and keyboard operable.`);
        }finally{await context.close();}
    }
}
async function touch(){
    const {context,page,errors}=await launch({width:378,height:410});
    try{
        await showProfile(page);const cdp=await context.newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        const tap=async r=>{const x=r.x+r.width/2,y=r.y+r.height/2;
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
            await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
        const trigger=page.locator('#profile-x3-glass-trigger');await trigger.scrollIntoViewIfNeeded();await tap(await trigger.boundingBox());
        const panel=page.locator('#better-sms-subject-picker');await panel.waitFor({state:'visible'});await page.waitForTimeout(400);
        const row=panel.locator('[data-subject-short="ICT"]');
        await row.evaluate(el=>{const list=el.parentElement;list.scrollTop=el.offsetTop-list.offsetTop-5;});
        const box=await row.boundingBox();await tap(box);await panel.waitFor({state:'hidden'});await waitSaved(page,{x3:'ICT'});
        assert.equal((await regions(page))[2],'science');await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();
        assert.deepEqual(errors,[]);console.log('PASS: real CDP touch events open the menu and select ICT.');
    }finally{await context.close();}
}
async function fallback(){
    const {context,page,errors}=await launch({width:800,height:600},true);
    try{
        await showProfile(page);assert.equal(await page.locator('#profile-x1-glass-trigger').count(),0);
        assert.equal(await page.locator('#profile-x1').isVisible(),true);await page.locator('#profile-x1').selectOption('CHEM');await waitSaved(page,{x1:'CHEM'});
        await page.locator('#profile-x2').selectOption('TH');await waitSaved(page,{x2:'TH'});
        assert.deepEqual(errors,[]);console.log('PASS: native controls remain functional if the custom picker is unavailable.');
    }finally{await context.close();}
}
(async()=>{try{await main();await sizes();await touch();await fallback();console.log('ALL 1.18.1 SUBJECT CHECKS PASSED');}
finally{fs.rmSync(scratch,{recursive:true,force:true});}})().catch(e=>{console.error('1.18.1 SUBJECT CHECK FAILED:',e.stack||e.message);process.exitCode=1;});
