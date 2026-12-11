'use strict';
// Real application code, fictional school HTML and fully mocked cloud.
// Does not contact the school or Supabase.
const {chromium,webkit}=require('playwright');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const M=require('../src/common/model.js');const F=require('./fixtures.cjs'),mock=require('./mock-pair.cjs');
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site');
const APP='https://bettersms-ipad-demo.vercel.app',ALIAS='https://bettersms-ipad-demo-ltf306s-projects.vercel.app',SMS='https://sms.twghlkss.edu.hk',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const config=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8'));
const appCsp=config.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
const ctype=p=>p.endsWith('.js')?'text/javascript; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':p.endsWith('.html')?'text/html; charset=utf-8':'text/plain; charset=utf-8';
function fakeBackend(){
 const backend=mock.create(),{rows,writes,calls}=backend;let detentionMismatch=false;
 const jsonHeaders={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, content-type, accept','access-control-allow-methods':'GET,POST,OPTIONS'};
 async function route(r){
  const req=r.request(),u=new URL(req.url());calls.push({url:req.url(),method:req.method()});
  if([APP,ALIAS].includes(u.origin)&&u.pathname.startsWith('/real/')){
   if(process.env.LIVE_SITE==='1')return r.continue(); // Public Vercel files only; SMS and cloud stay mocked.
   const rel=u.pathname.slice(1);if(rel.includes('..'))return r.abort();const f=path.join(site,rel);
   if(!fs.existsSync(f))return r.fulfill({status:404,body:'missing'});
   return r.fulfill({status:200,headers:{'content-type':ctype(f),'content-security-policy':appCsp},body:fs.readFileSync(f)});
  }
  if(u.origin===SMS){
   const month=u.searchParams.get('month')||'2026-10',from=u.searchParams.get('date')||'2026-10-01';let body;
   if(u.pathname==='/student/records.php')body=F.homework(from);else if(u.pathname==='/student/exam-calendar.php')body=F.quiz(month);else if(u.pathname==='/student/detention-calendar.php')body=F.detention(month,detentionMismatch);else body='<h1>not allowed</h1>';
   return r.fulfill({status:200,headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'"},body});
  }
  if(u.origin===SB){
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:jsonHeaders,body:''});
   const {status,data}=backend.handle({url:req.url(),method:req.method(),body:req.postData(),auth:req.headers().authorization||''});
   return r.fulfill({status,headers:jsonHeaders,body:JSON.stringify(data)});
  }
  throw Error('Unexpected network request: '+req.url());
 }
 return {...backend,route,setMismatch(v){detentionMismatch=v;}};
}
async function login(page,email){await page.locator('.legacy-migration > summary').click();await page.fill('#email',email);await page.fill('#password','FICTIONAL-CLOUD-PASSWORD');await page.click('#login-button');await page.waitForSelector('#signed-in:not([hidden])');await page.waitForSelector('#read-button:not([disabled])');}
async function openAndCapture(app,ctx,kind,code,spoof=false){
 const [child]=await Promise.all([ctx.waitForEvent('page'),app.click('#open-'+kind)]);child.on('dialog',d=>{if(process.env.DEBUG_BROWSER)console.log('dialog',d.message());return d.accept();});if(process.env.DEBUG_BROWSER){child.on('console',m=>console.log('child console',m.type(),m.text()));child.on('pageerror',e=>console.log('child pageerror',e.message));}await child.waitForLoadState('domcontentloaded');
 assert.equal(new URL(child.url()).origin,SMS);assert.equal(await child.evaluate(()=>!!window.opener),true,'opened SMS must retain opener in test');
 if(spoof){
  const [rogue]=await Promise.all([ctx.waitForEvent('page'),child.evaluate(()=>window.open('/student/records.php?feature=homework','_blank'))]);await rogue.waitForLoadState('domcontentloaded');
  await rogue.evaluate(origin=>window.opener.opener.postMessage({type:'BSMS_REAL_CAPTURE_V1',kind:'homework',data:{sourceStartDate:'2026-10-01',homeworkList:[],reminderList:[]}},origin),new URL(app.url()).origin);
  await app.waitForTimeout(200);assert.equal(await app.locator('#capture-preview').isHidden(),true,'same-origin wrong window must be rejected');await rogue.close();
 }
 if(process.env.DEBUG_BROWSER&&kind==='homework'){for(const f of ['date-utils.js','homework-parser.js','sms-document.js'])await child.addScriptTag({content:fs.readFileSync(path.join(root,'src/common',f),'utf8')});console.log('parser diagnostics',await child.evaluate(()=>{try{return {data:window.BetterSMSSmsDocument.parseDocument(document,'2026-10-01').diagnostics};}catch(e){return {error:e.message,diagnostics:e.diagnostics,heads:[...document.querySelectorAll('h2')].map(x=>x.textContent),tables:document.querySelectorAll('table').length};}}));}
 await child.evaluate(url=>{const a=document.createElement('a');a.href=url;document.body.append(a);a.click();a.remove();},code);return child;
}
async function one(engine,origin){
 const backend=fakeBackend(),browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]}),ctx=await browser.newContext({viewport:{width:834,height:1024}});let errors=[];
 await ctx.route('**/*',backend.route);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(origin+'/real/index.html');await login(page,'a@example.invalid');
  assert.match(await page.locator('#cloud-summary').innerText(),/尚未/);
  await page.locator('#sync-panel > summary').click();
  await page.fill('#from-date','2026-10-01');await page.fill('#sync-month','2026-10');const code=await page.locator('#bookmark-code').inputValue();assert.ok(code.startsWith('javascript:'));assert.ok(code.length>1000);
  // Another same-origin SMS window is not the specifically opened sender.
  const child=await openAndCapture(page,ctx,'homework',code,true);
  try{await page.waitForSelector('#capture-preview:not([hidden])',{timeout:8000});}catch(e){if(process.env.DEBUG_BROWSER)console.log('capture status:',await page.locator('#capture-status').textContent(),'child:',child.url(),'errors:',errors);throw e;}assert.equal(backend.writes.length,0,'preview must precede upload');
  assert.match(await page.locator('#capture-summary').innerText(),/功課 6 項、提醒 3 項/);
  assert.match(await page.locator('#preview-items').textContent(),/Fictional task one/);
  await page.click('#confirm-capture');await page.locator('#revision-label').filter({hasText:'版本 1'}).waitFor();
  assert.equal(await page.locator('#homework-list .record-card').count(),6);assert.equal(await page.locator('#reminder-count').innerText(),'3');
  const parsed=backend.rows.get('a').payload.homework.items.find(x=>x.subject==='Physics');assert.equal(parsed.teacher,'ABC');assert.equal(parsed.time,'30 分鐘');
  assert.doesNotMatch(JSON.stringify(backend.writes),/HTML_PRIVATE_MARKER_NOT_A_RECORD|FICTIONAL-CLOUD-PASSWORD/);
  assert.equal(await page.locator('#homework-list img').count(),0,'SMS text must be rendered as text');await child.close();
  await page.locator('#homework-list input[type=checkbox]').first().check();await page.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();
  assert.equal(Object.values(backend.rows.get('a').payload.completed).filter(Boolean).length,1);
  await page.click('[data-tab="analysis"]');assert.match(await page.locator('#analysis-content').innerText(),/待完成功課/);
  await page.click('[data-tab="homework"]');await page.selectOption('#date-filter','CUSTOM');await page.fill('#custom-date','2026-10-31');assert.equal(await page.locator('#homework-list .record-card').count(),2);
  await page.selectOption('#date-filter','ALL');
  const quiz=await openAndCapture(page,ctx,'quiz',code);await page.waitForSelector('#capture-preview:not([hidden])');assert.match(await page.locator('#capture-summary').innerText(),/小測 1 項/);await page.click('#confirm-capture');await page.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();await quiz.close();
  const det=await openAndCapture(page,ctx,'detention',code);await page.waitForSelector('#capture-preview:not([hidden])');assert.match(await page.locator('#capture-summary').innerText(),/留堂 1 項/);await page.click('#confirm-capture');await page.locator('#revision-label').filter({hasText:'版本 4'}).waitFor();await det.close();
  await page.click('[data-tab="calendar"]');assert.match(await page.locator('#calendar-content').innerText(),/Fictional quiz/);await page.click('#calendar-detention');assert.match(await page.locator('#calendar-content').innerText(),/Fictional detention/);assert.match(await page.locator('#calendar-notice').innerText(),/留堂仍在測試/);
  backend.setMismatch(true);const bad=await openAndCapture(page,ctx,'detention',code);await page.locator('#capture-status').filter({hasText:'不完整'}).waitFor();assert.equal(await page.locator('#capture-preview').isHidden(),true);assert.equal(backend.rows.get('a').revision,4);await bad.close();backend.setMismatch(false);
  // Real CAS conflict: change cloud after opening, then confirm older preview.
  const stale=await openAndCapture(page,ctx,'homework',code);await page.waitForSelector('#capture-preview:not([hidden])');const prior=backend.rows.get('a'),changed=JSON.parse(JSON.stringify(prior));changed.revision++;changed.payload.profile.x1='CHEM';backend.rows.set('a',changed);
  await page.click('#confirm-capture');await page.locator('#capture-status').filter({hasText:'沒有覆蓋'}).waitFor();assert.equal(backend.rows.get('a').revision,5);assert.equal(backend.rows.get('a').payload.profile.x1,'CHEM');await stale.close();
  // Reference arrives automatically; saving one choice preserves prior state.
  await page.locator('#profile-details > summary').click();assert.match(await page.locator('#profile-map-summary').innerText(),/老師對照已載入/);
  assert.equal(await page.locator('#legacy-map-file').count(),0);const oldMap=M.clone(backend.rows.get('a').payload.profile.teacherMap);
  await page.selectOption('#profile-math','Gp5');await page.click('#save-profile');await page.locator('#revision-label').filter({hasText:'版本 6'}).waitFor();
  assert.equal(backend.rows.get('a').payload.profile.mathGroup,'Gp5');assert.deepEqual(backend.rows.get('a').payload.profile.teacherMap,oldMap);assert.equal(await page.locator('#profile-details').evaluate(e=>e.open),false);
  // Stored key survives reload. A second device connects without credentials.
  await page.reload();await page.waitForSelector('#read-button:not([disabled])');assert.equal(await page.locator('#homework-list .record-card').count()>0,true);
  await page.locator('.data-panel > summary').click();await page.locator('#pair-details > summary').click();await page.click('#show-pair');const key=await page.locator('#pair-output').inputValue();assert.match(key,/^[0-9a-f]{64}$/);
  const device=await browser.newContext({viewport:{width:834,height:1024}});await device.route('**/*',backend.route);
  const paired=await device.newPage();await paired.goto(origin+'/real/index.html#pair='+key);await paired.waitForSelector('#pair-input');assert.equal(await paired.evaluate(()=>location.hash),'');assert.equal(await paired.locator('#pair-input').inputValue(),key);
  await paired.click('#pair-connect');await paired.waitForSelector('#read-button:not([disabled])');assert.equal(await paired.locator('#homework-list .record-card').count(),await page.locator('#homework-list .record-card').count());
  await paired.reload();await paired.waitForSelector('#read-button:not([disabled])');assert.equal(await paired.locator('#login-card').isHidden(),true);
  // Independent account on a different device sees no row and cannot see A.
  const independent=await browser.newContext({viewport:{width:834,height:1024}});await independent.route('**/*',backend.route);
  const other=await independent.newPage();await other.goto(origin+'/real/index.html');await login(other,'b@example.invalid');assert.match(await other.locator('#cloud-summary').innerText(),/尚未/);assert.equal(await other.locator('#homework-list .record-card').count(),0);
  await independent.close();await device.close();
  assert.deepEqual(errors,[]);console.log(engine.name(),new URL(origin).host,'fictional bookmark preview, no raw HTML, records, marks, date, analysis, calendars, rejection, CAS, auto reference & isolation: PASS');
 }finally{await ctx.close();await browser.close();}
}
(async()=>{for(const engine of process.env.ONLY_CHROMIUM?[chromium]:process.env.ONLY_WEBKIT?[webkit]:[chromium,webkit])for(const origin of [APP,ALIAS])await one(engine,origin);})().catch(e=>{console.error(e);process.exit(1);});
