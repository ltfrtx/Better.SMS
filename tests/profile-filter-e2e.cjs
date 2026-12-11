'use strict';
// Exercise the selection table and private-map workflow in the actual web UI.
// All accounts, records and teacher codes are synthetic; all network is mocked.
const {chromium,webkit}=require('playwright');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const M=require('../src/common/model.js'),S=require('../src/common/subject-filter.js');
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site');
const APP=process.env.APP_ORIGIN||'https://bettersms-ipad-demo.vercel.app',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const config=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8'));
const csp=config.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
function syntheticMap(){
 const math={},electives={x1:{},x2:{},x3:{}};let i=0;
 for(const g of S.mathGroups)math[g]='QM'+String.fromCharCode(65+i++);
 i=0;for(const [b,codes] of Object.entries(S.BLOCK_SUBJECTS))for(const code of codes)electives[b][code]='QE'+String.fromCharCode(65+i++);
 return {math,electives};
}
function legacySource(map){
 const obj=x=>Object.entries(x).map(([k,v])=>`${k}:'${v}'`).join(',');
 return `const MATH = { ${obj(map.math)} };\nconst ELECTIVES = {\n${Object.entries(map.electives).map(([b,m])=>` ${b}:{${obj(m)}}`).join(',\n')}\n};\n// FICTIONAL_SOURCE_MUST_NOT_UPLOAD`;
}
async function backend(){
 const map=syntheticMap(),r=(subject,content,teacher)=>({date:'2026-10-29',dateISO:'2026-10-29',subject,content,teacher,time:'10 minutes'});
 const cap=await M.normalizeCapture('homework',{sourceStartDate:'2026-10-01',homeworkList:[
  r('Mathematics','fictional selected math',map.math.Gp5),r('Mathematics','fictional other math',map.math.Gp1),
  r('Chemistry','fictional selected chemistry',map.electives.x1.CHEM),r('Chemistry','fictional other chemistry',map.electives.x2.CHEM),
  r('Chinese History','fictional unselected history',map.electives.x1.CHIS),r('Biology','fictional selected biology',map.electives.x2.BIO),
  r('ICT','fictional unselected ICT',map.electives.x3.ICT),r('English','fictional common subject',''),r('Physics','fictional unselected physics',map.electives.x3.PHY)
 ],reminderList:[r('Chinese History','fictional unselected reminder',map.electives.x1.CHIS),r('Chinese Language','fictional common reminder','')]});
 const state=M.applyCapture(M.emptyState(),cap,'desktop_manual',new Date('2026-10-29T00:00:00Z'));
 state.profile={...state.profile,mathGroup:'Gp5',x1:'CHEM',x2:'BIO',x3:'ECON'};
 const q={row:{revision:1,payload:state,updated_at:'2026-10-29T00:00:00Z'},writes:[]};
 const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, content-type, accept','access-control-allow-methods':'GET,POST,OPTIONS'};
 async function route(route){
  const req=route.request(),u=new URL(req.url());
  if(u.origin===APP&&u.pathname.startsWith('/real/')){
   if(process.env.LIVE_SITE==='1')return route.continue(); // Only public app assets; the backend stays mocked.
   const f=path.join(site,u.pathname.slice(1));if(!fs.existsSync(f))return route.fulfill({status:404,body:'missing'});
   const type=f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html';
   return route.fulfill({status:200,headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp},body:fs.readFileSync(f)});
  }
  if(u.origin===SB){
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});let data,status=200;
   if(u.pathname==='/auth/v1/token')data={access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600};
   else if(u.pathname==='/rest/v1/bettersms_real_state_v1')data=[q.row];
   else if(u.pathname==='/rest/v1/rpc/bettersms_real_commit_v1'){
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
  assert.equal(await page.locator('#homework-list .record-card').count(),6);
  assert.equal(await page.locator('#reminders-list .record-card').count(),1);
  assert.match(await page.locator('#subject-filter-summary').innerText(),/隱藏 4 項/);
  assert.match(await page.locator('#homework-list').innerText(),/fictional other math/);
  assert.match(await page.locator('#homework-list').innerText(),/數學組別未能確認/);
  assert.doesNotMatch(await page.locator('#homework-list').innerText(),/fictional unselected history/);
  await page.check('#show-all-subjects');assert.equal(await page.locator('#homework-list .record-card').count(),9);
  assert.match(await page.locator('#homework-list').innerText(),/按選科原本隱藏/);assert.equal(b.q.writes.length,0,'review must not write cloud state');
  await page.uncheck('#show-all-subjects');assert.equal(await page.locator('#homework-list .record-card').count(),6);
  await page.click('#profile-details > summary');
  assert.equal(await page.locator('#profile-x1 option').count(),7);assert.equal(await page.locator('#profile-x2 option').count(),7);assert.equal(await page.locator('#profile-x3 option').count(),7);
  assert.equal(await page.locator('#profile-x1 option[value="ICT"]').count(),0);
  assert.match(await page.locator('#profile-map-summary').innerText(),/尚未匯入老師對照/);
  // Simulate an older out-of-block selection and verify an unrelated save does
  // not replace it with ALL. This is a fictional backend only.
  b.q.row={...b.q.row,revision:2,payload:{...b.q.row.payload,profile:{...b.q.row.payload.profile,x1:'ICT'}}};
  await page.click('#read-button');await page.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();
  assert.equal(await page.locator('#profile-x1').inputValue(),'ICT');assert.match(await page.locator('#profile-choice-status').innerText(),/舊設定/);
  await page.selectOption('#profile-math','Gp3');await page.click('#save-profile');await page.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();
  assert.equal(b.q.row.payload.profile.x1,'ICT','older choice must be retained');
  await page.selectOption('#profile-x1','CHEM');await page.selectOption('#profile-math','Gp5');await page.locator('.mapping > summary').click();
  const source=legacySource(b.map);await page.locator('#legacy-map-file').setInputFiles({name:'subject-filter.js',mimeType:'text/javascript',buffer:Buffer.from(source)});
  await page.locator('#mapping-status').filter({hasText:'24 項'}).waitFor();assert.equal(b.q.writes.length,1,'import alone must not commit');
  assert.match(await page.locator('#profile-map-summary').innerText(),/本機讀取/);
  await page.click('#save-profile');await page.locator('#revision-label').filter({hasText:'版本 4'}).waitFor();
  assert.equal(b.q.row.payload.profile.x1,'CHEM');assert.equal(b.q.row.payload.profile.teacherMap.math.Gp5,b.map.math.Gp5);
  assert.doesNotMatch(JSON.stringify(b.q.writes),/FICTIONAL_SOURCE_MUST_NOT_UPLOAD/);
  assert.equal(await page.locator('#homework-list .record-card').count(),4);
  const text=await page.locator('#homework-list').innerText();assert.match(text,/fictional selected math/);assert.match(text,/fictional selected chemistry/);
  assert.doesNotMatch(text,/fictional other math|fictional other chemistry|fictional unselected history/);
  assert.match(await page.locator('#profile-map-summary').innerText(),/已設定老師對照/);
  assert.deepEqual(errors,[]);console.log(engine.name(),'fictional selection table, transparent review mode, old choice preservation, private local import, exact cross-block/math filtering: PASS');
 }finally{await ctx.close();await browser.close();}
}
(async()=>{for(const engine of process.env.ONLY_CHROMIUM?[chromium]:process.env.ONLY_WEBKIT?[webkit]:[chromium,webkit])await run(engine);})().catch(e=>{console.error(e);process.exit(1);});
