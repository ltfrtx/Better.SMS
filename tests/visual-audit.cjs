'use strict';
// Layout audit: all records, credentials and reference values are fictional.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const M=require('../src/common/model.js'),F=require('./synthetic-map.cjs');
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site');
const APP=process.env.APP_ORIGIN||'https://bettersms-ipad-demo.vercel.app',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const out=process.env.AUDIT_DIR||path.join(root,'release/layout-audit');fs.mkdirSync(out,{recursive:true});
async function fixture(){
 const map=F.map(),now=new Date(),day=now.toISOString().slice(0,10),month=day.slice(0,7),[y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate();
 const mk=(subject,content,teacher,time,date=day)=>({date,dateISO:date,subject,content,teacher,time});
 const records=[
  mk('Mathematics','完成課本練習，並檢查計算步驟。',map.math.Gp5,'45 分鐘'),
  mk('Physics','複習課堂筆記，準備下一課的小練習。\n檢查單位和計算步驟，完成指定題目。',map.electives.x1.PHY,'30 分鐘'),
  mk('English','Reading practice and vocabulary review.', 'ABC','35 分鐘'),
  mk('THS','整理課堂討論重點。',map.electives.x2.TH,'20 分鐘'),
  mk('ICT','完成練習並檢查答案。',map.electives.x3.ICT,'1 小時'),
  mk('Chinese Language','閱讀課文，寫下兩個觀察。','ABC','25 分鐘'),
 ];
 if(process.env.STRESS==='1'){
  // Long unbroken values emulate worst-case SMS text without using real data.
  records[2].subject='English '+('UNBROKEN'.repeat(20));records[2].content='DEMO'.repeat(180);
  records[2].teacher='FAKE'.repeat(40);records[2].time='LONG'.repeat(20);records[2].date='DATE'.repeat(20);
 }
 const reminders=[mk('English','記得帶備課堂筆記。','ABC','0 分鐘'),mk('STEAM','準備所需材料。','ABC','0 分鐘')];
 let s=M.applyCapture(M.emptyState(),await M.normalizeCapture('homework',{sourceStartDate:day,homeworkList:records,reminderList:reminders}),'ipad_bookmark',now);
 s.profile={...s.profile,mathGroup:'Gp5',x1:'PHY',x2:'TH',x3:'ICT'};
 const days=Array.from({length:n},(_,i)=>({date:month+'-'+String(i+1).padStart(2,'0'),schoolDay:i%7===1?'Day 1':'',closure:'',holiday:i%7===0||i%7===6}));
 const events=[{date:month+'-04',subject:'Physics',title:process.env.STRESS==='1'?'LONGTITLE'.repeat(65):'課堂小測',category:'Quiz X1',notes:'虛構示範資料',author:map.electives.x1.PHY},{date:month+'-13',subject:'English',title:'Vocabulary quiz',category:'Quiz',notes:'',author:'ABC'}];
 s=M.applyCapture(s,await M.normalizeCapture('quiz',{kind:'quiz',month,days,events}),'ipad_bookmark',now);s=M.setCompleted(s,s.homework.items[2].id,true);
 return {map,row:{revision:3,payload:s,updated_at:now.toISOString()}};
}
async function checkPage(page,stage){
 const size=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 assert.ok(size.scroll<=size.viewport+1,stage+' horizontal page overflow: '+JSON.stringify(size));
 return size;
}
async function inside(page,selector,parent){
 const child=await page.locator(selector).first().boundingBox(),outer=await page.locator(parent).first().boundingBox();
 assert.ok(child&&outer,selector+' missing');
 assert.ok(child.x>=outer.x-1&&child.x+child.width<=outer.x+outer.width+1,selector+' outside '+parent);
 return child;
}
async function run(){
 const fake=await fixture(),engine=process.env.ENGINE==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const viewports=[{name:'ipad-portrait',width:834,height:1194},{name:'ipad-landscape',width:1194,height:834},{name:'phone',width:390,height:844},{name:'small-phone',width:320,height:568},{name:'desktop',width:1440,height:1000},{name:'popup',width:800,height:600}];
 if(process.env.EXTRA_WIDTHS==='1')for(const w of [480,520,521,700,701,768,1024])viewports.push({name:'width-'+w,width:w,height:900});
 const chosen=viewports.filter(v=>!process.env.VIEWPORT||process.env.VIEWPORT===v.name);assert.ok(chosen.length,'unknown VIEWPORT');
 try{for(const vp of chosen){
  const context=await browser.newContext({viewport:{width:vp.width,height:vp.height},deviceScaleFactor:1}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const shot=async stage=>{if(process.env.NO_SCREENSHOT!=='1')await page.screenshot({path:path.join(out,`${engine.name()}-${vp.name}-${stage}.png`),fullPage:true});};
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===APP&&u.pathname.startsWith('/real/')){
    if(process.env.LIVE_SITE==='1')return route.continue();
    const f=path.join(site,u.pathname.slice(1));if(!fs.existsSync(f))return route.fulfill({status:404,body:'missing'});
    const type=f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html';return route.fulfill({status:200,contentType:type,body:fs.readFileSync(f)});
   }
   if(u.origin===SB){
    const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,accept','access-control-allow-methods':'GET,POST,OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});let data;
    const input=req.postData()?JSON.parse(req.postData()):{};if(input.p_key!=='a1'.repeat(32))return route.fulfill({status:403,headers,body:'{}'});
    if(u.pathname==='/rest/v1/rpc/bettersms_pair_read_v1')data=[fake.row];
    else if(u.pathname==='/rest/v1/rpc/bettersms_pair_reference_v1')data=[{revision:1,teacher_map:fake.map}];
    else throw Error('Unexpected mock endpoint '+u.pathname);
    return route.fulfill({status:200,headers,body:JSON.stringify(data)});
   }
   throw Error('Unexpected request '+u.origin);
  });
  await page.goto(APP+'/real/index.html');
  await checkPage(page,'login '+vp.name);
  const brand=await page.locator('.brand').boundingBox(),login=await page.locator('.login-grid').boundingBox();
  assert.ok(Math.abs(brand.x-login.x)<2,'header and body left edges should align '+vp.name);
  const mark=await page.locator('.mark').boundingBox(),dot=await page.locator('.mark span').boundingBox();
  assert.ok(dot.x>=mark.x&&dot.y>=mark.y&&dot.x+dot.width<=mark.x+mark.width&&dot.y+dot.height<=mark.y+mark.height,'logo dot must stay inside its mark '+vp.name);
  await inside(page,'#pair-input','.login-panel');await inside(page,'#pair-connect','.login-panel');
  assert.ok(parseFloat(await page.locator('#pair-input').evaluate(el=>getComputedStyle(el).fontSize))>=16,'avoid iOS input zoom');
  await shot('login');
  await page.fill('#pair-input','a1'.repeat(32));await page.click('#pair-connect');
  await page.waitForSelector('#read-button:not([disabled])');await page.waitForSelector('#homework-list .record-card');
  await checkPage(page,'homework '+vp.name);await page.locator('#sync-panel > summary').click();await inside(page,'#from-date','.sync-fields');await inside(page,'#sync-month','.sync-fields');
  const tabs=await page.locator('.tabs .tab').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,scroll:n.scrollWidth,client:n.clientWidth}}));
  assert.equal(tabs.length,4);for(let i=0;i<tabs.length;i++){assert.ok(tabs[i].h>=44&&tabs[i].scroll<=tabs[i].client+1,'tab clips text or target too small '+vp.name);if(i)assert.ok(tabs[i-1].x+tabs[i-1].w<=tabs[i].x+1,'overlapping tabs '+vp.name);}
  if(vp.width>480){const cards=await page.locator('#homework-list .record-card').all();const a=await cards[0].locator('.record-meta').boundingBox(),b=await cards[1].locator('.record-meta').boundingBox();assert.ok(Math.abs((a.y+a.height)-(b.y+b.height))<2,'card footers should align '+vp.name);}
  await page.selectOption('#date-filter','CUSTOM');await inside(page,'#custom-date','.filterbar');await checkPage(page,'custom date '+vp.name);await page.selectOption('#date-filter','ALL');
  // Test the visible viewport after scrolling, not only a full-page screenshot.
  await page.evaluate(()=>window.scrollTo(0,300));
  const header=await page.locator('.topbar').evaluate(e=>({top:e.getBoundingClientRect().top,height:e.getBoundingClientRect().height,scroll:window.scrollY,position:getComputedStyle(e).position}));
  assert.ok(header.scroll>0&&header.position==='sticky'&&Math.abs(header.top)<2&&header.height<vp.height/2,'sticky header geometry '+vp.name+': '+JSON.stringify(header));
  if(process.env.VIEWPORT_SCREENSHOT==='1')await page.screenshot({path:path.join(out,`${engine.name()}-${vp.name}-viewport-scrolled.png`)});
  await shot('homework');
  await page.click('#profile-details > summary');await page.locator('.profile-pop').waitFor();
  const panel=await page.locator('.profile-pop').boundingBox(),trigger=await page.locator('#profile-details > summary').boundingBox();
  assert.ok(panel.x>=-1&&panel.x+panel.width<=vp.width+1&&panel.y>=trigger.y+trigger.height-1,'profile panel must fit viewport and not overlap trigger '+vp.name);
  for(const id of ['#profile-math','#profile-x1','#profile-x2','#profile-x3'])await inside(page,id,'.profile-pop');
  await shot('profile');
  await page.locator('#reset-profile').scrollIntoViewIfNeeded();assert.ok(await page.locator('#reset-profile').isVisible(),'profile actions reachable');
  await page.click('#profile-details > summary');await page.click('[data-tab="analysis"]');
  await checkPage(page,'analysis '+vp.name);
  await shot('analysis');
  await page.click('[data-tab="calendar"]');
  await checkPage(page,'calendar '+vp.name);
  const prev=await inside(page,'#month-prev','.month-switcher'),month=await inside(page,'#calendar-month','.month-switcher'),next=await inside(page,'#month-next','.month-switcher');
  assert.ok(prev.x+prev.width<=month.x+1&&month.x+month.width<=next.x+1,'month controls must not overlap '+vp.name);
  assert.ok(Math.abs((prev.y+prev.height/2)-(month.y+month.height/2))<2&&Math.abs((next.y+next.height/2)-(month.y+month.height/2))<2,'month controls must share a baseline '+vp.name);
  assert.ok(await page.locator('.calendar-event').first().isVisible(),'calendar events need a visible small-screen indicator');
  const currentMonth=await page.locator('#calendar-month').inputValue();
  await page.click('#month-prev');assert.notEqual(await page.locator('#calendar-month').inputValue(),currentMonth,'previous month should change');
  await page.click('#month-next');assert.equal(await page.locator('#calendar-month').inputValue(),currentMonth,'next month should restore');
  await page.click('#calendar-detention');assert.ok(await page.locator('#calendar-detention').evaluate(e=>e.classList.contains('selected')));
  await page.click('#calendar-quiz');assert.ok(await page.locator('.calendar-event').first().isVisible(),'quiz events restored');
  await checkPage(page,'calendar interactions '+vp.name);await shot('calendar');
  await page.locator('.data-panel > summary').click();await page.locator('#pair-details > summary').click();await page.click('#show-pair');await page.waitForSelector('#pair-output-label:not([hidden])');await inside(page,'#pair-output','#pair-details');await checkPage(page,'pair settings '+vp.name);await shot('pair-settings');
  const measurements=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  console.log(engine.name(),vp.name,JSON.stringify(measurements),'errors',errors.length);assert.deepEqual(errors,[]);
  await context.close();
 }}finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exit(1);});
