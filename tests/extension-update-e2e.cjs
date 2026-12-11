'use strict';
// Verify Chrome keeps an unpacked extension's ID and local storage when its
// files are replaced IN THE SAME DIRECTORY and reloaded. No real accounts.
// Set OLD_HYBRID_ZIP to a delivered earlier Hybrid ZIP for an exact upgrade;
// without it the test simulates the previous manifest version from current files.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
const release=path.resolve(__dirname,'../release/extension');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bsms-upgrade-'));
 const stage=path.join(temp,'extension');fs.mkdirSync(stage);
 if(process.env.OLD_HYBRID_ZIP){
  execFileSync('unzip',['-qq',path.resolve(process.env.OLD_HYBRID_ZIP),'-d',stage]);
 }else{
  fs.cpSync(release,stage,{recursive:true});const manifest=path.join(stage,'manifest.json');
  const m=JSON.parse(fs.readFileSync(manifest));m.version='2.0.1';m.version_name='Better.SMS Hybrid 2.0.1';
  fs.writeFileSync(manifest,JSON.stringify(m));
 }
 const ctx=await chromium.launchPersistentContext(path.join(temp,'profile'),{channel:'chromium',headless:false,viewport:null,
  args:['--no-sandbox','--host-resolver-rules=MAP *.supabase.co ~NOTFOUND',`--disable-extensions-except=${stage}`,`--load-extension=${stage}`]});
 try{
  const old=ctx.serviceWorkers().find(w=>w.url().endsWith('/background.js'))||await ctx.waitForEvent('serviceworker',w=>w.url().endsWith('/background.js'));
  const before=await old.evaluate(async()=>{
   await chrome.storage.local.set({qaUpgradeMarker:'fictional-local-data',realAutoEnabled:false});
   await chrome.storage.session.set({qaUpgradeSession:'fictional-session'});
   return {id:chrome.runtime.id,version:chrome.runtime.getManifest().version};
  });
  const newVersion=JSON.parse(fs.readFileSync(path.join(release,'manifest.json'))).version;
  assert.notEqual(before.version,newVersion,'old and new versions must differ');
  // Match the real unpacked-extension workflow: developer mode must be on.
  const manager=await ctx.newPage();await manager.goto('chrome://extensions');
  const toggle=manager.locator('extensions-toolbar').locator('#devMode');
  if(await toggle.getAttribute('checked')===null)await toggle.click();
  const item=manager.locator('extensions-item').filter({hasText:'Better.SMS Hybrid'});
  fs.cpSync(release,stage,{recursive:true,force:true});
  const next=ctx.waitForEvent('serviceworker',{timeout:12000}).then(worker=>({worker}),error=>({error}));
  await item.locator('#dev-reload-button').click();
  // Wake a dormant worker by opening its popup as a temporary extension tab.
  await new Promise(resolve=>setTimeout(resolve,800));
  const page=await ctx.newPage();await page.goto(`chrome-extension://${before.id}/popup.html`);
  const found=await next;if(found.error)throw found.error;const updated=found.worker;
  const after=await updated.evaluate(async()=>({id:chrome.runtime.id,version:chrome.runtime.getManifest().version,
   local:await chrome.storage.local.get(['qaUpgradeMarker','realAutoEnabled']),session:await chrome.storage.session.get('qaUpgradeSession')}));
  assert.equal(after.version,newVersion);assert.equal(after.id,before.id,'extension ID changed');
  assert.equal(after.local.qaUpgradeMarker,'fictional-local-data','local data lost');assert.equal(after.local.realAutoEnabled,false);
  assert.equal(after.session.qaUpgradeSession,undefined,'session expected to be cleared on reload');
  console.log('Chrome unpacked',before.version,'→',after.version,'same-folder reload:',process.env.OLD_HYBRID_ZIP?'actual old ZIP':'simulated old manifest','same ID, fictional local storage retained, session cleared: PASS');
 }finally{await ctx.close();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
