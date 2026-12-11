'use strict';
// Real PostgREST on a temporary fictional space; no SMS, existing account,
// real teacher reference or real user data is fetched or displayed.
const {chromium,webkit}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const f=JSON.parse(fs.readFileSync('/home/user/bettersms-repair/qa-pair-live.json','utf8'));
const map=require('./synthetic-map.cjs').map(),root=path.resolve(__dirname,'..'),site=path.join(root,'release/site');
const APP='https://bettersms-ipad-demo.vercel.app',SB='https://vatezubbamkrilnuuxqq.supabase.co';
const conf=JSON.parse(fs.readFileSync(path.join(root,'release/vercel-headers.json'),'utf8')),csp=conf.headers.find(x=>x.source==='/real/:path*').headers.find(x=>x.key==='Content-Security-Policy').value;
async function run(engine){
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]}),contexts=[],errors=[];
 try{
  async function page(){
   const c=await browser.newContext({viewport:{width:834,height:1024}});contexts.push(c);
   await c.route('**/*',async r=>{const req=r.request(),u=new URL(req.url());
    if(u.origin===APP&&u.pathname.startsWith('/real/')){let file=path.join(site,u.pathname.slice(1));if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return r.fulfill({status:404,body:'missing'});let type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';return r.fulfill({status:200,headers:{'content-type':type+'; charset=utf-8','content-security-policy':csp},body:fs.readFileSync(file)});}
    if(u.origin===SB&&u.pathname==='/rest/v1/rpc/bettersms_pair_reference_v1'){
     const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'apikey,content-type,authorization','access-control-allow-methods':'POST,OPTIONS'};
     return r.fulfill({status:req.method()==='OPTIONS'?204:200,headers:h,body:req.method()==='OPTIONS'?'':JSON.stringify([{revision:1,teacher_map:map}])});
    }
    if(u.origin===SB&&u.pathname.startsWith('/rest/v1/rpc/bettersms_pair_'))return r.continue();
    return r.abort();
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(APP+'/real/#pair='+f.new);await p.waitForSelector('#pair-connect:not([disabled])');await p.click('#pair-connect');await p.waitForSelector('#read-button:not([disabled])');return p;
  }
  const a=await page(),b=await page();const before=Number((await a.locator('#revision-label').textContent()).match(/\d+/)[0]);
  await a.locator('#profile-details > summary').click();const next=(await a.locator('#profile-x1').inputValue())==='PHY'?'CHEM':'PHY';await a.selectOption('#profile-x1',next);await a.click('#save-profile');await a.locator('#revision-label').filter({hasText:'版本 '+(before+1)}).waitFor();
  await b.click('#read-button');await b.locator('#revision-label').filter({hasText:'版本 '+(before+1)}).waitFor();assert.equal(await b.locator('#profile-x1').inputValue(),next);
  await b.reload();await b.waitForSelector('#read-button:not([disabled])');assert.equal(await b.locator('#profile-x1').inputValue(),next);
  assert.deepEqual(errors,[]);console.log(engine.name(),'live PostgREST + local UI, two fictional devices, shared state, CORS and persistent pair PASS; reference mocked');
 }finally{for(const c of contexts)await c.close();await browser.close();}
}
(async()=>{for(const e of [chromium,webkit])await run(e);})().catch(e=>{console.error(e);process.exit(1);});
