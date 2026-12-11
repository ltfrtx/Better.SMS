'use strict';
// Real web code + fictional records and mocked cloud. No SMS or Supabase access.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const M=require('../src/common/model.js'),S=require('../src/common/subject-filter.js'),F=require('./synthetic-map.cjs');
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site');
const APP=process.env.APP_ORIGIN||'https://bettersms-ipad-demo.vercel.app',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const config=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8'));
const csp=config.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
async function backend(){
 const map=F.map(),r=(subject,content,teacher)=>({date:'2026-10-29',dateISO:'2026-10-29',subject,content,teacher,time:'10 minutes'});
 const cap=await M.normalizeCapture('homework',{sourceStartDate:'2026-10-01',homeworkList:[
  r('Mathematics','fictional chosen group',map.math.Gp5),r('Mathematics','fictional other group',map.math.Gp1),r('Mathematics','M1 fictional other module',map.math.Gp1),
  r('Physics','fictional chosen block',map.electives.x1.PHY),r('Physics','fictional other block',map.electives.x3.PHY),
  r('Chemistry','fictional other chemistry',map.electives.x1.CHEM),r('Chinese History','fictional other history',map.electives.x2.CHIS),
  r('THS','fictional chosen THS',map.electives.x2.TH),r('ICT','fictional chosen ICT',map.electives.x3.ICT),
  r('English','fictional common subject',''),r('Physics','fictional unknown teacher',''),r('Mathematics','fictional unknown math',''),
  r('Physics','X3 fictional conflicting marker',map.electives.x1.PHY)
 ],reminderList:[r('Chinese History','fictional excluded reminder',map.electives.x1.CHIS),r('English','fictional common reminder',''),r('Physics','fictional excluded physics reminder',map.electives.x3.PHY),r('THS','fictional chosen THS reminder',map.electives.x2.TH)]});
 const state=M.applyCapture(M.emptyState(),cap,'ipad_bookmark',new Date('2026-10-29T00:00:00Z'));
 const q={row:{revision:1,payload:state,updated_at:'2026-10-29T00:00:00Z'},writes:[],calls:[],mapMode:'good'};
 const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, content-type, accept','access-control-allow-methods':'GET,POST,OPTIONS'};
 async function route(route){
  const req=route.request(),u=new URL(req.url());
  if(u.origin===APP&&u.pathname.startsWith('/real/')){
   if(process.env.LIVE_SITE==='1')return route.continue();
   const f=path.join(site,u.pathname.slice(1));if(!fs.existsSync(f))return route.fulfill({status:404,body:'missing'});
   const type=f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html';
   return route.fulfill({status:200,headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp},body:fs.readFileSync(f)});
  }
  if(u.origin===SB){
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});let data,status=200;
   q.calls.push({path:u.pathname,method:req.method(),auth:req.headers().authorization||'',post:req.postData()});
   if(u.pathname==='/auth/v1/token')data={access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600};
   else if((req.headers().authorization||'')!=='Bearer fake-access'){status=401;data={};}
   else if(u.pathname==='/rest/v1/bettersms_real_state_v1')data=[q.row];
   else if(u.pathname==='/rest/v1/bettersms_subject_reference_v1'){
    if(q.mapMode==='offline'){status=503;data={};}else if(q.mapMode==='malformed')data=[{revision:1,teacher_map:{}}];else data=[{revision:1,teacher_map:map}];
   }else if(u.pathname==='/rest/v1/rpc/bettersms_real_commit_v1'){
    const input=JSON.parse(req.postData());if(input.p_expected_revision!==q.row.revision){status=400;data={code:'P0001',message:'revision_conflict'};}
    else{M.validateState(input.p_payload);q.writes.push(input.p_payload);q.row={revision:q.row.revision+1,payload:input.p_payload,updated_at:'2026-10-29T00:01:00Z'};data=[q.row];}
   }else throw Error('Unexpected fake route');
   return route.fulfill({status,headers,body:JSON.stringify(data)});
  }
  throw Error('Unexpected request '+u.origin);
 }
 return {map,q,route};
}
async function run(engine){
 const b=await backend(),browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const ctx=await browser.newContext({viewport:{width:834,height:1024}}),page=await ctx.newPage();let errors=[];
 page.on('pageerror',e=>errors.push(e.message));await ctx.route('**/*',b.route);
 try{
  await page.goto(APP+'/real/index.html');await page.fill('#email','fictional@example.invalid');await page.fill('#password','FICTIONAL-CLOUD-PASSWORD');await page.click('#login-button');
  await page.waitForSelector('#signed-in:not([hidden])');await page.waitForSelector('#read-button:not([disabled])');
  assert.equal(await page.locator('#legacy-map-file').count(),0,'no JS import required or offered');
  assert.equal(await page.locator('#homework-list .record-card').count(),13);
  assert.equal(b.q.calls.filter(c=>c.path==='/rest/v1/bettersms_subject_reference_v1').length,1);
  assert.ok(b.q.calls.filter(c=>c.path==='/rest/v1/bettersms_subject_reference_v1').every(c=>c.method==='GET'&&c.auth==='Bearer fake-access'&&!c.post));
  await page.click('#profile-details > summary');assert.match(await page.locator('#profile-map-summary').textContent(),/已自動載入/);
  for(const [field,value] of [['math','Gp5'],['x1','PHY'],['x2','TH'],['x3','ICT']])await page.selectOption('#profile-'+field,value);
  assert.match(await page.locator('#subject-filter-summary').innerText(),/尚未儲存/);
  assert.equal(await page.locator('#homework-list .record-card').count(),13,'unsaved changes must not masquerade as saved');
  const prior=JSON.parse(JSON.stringify(b.q.row.payload));await page.click('#save-profile');await page.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();
  assert.equal(b.q.row.payload.profile.mathGroup,'Gp5');assert.equal(b.q.row.payload.profile.x1,'PHY');assert.equal(b.q.row.payload.profile.x2,'TH');assert.equal(b.q.row.payload.profile.x3,'ICT');
  assert.deepEqual(b.q.row.payload.profile.teacherMap,prior.profile.teacherMap,'reference must not be injected into account state');
  for(const section of ['homework','reminders','calendars','completed'])assert.deepEqual(b.q.row.payload[section],prior[section],'existing '+section+' must be preserved');
  assert.equal(await page.locator('#homework-list .record-card').count(),8);assert.equal(await page.locator('#reminders-list .record-card').count(),2);
  assert.match(await page.locator('#subject-filter-summary').innerText(),/隱藏 7 項/);
  const text=await page.locator('#homework-list').innerText();for(const v of ['chosen group','chosen block','chosen THS','chosen ICT','common subject','unknown teacher','unknown math','conflicting marker'])assert.match(text,new RegExp(v));
  assert.doesNotMatch(text,/other group|other module|other block|other chemistry|other history/);assert.match(text,/未能確認|未能分辨/);assert.match(text,/不一致/);
  await page.check('#show-all-subjects');assert.equal(await page.locator('#homework-list .record-card').count(),13);assert.match(await page.locator('#homework-list').innerText(),/按選科原本隱藏/);assert.equal(b.q.writes.length,1,'review mode must not write cloud state');
  await page.uncheck('#show-all-subjects');assert.equal(await page.locator('#homework-list .record-card').count(),8);
  await page.reload();await page.waitForSelector('#read-button:not([disabled])');assert.equal(await page.locator('#homework-list .record-card').count(),8);assert.equal(await page.locator('#profile-x1').inputValue(),'PHY');
  b.q.mapMode='offline';await page.click('#read-button');await page.waitForSelector('#read-button:not([disabled])');assert.match(await page.locator('#subject-filter-summary').innerText(),/對照未能載入/);
  assert.match(await page.locator('#profile-map-summary').textContent(),/未能載入/);assert.match(await page.locator('#homework-list').innerText(),/fictional other group/,'unknown group must remain rather than vanish when reference fails');
  b.q.mapMode='malformed';await page.click('#read-button');await page.waitForSelector('#read-button:not([disabled])');assert.match(await page.locator('#profile-map-summary').textContent(),/未能載入/);
  b.q.mapMode='good';await page.click('#read-button');await page.waitForSelector('#read-button:not([disabled])');assert.match(await page.locator('#profile-map-summary').textContent(),/已自動載入/);assert.equal(await page.locator('#homework-list .record-card').count(),8);
  // A previous per-account map remains intact and continues to override the shared reference.
  const changed=M.clone(b.q.row.payload);changed.profile.teacherMap.electives.x3.PHY='QZZ';b.q.row={...b.q.row,revision:3,payload:changed};
  await page.click('#read-button');await page.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();assert.match(await page.locator('#profile-map-summary').textContent(),/保留原有個人對照/);
  await page.click('#profile-details > summary');await page.selectOption('#profile-math','Gp3');await page.click('#save-profile');await page.locator('#revision-label').filter({hasText:'版本 4'}).waitFor();
  assert.deepEqual(b.q.row.payload.profile.teacherMap,changed.profile.teacherMap);assert.deepEqual(b.q.row.payload.homework,changed.homework);
  assert.deepEqual(errors,[]);console.log(engine.name(),'fictional iPad-sized UI: automatic authenticated reference, screenshot selections, safety, review, reload, offline/retry, existing map/state: PASS');
 }finally{await ctx.close();await browser.close();}
}
(async()=>{for(const engine of process.env.ONLY_CHROMIUM?[chromium]:process.env.ONLY_WEBKIT?[webkit]:[chromium,webkit])await run(engine);})().catch(e=>{console.error(e);process.exit(1);});
