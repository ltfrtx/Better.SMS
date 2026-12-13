/* Actual Chrome toolbar popup first-run check; fictional fixtures only. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');
const extension=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bettersms-119-native-'));
const meta={api_version:'1',scope:'class',mode:'read',class_name:'DEMO-CLASS',from:'2026-11-01',to:'2027-01-02'};
const hw={id:1,handin_date:'2026-12-12',class_name:'DEMO-CLASS',subject:'English',details:'Fictional work',estimated_completion_minutes:10,teacher_code:'DEMO'};
const hws=Array.from({length:6},(_,i)=>({...hw,id:i+1,details:`Fictional work ${i+1}`}));
function html(from){return `<!doctype html><html><body><section class="student-record-content"><form class="student-homework-record-filter"><input name="date" value="${from}"></form>
 <h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
 <tbody><tr><td>12/12/2026</td><td>1</td><td>English</td><td>Fictional work</td><td>10 分鐘</td><td>DEMO</td></tr></tbody></table></div>
 <h2 class="student-table-title">提醒</h2><p>沒有提醒</p></section></body></html>`;}
(async()=>{let context;try{
 const viewport=process.env.BETTERSMS_NATIVE_WIDE==='1'?{width:1000,height:800}:{width:378,height:410};
 context=await chromium.launchPersistentContext(path.join(scratch,'profile'),{headless:false,viewport,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
  args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(['chrome-extension:','data:'].includes(u.protocol))return route.continue();
  if(u.hostname!=='sms.twghlkss.edu.hk')return route.abort();
  if(u.pathname==='/student/records.php')return route.fulfill({status:200,contentType:'text/html',body:html(u.searchParams.get('date'))});
  if(u.pathname==='/api/v1/homework.php')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...meta,homework:hws,reminders:[]})});
  return route.abort();});
 await context.addInitScript(()=>{if(location.protocol!=='chrome-extension:')return;const Real=Date,fixed=new Real('2026-12-10T04:00:00Z').getTime();
  window.Date=class extends Real{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
 await worker.evaluate(async()=>{for(let i=0;i<200;i++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,25));}
  await chrome.storage.local.set({betterSmsTutorialV1:'done',savedState:{theme:'dark',motionStyle:'off'}});});
 const id=new URL(worker.url()).host,regular=await context.newPage();await regular.goto(`chrome-extension://${id}/popup.html`);
 const cdp=await context.newCDPSession(regular),previous=new Set((await cdp.send('Target.getTargets')).targetInfos.map(x=>x.targetId));
 await worker.evaluate(()=>chrome.action.openPopup());let target;
 for(let n=0;n<100;n++){target=(await cdp.send('Target.getTargets')).targetInfos.find(x=>!previous.has(x.targetId)&&x.url===`chrome-extension://${id}/popup.html`);if(target)break;await new Promise(r=>setTimeout(r,25));}
 assert.ok(target,'actual toolbar popup not found');const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});let seq=0;
 async function command(method,params={}){const current=++seq;const result=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cdp.off('Target.receivedMessageFromTarget',handler);reject(Error('native CDP timeout'));},20000);
  const handler=event=>{if(event.sessionId!==sessionId)return;const msg=JSON.parse(event.message);if(msg.id!==current)return;clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',handler);msg.error?reject(Error(msg.error.message)):resolve(msg.result);};
  cdp.on('Target.receivedMessageFromTarget',handler);});await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:current,method,params})});return result;}
 async function evaluate(expression,awaitPromise=false){const r=await command('Runtime.evaluate',{expression,awaitPromise,returnByValue:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function point(selector,scroll=false){return evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});if(${scroll})e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const hit=document.elementFromPoint(x,y);return {x,y,visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight,hit:!!hit&&(e===hit||e.contains(hit))};})()`);}
 async function click(selector,scroll=true){if(scroll)await point(selector,true);
  // Allow scroll events to position floating menus before moving the cursor.
  await evaluate('new Promise(resolve=>setTimeout(resolve,120))',true);
  let p=await point(selector);if(!p.visible||!p.hit){const debug=await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)}),panel=document.querySelector('#better-sms-subject-picker'),list=panel.querySelector('.glass-subject-options');const r=x=>{const b=x.getBoundingClientRect();return {top:b.top,bottom:b.bottom,height:b.height,left:b.left,right:b.right};};return {point:${JSON.stringify(p)},row:r(e),panel:r(panel),list:r(list),listScroll:list.scrollTop,bodyScroll:document.body.scrollTop,screen:[innerWidth,innerHeight]};})()`);assert.fail(`${selector} not hittable: ${JSON.stringify(debug)}`);}
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'none'});
  await evaluate('new Promise(resolve=>setTimeout(resolve,80))',true);
  p=await point(selector);assert.equal(p.visible,true,`${selector} moved outside viewport`);assert.equal(p.hit,true,`${selector} became obscured`);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'none'});
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',clickCount:1});}
 const setup=await evaluate(`new Promise(resolve=>{let n=0;function poll(){const s=document.querySelector('#sync-setup');if(s&&!s.hidden&&(document.documentElement.classList.contains('constrained-screen')||(innerWidth>=800&&innerHeight>=600)))return resolve({w:innerWidth,h:innerHeight,scroll:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme});if(++n>200)return resolve(null);setTimeout(poll,25);}poll();})`,true);
 assert.ok(setup);assert.ok(setup.w>=240&&setup.w<=800&&setup.h>=200&&setup.h<=600);assert.ok(setup.scroll<=setup.w+1);assert.equal(setup.theme,'dark');
 // Chrome's action popup is not a Playwright Page, so context.route cannot
 // reliably intercept that target. Stub this target's fetch with a fictional
 // response; DNS is also blocked to ensure no real school traffic escapes.
 await evaluate(`window.fetch = async (url) => { if (String(url) === 'https://sms.twghlkss.edu.hk/api/v1/homework.php') return new Response(${JSON.stringify(JSON.stringify({...meta,homework:hws,reminders:[]}))},{status:200,headers:{'Content-Type':'application/json'}}); throw new Error('offline fictional popup'); }; true;`);
 await click('label:has(input[name="sync-setup-choice"][value="api"])');
 assert.equal(await evaluate(`document.querySelector('input[name="sync-setup-choice"][value="api"]').checked`),true);
 await click('#setup-api-token');await command('Input.insertText',{text:'FAKE_NATIVE_TOKEN'});await click('#sync-setup-confirm');
 const finished=await evaluate(`new Promise(resolve=>{let n=0;function poll(){const s=document.querySelector('#sync-status');if(document.querySelector('#sync-setup').hidden&&s.classList.contains('synced'))return resolve({text:s.textContent,hidden:document.querySelector('#sync-setup').hidden});if(++n>300)return resolve({timeout:true,text:s.textContent,hidden:document.querySelector('#sync-setup').hidden,message:document.querySelector('#sync-message').textContent,setupStatus:document.querySelector('#sync-setup-status').textContent});setTimeout(poll,25);}poll();})`,true);
 assert.ok(!finished.timeout,JSON.stringify(finished));assert.match(finished.text,/API/);
 const state=await evaluate(`new Promise(resolve=>chrome.storage.session.get('betterSmsApiToken119',x=>resolve(x.betterSmsApiToken119==='FAKE_NATIVE_TOKEN')))`,true);assert.equal(state,true);
 const before=await evaluate(`document.querySelector('#list-tabs').offsetTop`);await click('#date-accordion > summary');
 const expanded=await evaluate(`new Promise(resolve=>setTimeout(()=>{const d=document.querySelector('#date-accordion');resolve({open:d.open,tabs:document.querySelector('#list-tabs').offsetTop});},120))`,true);
 assert.equal(expanded.open,true);assert.ok(expanded.tabs>before+80);
 // Exercise the real enhanced controls with CDP mouse events, not forced DOM
 // clicks. Only stable option values/indices are used; teacher labels are
 // intentionally never printed or captured.
 async function chooseSubject(id,value,stateKey,wheel=false){
  const index=await evaluate(`[...document.querySelector('#profile-${id}').options].findIndex(o=>o.value===${JSON.stringify(value)})`);
  assert.ok(index>=0,'fictional subject selection missing');
  await click('#profile-'+id+'-glass-trigger');
  assert.equal(await evaluate(`!document.querySelector('#better-sms-subject-picker').hidden`),true);
  const row=`#better-sms-subject-picker [role="option"][data-index="${index}"]`;
  if(wheel){
   // Scroll the actual floating list with genuine wheel input; do not expand
   // it or force the target. This catches scrollTop resets in short popups.
   for(let i=0;i<8;i++){
    const p=await point(row);if(p.visible&&p.hit)break;
    const box=await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(row)}).getBoundingClientRect(),l=document.querySelector('#better-sms-subject-options').getBoundingClientRect();return {x:(l.left+l.right)/2,y:(l.top+l.bottom)/2,down:e.bottom>l.bottom};})()`);
    await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:box.x,y:box.y,deltaX:0,deltaY:box.down?120:-120});
    await evaluate('new Promise(resolve=>setTimeout(resolve,100))',true);
   }
  }
  await click(row,!wheel);
  const saved=await evaluate(`new Promise(resolve=>{let n=0;function poll(){chrome.storage.local.get('savedState',v=>{if(v.savedState&&v.savedState[${JSON.stringify(stateKey)}]===${JSON.stringify(value)})return resolve(true);if(++n>200)return resolve(false);setTimeout(poll,25);});}poll();})`,true);
  if(!saved){const diag=await evaluate(`new Promise(resolve=>chrome.storage.local.get('savedState',v=>resolve({field:${JSON.stringify(id)},selected:document.querySelector('#profile-${id}').value,stored:v.savedState&&v.savedState[${JSON.stringify(stateKey)}],pickerHidden:document.querySelector('#better-sms-subject-picker').hidden})))`,true);assert.fail('selected subject not saved: '+JSON.stringify(diag));}
  assert.equal(await evaluate(`document.querySelector('#date-accordion').open`),true);
 }
 await chooseSubject('math','Gp1','mathGroup');await chooseSubject('x1','ECON','x1',true);
 // Scroll by a real wheel event while fictional cards fill the page. Verify
 // the sticky header stays pinned before returning to the date controls.
 await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:Math.round(setup.w/2),y:setup.h-25,deltaX:0,deltaY:1000});
 await evaluate('new Promise(resolve=>setTimeout(resolve,160))',true);
 const sticky=await evaluate(`(() => {const h=document.querySelector('.header'),r=h.getBoundingClientRect();return {scroll:document.body.scrollTop,position:getComputedStyle(h).position,top:r.top,bottom:r.bottom,height:innerHeight};})()`);
 assert.ok(sticky.scroll>0&&sticky.position==='sticky'&&sticky.top<=1&&sticky.bottom>0&&sticky.bottom<sticky.height,JSON.stringify(sticky));
 await click('#quick-filter-panel [data-date-filter="TODAY"]');
 assert.equal(await evaluate(`new Promise(resolve=>{let n=0;function poll(){chrome.storage.local.get('savedState',v=>{if(v.savedState&&v.savedState.dateFilter==='TODAY')return resolve(true);if(++n>200)return resolve(false);setTimeout(poll,25);});}poll();})`,true),true);
 await click('#date-accordion > summary');assert.equal(await evaluate(`document.querySelector('#date-accordion').open`),false);
 console.log(`PASS: actual toolbar popup ${setup.w}×${setup.h}, dark first-run radio/token/confirm, session-only storage, sticky header, date and two subject selections by real mouse events.`);
 await cdp.send('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});await cdp.detach();await context.close();context=null;
}finally{if(context)await context.close();fs.rmSync(scratch,{recursive:true,force:true});}})().catch(error=>{console.error('1.19 native popup failed:',error.stack||error);process.exitCode=1;});
