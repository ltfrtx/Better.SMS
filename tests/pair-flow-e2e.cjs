'use strict';
// Browser pairing, migration, backup and key revocation, fictional data only.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../src/common/model.js'),mock=require('./mock-pair.cjs');
const root=path.resolve(__dirname,'..'),site=path.join(root,'release/site'),APP='https://bettersms-ipad-demo.vercel.app',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const conf=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8')),csp=conf.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,accept','access-control-allow-methods':'GET,POST,OPTIONS'};
function routeFor(b){return async r=>{
 const req=r.request(),u=new URL(req.url());
 if(u.origin===APP&&u.pathname.startsWith('/real/')){if(process.env.LIVE_SITE==='1')return r.continue();let p=path.join(site,u.pathname.slice(1));if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');if(!fs.existsSync(p))return r.fulfill({status:404,body:'missing'});const type=p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html';return r.fulfill({status:200,headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp},body:fs.readFileSync(p)});}
 if(u.origin===SB){if(req.method()==='OPTIONS')return r.fulfill({status:204,headers,body:''});try{const {status,data}=b.handle({url:req.url(),method:req.method(),body:req.postData(),auth:req.headers().authorization||''});return r.fulfill({status,headers,body:status===204?'':JSON.stringify(data)});}catch(_){return r.abort();}}
 throw Error('Unexpected request '+u.origin);
};}
async function context(browser,b){const c=await browser.newContext({viewport:{width:834,height:1194}});await c.route('**/*',routeFor(b));return c;}
async function openSettings(page){await page.locator('.data-panel > summary').click();await page.locator('#pair-details > summary').click();}
async function run(engine){
 const b=mock.create(),invite='d4'.repeat(32);b.addInvite(invite);
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});let a,c2,c3,c4;const errors=[];
 try{
  a=await context(browser,b);const p=await a.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.goto(APP+'/real/#invite='+invite);await p.waitForSelector('#start-new:not([disabled])');assert.equal(await p.evaluate(()=>location.hash),'');assert.equal(await p.locator('#email').isVisible(),false);assert.equal(await p.locator('#password').isVisible(),false);
  await p.click('#start-new');await p.waitForSelector('#read-button:not([disabled])');assert.match(await p.locator('#cloud-summary').innerText(),/尚未/);assert.equal(b.invites.get(mock.hash(invite)).owner,'new-1');
  await p.reload();await p.waitForSelector('#read-button:not([disabled])');assert.equal(await p.locator('#login-card').isHidden(),true);
  await p.locator('#profile-details > summary').click();await p.selectOption('#profile-math','Gp5');await p.click('#save-profile');await p.locator('#revision-label').filter({hasText:'版本 1'}).waitFor();
  await openSettings(p);await p.click('#show-pair');const oldKey=await p.locator('#pair-output').inputValue();assert.match(oldKey,/^[0-9a-f]{64}$/);
  // Link is a secret, accepted only on another clean device; fragment removed.
  c2=await context(browser,b);const q=await c2.newPage();q.on('pageerror',e=>errors.push(e.message));q.on('dialog',d=>d.accept());await q.goto(APP+'/real/#pair='+oldKey);await q.waitForSelector('#pair-connect:not([disabled])');assert.equal(await q.evaluate(()=>location.hash),'');await q.click('#pair-connect');await q.waitForSelector('#read-button:not([disabled])');assert.equal(await q.locator('#profile-math').inputValue(),'Gp5');
  await q.locator('#profile-details > summary').click();await q.selectOption('#profile-x1','PHY');await q.click('#save-profile');await q.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();
  await p.click('#read-button');await p.locator('#revision-label').filter({hasText:'版本 2'}).waitFor();assert.equal(await p.locator('#profile-x1').inputValue(),'PHY');
  // Lost rotation response must not lose access: the pending key is reconciled.
  b.loseRotation();await p.click('#rotate-pair');await p.locator('#pair-status').filter({hasText:'網絡'}).waitFor();await p.click('#show-pair');await p.waitForFunction(old=>document.getElementById('pair-output').value!==old,oldKey);const newKey=await p.locator('#pair-output').inputValue();assert.notEqual(newKey,oldKey);
  await q.click('#read-button');await q.waitForSelector('#login-card:not([hidden])');assert.match(await q.locator('#login-status').innerText(),/失效/);
  await q.fill('#pair-input',newKey);await q.click('#pair-connect');await q.waitForSelector('#read-button:not([disabled])');assert.equal(await q.locator('#profile-x1').inputValue(),'PHY');
  // Valid backup import overwrites only after confirmation; malformed input fails closed.
  await q.locator('.data-panel > summary').click();await q.locator('.data-panel .mapping > summary').last().click();
  const backup=M.emptyState();backup.profile.mathGroup='Gp2';await q.locator('#import-file').setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'bettersms-hybrid-backup-v1',state:backup}))});
  await q.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();assert.equal(b.rows.get('new-1').payload.profile.mathGroup,'Gp2');
  await q.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{bad')});await q.locator('#global-status').filter({hasText:'格式不符'}).waitFor();assert.equal(b.rows.get('new-1').revision,3);
  // An already-used invite cannot create another space.
  c3=await context(browser,b);const r=await c3.newPage();await r.goto(APP+'/real/#invite='+invite);await r.waitForSelector('#start-new:not([disabled])');await r.click('#start-new');await r.locator('#login-status').filter({hasText:'已使用或過期'}).waitFor();assert.equal(b.rows.size,1);
  // One-time automatic migration uses the same fictional legacy row, unmodified.
  const legacy=M.emptyState();legacy.profile.x2='TH';const row={revision:7,payload:legacy,updated_at:'2026-01-01T00:00:00Z'};b.rows.set('a',row);
  c4=await context(browser,b);await c4.addInitScript(()=>sessionStorage.setItem('bettersms_real_session_v1',JSON.stringify({access_token:'fake-access-a',refresh_token:'fake-refresh-a',expires_at:Math.floor(Date.now()/1000)+3600})));
  const s=await c4.newPage();s.on('pageerror',e=>errors.push(e.message));await s.goto(APP+'/real/');await s.waitForSelector('#read-button:not([disabled])');assert.equal(await s.locator('#profile-x2').inputValue(),'TH');assert.deepEqual(b.rows.get('a'),row);assert.equal(await s.evaluate(()=>sessionStorage.getItem('bettersms_real_session_v1')),null);
  // Disconnect affects this device only, keeping the space and other device.
  await p.click('#logout-button');await p.waitForSelector('#login-card:not([hidden])');assert.equal(b.rows.get('new-1').revision,3);await q.click('#read-button');await q.locator('#revision-label').filter({hasText:'版本 3'}).waitFor();
  assert.deepEqual(errors,[]);console.log(engine.name(),'fictional invite, one-time migration, pairing, cross-device updates, persisted key, lost-response rotation recovery, revocation, backup and local disconnect: PASS');
 }finally{for(const c of [a,c2,c3,c4])if(c)await c.close();await browser.close();}
}
(async()=>{for(const e of process.env.ONLY_CHROMIUM?[chromium]:process.env.ONLY_WEBKIT?[webkit]:[chromium,webkit])await run(e);})().catch(e=>{console.error(e);process.exit(1);});
