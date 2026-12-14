/* Actual toolbar action popup with CDP input, isolated profile and fictional data. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const extension=path.resolve(process.env.BETTERSMS_EXTENSION||path.join(__dirname,'..'));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'better-sms-native-120-'));
(async()=>{let context;try{
 context=await chromium.launchPersistentContext(path.join(scratch,'profile'),{headless:false,locale:'zh-HK',timezoneId:'Asia/Hong_Kong',
  args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
 await worker.evaluate(async()=>{for(let n=0;n<150;n++){if((await chrome.storage.local.get('betterSmsTutorialV1')).betterSmsTutorialV1!==undefined)break;await new Promise(r=>setTimeout(r,20));}
  await chrome.storage.local.set({betterSmsTutorialV1:'pending',savedState:{motionStyle:'glass',motionSpeed:'normal',mathGroup:'Gp6'}});});
 const id=new URL(worker.url()).host,regular=await context.newPage();await regular.goto('about:blank');
 const cdp=await context.newCDPSession(regular),old=new Set((await cdp.send('Target.getTargets')).targetInfos.map(x=>x.targetId));
 await worker.evaluate(()=>chrome.action.openPopup());let target;
 for(let n=0;n<150;n++){target=(await cdp.send('Target.getTargets')).targetInfos.find(x=>!old.has(x.targetId)&&x.url===`chrome-extension://${id}/popup.html`);if(target)break;await new Promise(r=>setTimeout(r,25));}
 assert.ok(target,'toolbar popup not found');const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});let sequence=0;
 async function command(method,params={}){const seq=++sequence;const pending=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cdp.off('Target.receivedMessageFromTarget',handler);reject(Error('native CDP timeout'));},20000);
  const handler=e=>{if(e.sessionId!==sessionId)return;const m=JSON.parse(e.message);if(m.id!==seq)return;clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',handler);m.error?reject(Error(m.error.message)):resolve(m.result);};cdp.on('Target.receivedMessageFromTarget',handler);
 });await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:seq,method,params})});return pending;}
 async function evaluate(expression,awaitPromise=false){const r=await command('Runtime.evaluate',{expression,awaitPromise,returnByValue:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function wait(expression){const value=await evaluate(`new Promise(resolve=>{let n=0;function poll(){if(${expression})return resolve(true);if(++n>300)return resolve(false);setTimeout(poll,25);}poll();})`,true);assert.equal(value,true,`timeout: ${expression}`);}
 async function click(selector){const v=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return{x,y,visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight,hit:!!h&&(h===e||e.contains(h))};})()`);
  assert.ok(v.visible&&v.hit,`${selector} not clickable ${JSON.stringify(v)}`);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:v.x,y:v.y,button:'none'});
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x:v.x,y:v.y,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:v.x,y:v.y,button:'left',clickCount:1});}
 await wait(`document.querySelector('#tutorial-layer')&&!document.querySelector('#tutorial-layer').hidden`);
 assert.equal(await evaluate(`document.querySelector('#sync-setup').hidden`),true);
 await evaluate(`window.__calls=0;window.__wait=new Promise(r=>window.__release=r);window.fetch=async url=>{window.__calls++;await window.__wait;const from=new URL(url).searchParams.get('date');
  const html='<html><body><section class="student-record-content"><form class="student-homework-record-filter"><input name="date" value="'+from+'"></form><h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead><tbody><tr><td>12/12/2026</td><td>1</td><td>CSD</td><td>Fictional native homework</td><td>30 分鐘</td><td>DEMO</td></tr></tbody></table></div><h2 class="student-table-title">提醒</h2><p>沒有提醒</p></section></body></html>';
  return new Response(html,{status:200,headers:{'Content-Type':'text/html'}});};true;`);
 await click('#tutorial-skip');await wait(`!document.querySelector('#sync-setup').hidden`);
 const setup=await evaluate(`(()=>{const r=document.querySelector('#sync-setup').getBoundingClientRect();return{w:innerWidth,h:innerHeight,x:r.x,y:r.y,rw:r.width,rh:r.height,scroll:document.documentElement.scrollWidth,calls:window.__calls};})()`);
 assert.ok(setup.w>=240&&setup.h>=200,JSON.stringify(setup));assert.ok(Math.abs(setup.rw-setup.w)<=2&&Math.abs(setup.rh-setup.h)<=2);assert.equal(setup.calls,0);
 assert.ok(setup.scroll<=setup.w+1,JSON.stringify(setup));
 await click('label:has(input[name="sync-setup-choice"][value="html"])');await click('#sync-setup-confirm');
 await wait(`!document.querySelector('#sync-loading').hidden`);assert.equal(await evaluate(`getComputedStyle(document.querySelector('.spinner-arc')).borderRightColor`),'rgb(2, 132, 199)');
 await evaluate('window.__release();true;');await wait(`document.querySelector('#sync-status').classList.contains('synced')`);
 await wait(`document.querySelector('#sync-loading').hidden`);
 await click('#settings-button');await wait(`!document.querySelector('#settings-panel').hidden`);
 await evaluate('new Promise(r=>setTimeout(r,450))',true);
 const panel=await evaluate(`(()=>{const e=document.querySelector('#settings-panel'),r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,sw:e.scrollWidth,cw:e.clientWidth,sh:e.scrollHeight,ch:e.clientHeight};})()`);
 assert.ok(Math.abs(panel.w-setup.w)<=2&&Math.abs(panel.h-setup.h)<=2,JSON.stringify(panel));assert.ok(panel.sh>panel.ch&&panel.sw<=panel.cw+1,JSON.stringify(panel));
 await click('#settings-close');await wait(`document.querySelector('#settings-panel').hidden`);
 console.log(`PASS native toolbar ${setup.w}×${setup.h}: skip tutorial, full-window choice, no prior fetch, blue arc while pending, successful finish, responsive scrollable settings.`);
 await cdp.send('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});await cdp.detach();await context.close();context=null;
}finally{if(context)await context.close();fs.rmSync(scratch,{recursive:true,force:true});}})().catch(e=>{console.error('NATIVE VALIDATION FAILED:',e.stack||e);process.exitCode=1;});
