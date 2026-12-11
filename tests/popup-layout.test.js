'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const css=read('src/extension/popup.css'),fit=read('src/extension/popup-fit.js');

test('extension popup starts with fixed dimensions, while web stays responsive',()=>{
 const rule=css.match(/html\.extension\s*\{([^}]+)\}/);assert.ok(rule);
 for(const property of ['width: 800px','height: 600px','min-width: 800px','min-height: 600px','max-width: none','max-height: none'])assert.ok(rule[1].includes(property),property);
 assert.doesNotMatch(rule[1],/\b(?:max-width|max-height)\s*:\s*100v[wh]/);
 assert.match(css,/@media\s*\(max-width:\s*480px\)[\s\S]*\.welcome\s*\{\s*display:\s*none/);
 const site=read('src/web/index.html');assert.match(site,/<html lang="zh-Hant">/);assert.doesNotMatch(site,/popup\.css|popup-fit\.js/);
 if(fs.existsSync(path.join(root,'release/extension/popup.html'))){
  const html=read('release/extension/popup.html');assert.match(html,/<html lang="zh-Hant" class="extension">/);
  assert.ok(html.indexOf('popup.css')>html.indexOf('app.css'));assert.ok(html.indexOf('popup-fit.js')<html.indexOf('app.js'));
  assert.doesNotMatch(html,/bookmark-data\.js/);
  assert.equal(read('release/extension/app.css'),read('release/site/real/app.css'));
 }
});

function simulated(width,height,clientHeight=height,protocol='chrome-extension:',screenHeight=900){
 const listeners={},values={},classes=new Set(),timers=new Map();let next=0;
 const root={clientHeight,style:{setProperty:(key,value)=>values[key]=value},classList:{contains:x=>classes.has(x),add:x=>classes.add(x)}};
 const window={innerWidth:width,innerHeight:height,screen:{availHeight:screenHeight},addEventListener:(name,fn)=>listeners[name]=fn};
 const runBatch=()=>{const current=[...timers.values()];timers.clear();for(const fn of current)fn();};
 const runTimers=()=>{while(timers.size)runBatch();};
 vm.runInNewContext(fit,{location:{protocol},document:{documentElement:root},window,setTimeout:fn=>{const id=++next;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)});
 return {listeners,values,classes,window,runBatch,runTimers};
}

test('fixed popup does not shrink to a transient tiny startup viewport',()=>{
 const s=simulated(160,600);s.listeners.load();s.runTimers();assert.equal(s.classes.has('popup-constrained'),false);
 s.window.innerWidth=800;s.listeners.resize();s.runTimers();assert.equal(s.classes.has('popup-constrained'),false);
});

test('genuinely constrained popup uses concrete sizes and restores scrollbar gutter',()=>{
 const s=simulated(499,360,345);s.listeners.load();s.runTimers();
 assert.equal(s.classes.has('popup-constrained'),true);assert.equal(s.values['--popup-width'],'499px');assert.equal(s.values['--popup-height'],'360px');
});

test('extremely short confirmed screen remeasures after an extra delay and does not cover controls',()=>{
 const s=simulated(379,90,75,'chrome-extension:',180);s.listeners.load();s.runBatch();
 assert.equal(s.classes.has('popup-constrained'),false,'must wait for Chrome startup');
 s.runBatch();assert.equal(s.classes.has('popup-constrained'),true);s.runTimers();
 assert.equal(s.values['--popup-width'],'379px');assert.equal(s.values['--popup-height'],'90px');
 assert.match(css,/@media\s*\(max-height:\s*160px\)[\s\S]*\.topbar\s*\{\s*position:\s*static/);
});

test('web execution does not install popup resize logic',()=>{
 const s=simulated(499,360,345,'https:');assert.deepEqual(s.listeners,{});
});
