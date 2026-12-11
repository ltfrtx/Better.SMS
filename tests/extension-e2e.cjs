'use strict';
// Actual MV3 package + web UI, synthetic SMS pages, same entirely mocked cloud.
const {chromium}=require('playwright');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const F=require('./fixtures.cjs');
const REF=require('./synthetic-map.cjs').map();
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site'),APP='https://bettersms-ipad-demo.vercel.app',SMS='https://sms.twghlkss.edu.hk',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const conf=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8')),csp=conf.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
(async()=>{
 const stage=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bsms-real-qa-'));fs.cpSync(path.join(root,'release/extension'),stage,{recursive:true});
 if(process.env.DEBUG_EXT){const f=path.join(stage,'content.js');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace("  if(!sender||sender.id", "  console.log('EXT_SENDER',JSON.stringify(sender));\n  if(!sender||sender.id"));}
 const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:['--no-sandbox','--host-resolver-rules=MAP *.supabase.co ~NOTFOUND',`--disable-extensions-except=${stage}`,`--load-extension=${stage}`]});let mismatch=false,extra=false;const blocked=[];
 try{
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
  await worker.evaluate(reference=>{
   globalThis.__qa={row:null,commits:[],logouts:0,conflictNext:false,reference};
   globalThis.__mock=({url,body,auth})=>{
    const u=new URL(url),q=globalThis.__qa,b=body?JSON.parse(body):{};
    if(u.pathname==='/auth/v1/token'){
     if(b.email!=='dummy@example.invalid'||b.password!=='FICTIONAL-CLOUD-PASSWORD')return {status:400,data:{}};
     return {status:200,data:{access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600}};
    }
    if(u.pathname==='/auth/v1/logout'){q.logouts++;return {status:204,data:null};}
    if(auth!=='Bearer fake-access')return {status:401,data:{}};
    if(u.pathname==='/rest/v1/bettersms_real_state_v1')return {status:200,data:q.row?[q.row]:[]};
    if(u.pathname==='/rest/v1/bettersms_subject_reference_v1')return {status:200,data:[{revision:1,teacher_map:q.reference}]};
    if(u.pathname==='/rest/v1/rpc/bettersms_real_commit_v1'){
     const rev=q.row?q.row.revision:0;
     if(q.conflictNext){q.conflictNext=false;q.row={revision:rev+1,payload:{...q.row.payload,profile:{...q.row.payload.profile,x1:'CHEM'}},updated_at:new Date().toISOString()};return {status:400,data:{code:'P0001',message:'revision_conflict'}};}
     if(b.p_expected_revision!==rev)return {status:400,data:{code:'P0001',message:'revision_conflict'}};
     q.commits.push(b);q.row={revision:rev+1,payload:b.p_payload,updated_at:new Date().toISOString()};return {status:200,data:[q.row]};
    }throw Error('Unexpected fake endpoint');
   };
   globalThis.fetch=async(url,opts)=>{const r=globalThis.__mock({url,body:opts.body,auth:opts.headers.Authorization||''});return new Response(r.status===204?null:JSON.stringify(r.data),{status:r.status,headers:{'content-type':'application/json'}});};
  },REF);
  const handler=async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.protocol==='chrome-extension:'&&u.host===id)return route.continue();
   if(u.origin===APP&&u.pathname.startsWith('/real/')){if(process.env.LIVE_SITE==='1')return route.continue();const f=path.join(site,u.pathname.slice(1));if(!fs.existsSync(f))return route.fulfill({status:404,body:'missing'});const type=f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html';return route.fulfill({status:200,headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp},body:fs.readFileSync(f)});}
   if(u.origin===SMS){
    const month=u.searchParams.get('month')||'2026-10',from=u.searchParams.get('date')||'2026-10-01';let body=u.pathname==='/student/exam-calendar.php'?F.quiz(month):u.pathname==='/student/detention-calendar.php'?F.detention(month,mismatch):F.homework(from,extra);
    // A malicious resource in the fetched (not opened) HTML must stay inert.
    if(req.resourceType()!=='document')body=body.replace('</body>','<img src="https://not-allowed.example.invalid/beacon" onerror="globalThis.BAD=true"></body>');
    return route.fulfill({status:200,headers:{'content-type':'text/html; charset=utf-8'},body});
   }
   if(u.origin===SB){const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, content-type, accept','access-control-allow-methods':'GET,POST,OPTIONS'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});const r=await worker.evaluate(x=>globalThis.__mock(x),{url:req.url(),body:req.postData(),auth:req.headers().authorization||''});return route.fulfill({status:r.status,headers:h,body:r.status===204?'':JSON.stringify(r.data)});}
   blocked.push(req.url());return route.abort();
  };
  await ctx.route('**/*',handler);
  const popup=await ctx.newPage();popup.on('dialog',d=>d.accept());await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.fill('#email','dummy@example.invalid');await popup.fill('#password','FICTIONAL-CLOUD-PASSWORD');await popup.click('#login-button');await popup.waitForSelector('#signed-in:not([hidden])');await popup.waitForSelector('#desktop-sync:not([disabled])');
  assert.match(await popup.locator('#profile-map-summary').textContent(),/已自動載入/);assert.equal(await popup.locator('#legacy-map-file').count(),0);
  let stored=await worker.evaluate(()=>chrome.storage.session.get('realSession'));assert.equal(stored.realSession.access_token,'fake-access');assert.equal('password' in stored.realSession,false);
  await popup.fill('#from-date','2026-10-01');await popup.fill('#sync-month','2026-10');
  const [tab]=await Promise.all([ctx.waitForEvent('page'),popup.click('#desktop-open-sms')]);if(process.env.DEBUG_EXT)tab.on('console',m=>console.log('tab console',m.text()));await tab.route('**/*',handler);await tab.goto(SMS+'/student/records.php?feature=homework');await tab.waitForSelector('.student-record-content');
  await popup.click('#desktop-sync');
  try{await popup.locator('#desktop-status').filter({hasText:'版本 1'}).waitFor({timeout:10000});}catch(e){console.error('sync diagnostics',await popup.locator('#desktop-status').textContent(),await worker.evaluate(()=>globalThis.__qa),blocked);console.error('direct content diagnostic',await worker.evaluate(async()=>{const tabs=await chrome.tabs.query({url:'https://sms.twghlkss.edu.hk/student/*'});try{return {tabs:tabs.map(t=>({id:t.id,url:t.url})),response:await chrome.tabs.sendMessage(tabs[0].id,{type:'BSMS_REAL_FETCH_V1',kind:'homework',value:'2026-10-01'})};}catch(x){return {error:x.message};}}));throw e;}
  await popup.waitForSelector('#desktop-sync:not([disabled])');let qa=await worker.evaluate(()=>globalThis.__qa);
  assert.equal(qa.row.payload.homework.items.length,6);assert.equal(qa.row.payload.reminders.items.length,3);assert.equal(qa.row.payload.calendars.quiz['2026-10'].items.length,1);assert.equal(qa.row.payload.calendars.detention['2026-10'].items.length,1);
  assert.equal(qa.row.payload.homework.source,'desktop_manual');assert.doesNotMatch(JSON.stringify(qa.commits),/HTML_PRIVATE_MARKER_NOT_A_RECORD|FICTIONAL-CLOUD-PASSWORD/);assert.deepEqual(blocked,[]);
  const web=await ctx.newPage();await web.goto(APP+'/real/index.html');await web.fill('#email','dummy@example.invalid');await web.fill('#password','FICTIONAL-CLOUD-PASSWORD');await web.click('#login-button');await web.waitForSelector('#signed-in:not([hidden])');await web.waitForSelector('#homework-list .record-card');
  assert.equal(await web.locator('#homework-list .record-card').count(),6);await web.locator('#homework-list input').first().check();await web.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();
  await popup.click('#read-button');await popup.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();assert.equal(await popup.locator('#homework-list input:checked').count(),1);
  extra=true;await popup.click('#desktop-sync');await popup.locator('#desktop-status').filter({hasText:'版本 3'}).waitFor();await popup.waitForSelector('#desktop-sync:not([disabled])');
  await web.click('#read-button');await web.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();assert.equal(await web.locator('#homework-list .record-card').count(),7);assert.equal(await web.locator('#homework-list input:checked').count(),1);
  // An incomplete hypothetical detention response leaves that month untouched.
  mismatch=true;await popup.click('#desktop-sync');await popup.locator('#desktop-status').filter({hasText:'未能完整辨識：留堂'}).waitFor();await popup.waitForSelector('#desktop-sync:not([disabled])');qa=await worker.evaluate(()=>globalThis.__qa);assert.equal(qa.row.revision,4);assert.equal(qa.row.payload.calendars.detention['2026-10'].items.length,1);mismatch=false;
  // CAS conflict: another device wins immediately before the worker's write.
  await worker.evaluate(()=>{globalThis.__qa.conflictNext=true;});await popup.click('#desktop-sync');await popup.locator('#desktop-status').filter({hasText:'沒有覆蓋'}).waitFor();await popup.waitForSelector('#desktop-sync:not([disabled])');qa=await worker.evaluate(()=>globalThis.__qa);assert.equal(qa.row.revision,5);assert.equal(qa.row.payload.profile.x1,'CHEM');
  await popup.check('#auto-sync');await popup.locator('#desktop-status').filter({hasText:'每小時'}).waitFor();let alarm=await worker.evaluate(()=>chrome.alarms.get('bettersms_real_hourly_v1'));assert.equal(alarm.periodInMinutes,60);
  await worker.evaluate(()=>chrome.alarms.create('bettersms_real_hourly_v1',{when:Date.now()+2000}));await popup.locator('#desktop-status').filter({hasText:'定時同步'}).waitFor({timeout:20000});qa=await worker.evaluate(()=>globalThis.__qa);assert.equal(qa.row.revision,6);assert.equal(qa.row.payload.homework.source,'desktop_auto');
  const duplicate=await ctx.newPage();await duplicate.route('**/*',handler);await duplicate.goto(SMS+'/student/records.php?feature=homework');await popup.click('#desktop-sync');await popup.locator('#desktop-status').filter({hasText:'只保留一個'}).waitFor();qa=await worker.evaluate(()=>globalThis.__qa);assert.equal(qa.row.revision,6);await duplicate.close();
  await popup.click('#logout-button');await popup.waitForSelector('#login-card:not([hidden])');stored=await worker.evaluate(()=>chrome.storage.session.get('realSession'));assert.equal(stored.realSession,undefined);alarm=await worker.evaluate(()=>chrome.alarms.get('bettersms_real_hourly_v1'));assert.equal(alarm,undefined);
  await web.click('#read-button');await web.locator('#revision-label').filter({hasText:'版本 6'}).waitFor();
  // Re-enable auto, then stop the real MV3 worker and verify a cold startup
  // restores the alarm and keeps session storage. Host resolution for the real
  // backend is blocked; the restarted worker cannot reach Supabase.
  await popup.fill('#email','dummy@example.invalid');await popup.fill('#password','FICTIONAL-CLOUD-PASSWORD');await popup.click('#login-button');await popup.waitForSelector('#signed-in:not([hidden])');await popup.waitForSelector('#auto-sync:not([disabled])');await popup.check('#auto-sync');await popup.locator('#desktop-status').filter({hasText:'每小時'}).waitFor();
  await worker.evaluate(()=>chrome.alarms.clear('bettersms_real_hourly_v1'));
  const cdp=await ctx.newCDPSession(popup),scriptURL=worker.url();
  const waitVersion=status=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{cdp.off('ServiceWorker.workerVersionUpdated',listener);reject(Error('worker did not reach '+status));},10000);function listener(event){const v=event.versions.find(x=>x.scriptURL===scriptURL&&x.runningStatus===status);if(v){clearTimeout(timer);cdp.off('ServiceWorker.workerVersionUpdated',listener);resolve(v);}}cdp.on('ServiceWorker.workerVersionUpdated',listener);});
  const first=waitVersion('running');await cdp.send('ServiceWorker.enable');const version=await first;const stopped=waitVersion('stopped');await cdp.send('ServiceWorker.stopWorker',{versionId:version.versionId});await stopped;const restarted=waitVersion('running');await popup.reload();await restarted;
  await popup.waitForSelector('#signed-in:not([hidden])');stored=await popup.evaluate(()=>chrome.storage.session.get('realSession'));assert.equal(stored.realSession.access_token,'fake-access');alarm=await popup.evaluate(()=>chrome.alarms.get('bettersms_real_hourly_v1'));assert.equal(alarm.periodInMinutes,60);assert.equal(await popup.isChecked('#auto-sync'),true);
  assert.deepEqual(blocked,[]);console.log('Actual Chromium MV3 + web, fictional SMS and mocked shared cloud: manual, 6→7, marks, inert HTML, partial fail, CAS, shortened alarm, cold worker restart, multiple tabs, local logout PASS');
 }finally{await ctx.close();fs.rmSync(stage,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
