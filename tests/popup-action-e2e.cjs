'use strict';
// Real Chrome action-popup target, NOT a normal browser tab. All cloud and
// school data below are fictional; the real Supabase hostname is blocked.
// Linux CI: xvfb-run -a -s '-screen 0 1280x900x24' node tests/popup-action-e2e.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const REF=require('./synthetic-map.cjs').map();
const root=path.resolve(__dirname,'..');
(async()=>{
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),'bsms-action-'));
 fs.cpSync(path.join(root,'release/extension'),stage,{recursive:true});
 const scale=process.env.POPUP_SCALE||'1';
 const ctx=await chromium.launchPersistentContext('',{
  channel:'chromium',headless:false,viewport:null,
  args:['--no-sandbox','--host-resolver-rules=MAP *.supabase.co ~NOTFOUND',`--force-device-scale-factor=${scale}`,`--disable-extensions-except=${stage}`,`--load-extension=${stage}`]
 });
 try{
  const page=await ctx.newPage();await page.bringToFront();
  const cdp=await ctx.newCDPSession(page);await cdp.send('Target.setDiscoverTargets',{discover:true});
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  await worker.evaluate(async reference=>{
   const M=globalThis.BSMSRealModel;
   const cap=await M.normalizeCapture('homework',{
    sourceStartDate:'2026-10-01',
    homeworkList:[
     {date:'2026-10-29',dateISO:'2026-10-29',subject:'Fictional subject',content:'Fictional task with a long word: '+('example'.repeat(20)),teacher:'ABC',time:'20 minutes'},
     {date:'2026-10-30',dateISO:'2026-10-30',subject:'Fictional subject two',content:'Another fictional task',teacher:'DEF',time:'10 minutes'}
    ],
    reminderList:[{date:'2026-10-29',dateISO:'2026-10-29',subject:'Fictional reminder',content:'Check the fictional note',teacher:'ABC',time:''}]
   });
   const state=M.applyCapture(M.emptyState(),cap,'desktop_manual',new Date('2026-10-29T12:00:00Z'));
   globalThis.__qaRow={revision:1,payload:state,updated_at:'2026-10-29T12:00:00Z'};
   globalThis.fetch=async(url,options)=>{
    const p=new URL(url).pathname;let status=200,data;
    if(p==='/auth/v1/token'){
     const body=JSON.parse(options.body);if(body.email!=='fictional@example.invalid'||body.password!=='FICTIONAL-CLOUD-PASSWORD')return new Response('{}',{status:400});
     data={access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600};
    }else if(p==='/rest/v1/bettersms_real_state_v1')data=[globalThis.__qaRow];
    else if(p==='/rest/v1/bettersms_subject_reference_v1')data=[{revision:1,teacher_map:reference}];
    else if(p==='/rest/v1/rpc/bettersms_real_commit_v1'){
     const body=JSON.parse(options.body);if(body.p_expected_revision!==globalThis.__qaRow.revision)return new Response(JSON.stringify({code:'P0001',message:'revision_conflict'}),{status:400});
     globalThis.__qaRow={revision:body.p_expected_revision+1,payload:body.p_payload,updated_at:'2026-10-29T12:01:00Z'};data=[globalThis.__qaRow];
    }else if(p==='/auth/v1/logout')return new Response(null,{status:204});
    else throw Error('Unexpected route');
    return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
   };
  },REF);
  await worker.evaluate(()=>chrome.action.openPopup());
  const popupURL=worker.url().replace('background.js','popup.html');
  let info;for(let i=0;i<40;i++){
   info=(await cdp.send('Target.getTargets')).targetInfos.find(x=>x.url===popupURL);
   if(info)break;await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(info,'Chrome action popup target must exist');
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:info.targetId,flatten:false});let next=1;
  async function cmd(method,params={}){
   const id=next++;let listener;
   const answer=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{cdp.off('Target.receivedMessageFromTarget',listener);reject(Error('CDP timeout: '+method));},8000);
    listener=e=>{if(e.sessionId!==sessionId)return;const m=JSON.parse(e.message);if(m.id!==id)return;clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',listener);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);};
    cdp.on('Target.receivedMessageFromTarget',listener);
   });
   await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});return answer;
  }
  async function js(expression){
   const r=await cmd('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
   if(r.exceptionDetails)throw Error(r.exceptionDetails.text+': '+(r.exceptionDetails.exception?.description||''));return r.result.value;
  }
  const evaluate=fn=>js(`(${fn.toString()})()`);
  async function click(selector){
   const point=await js(`(async()=>{
    const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing control');
    e.scrollIntoView({block:'center',inline:'nearest'});await new Promise(r=>setTimeout(r,60));
    const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
    return {x,y,width:innerWidth,height:innerHeight,visible:!e.hidden&&b.width>0&&b.height>0,disabled:e.disabled===true};
   })()`);
   assert.ok(point.visible&&!point.disabled&&point.x>0&&point.x<point.width&&point.y>0&&point.y<point.height,`control not accessible: ${selector} ${JSON.stringify(point)}`);
   await cmd('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
   await cmd('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
   await cmd('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
  }
  await evaluate(async()=>{
   if(document.readyState!=='complete')await new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
  });
  // After attachment, allow popup sizing to settle. A genuinely tiny screen
  // receives an extra delayed remeasurement to distinguish transient startup.
  await new Promise(r=>setTimeout(r,Number(scale)>=4?2000:500));
  const geometry=await evaluate(()=>{
   const root=document.documentElement,body=document.body,box=x=>{const r=x.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
   return {width:innerWidth,height:innerHeight,root:box(root),rootClientWidth:root.clientWidth,rootClientHeight:root.clientHeight,bodyClientWidth:body.clientWidth,bodyScrollWidth:body.scrollWidth,bodyClientHeight:body.clientHeight,bodyScrollHeight:body.scrollHeight,
    screenWidth:screen.availWidth,screenHeight:screen.availHeight,constrained:root.classList.contains('popup-constrained'),welcome:getComputedStyle(document.querySelector('.welcome')).display,
    form:box(document.querySelector('#login-form')),email:box(document.querySelector('#email')),login:box(document.querySelector('#login-button'))};
  });
  const minimumHeight=geometry.screenHeight<=240?60:120;
  assert.ok(geometry.width>=240&&geometry.height>=minimumHeight,`popup too small: ${JSON.stringify(geometry)}`);
  if(Number(scale)===1&&geometry.screenWidth>=1000&&geometry.screenHeight>=700){assert.equal(geometry.width,800);assert.equal(geometry.height,600);}
  assert.ok(Math.abs(geometry.root.width-geometry.width)<=1,`root should fit popup: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.bodyScrollWidth<=geometry.bodyClientWidth+1,`no horizontal overflow: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.email.width>=160&&geometry.email.right<=geometry.width,`email input fits: ${JSON.stringify(geometry)}`);
  if(geometry.width<=480)assert.equal(geometry.welcome,'none','small display should prioritise login');
  // Exercise visible controls with actual CDP mouse and keyboard input, not
  // JavaScript element.click(). scrollIntoView checks they remain reachable.
  await click('#email');await cmd('Input.insertText',{text:'fictional@example.invalid'});
  await click('#password');await cmd('Input.insertText',{text:'FICTIONAL-CLOUD-PASSWORD'});
  await click('#login-button');
  await evaluate(async()=>{
   const $=id=>document.getElementById(id);
   for(let i=0;i<100;i++){
    if(!$('signed-in').hidden&&!$('desktop-sync').disabled&&document.querySelectorAll('#homework-list .record-card').length===2)return;
    await new Promise(r=>setTimeout(r,50));
   }throw Error('Fictional login or records timed out');
  });
  await click('#homework-list input[type=checkbox]');
  await evaluate(async()=>{
   for(let i=0;i<100;i++){if(document.getElementById('revision-label').textContent.includes('版本 2'))return;await new Promise(r=>setTimeout(r,50));}
   throw Error('Fictional completion timed out');
  });
  await click('[data-tab="analysis"]');
  assert.equal(await evaluate(()=>!document.getElementById('analysis-view').hidden),true,'analysis view');
  await click('[data-tab="calendar"]');
  assert.equal(await evaluate(()=>!document.getElementById('calendar-view').hidden),true,'calendar view');
  await click('[data-tab="homework"]');
  const after=await evaluate(()=>({records:document.querySelectorAll('#homework-list .record-card').length,
   checked:document.querySelectorAll('#homework-list input:checked').length,
   rootWidth:document.documentElement.clientWidth,bodyWidth:document.body.clientWidth,scrollWidth:document.body.scrollWidth}));
  assert.equal(after.records,2);assert.equal(after.checked,1);assert.ok(after.scrollWidth<=after.bodyWidth+1,`signed-in page horizontal overflow: ${JSON.stringify(after)}`);
  if(process.env.POPUP_SCREENSHOT){const shot=await cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.POPUP_SCREENSHOT,Buffer.from(shot.data,'base64'));}
  console.log('Chrome actual action popup, scale',scale,'viewport',geometry.width+'×'+geometry.height,'screen',geometry.screenWidth+'×'+geometry.screenHeight,'constrained',geometry.constrained,'login, fictional records/mark/analysis/calendar, no horizontal overflow: PASS');
 }finally{await ctx.close();fs.rmSync(stage,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
