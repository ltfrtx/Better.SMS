/* First-run timing, failures, and CSD integration; entirely fictional fixtures. */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'popup.html'),'utf8');
const files=['date-utils.js','homework-parser.js','sms-document.js','sms-client.js','api-client.js','completion-bridge.js','token-vault.js','sync-service.js',
 'subject-filter.js','analysis-utils.js','analysis-ui.js','calendar-parser.js','calendar-client.js','compact-popover.js','calendar-ui.js','motion.js',
 'glass-nav.js','date-picker.js','subject-picker.js','global-motion.js','popup.js','tutorial.js'];
const KEY='betterSmsTutorialV1',PREF='betterSmsSyncPreference119';
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const old={subject:'CSD',content:'Fictional hidden cached homework',date:'12/12/2026',dateISO:'2026-12-12',time:'25 分鐘',teacher:'DEMO'};
function response(from){return `<!doctype html><html><body><section class="student-record-content"><form class="student-homework-record-filter"><input name="date" value="${from}"></form>
 <h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
 <tbody><tr><td>12/12/2026</td><td>1</td><td>CSD</td><td>Fictional CSD homework M2 X1</td><td>30 分鐘</td><td>DEMO</td></tr></tbody></table></div>
 <h2 class="student-table-title">提醒</h2><div class="student-homework-record-table"><table><thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
 <tbody><tr><td>13/12/2026</td><td>1</td><td>CSD</td><td>Fictional CSD reminder</td><td>0 分鐘</td><td>DEMO</td></tr></tbody></table></div></section></body></html>`;}
function create(options={}){
 const errors=[],calls=[],listeners=[],heldTutorial=[],heldInitial=[];
 const local=copy(options.local||{}),session=copy(options.session||{});
 const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html,{url:'https://extension.test/popup.html',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
 const w=dom.window,Real=w.Date,fixed=new Real('2026-12-10T04:00:00Z').getTime();
 w.Date=class extends Real{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};
 w.HTMLCanvasElement.prototype.getContext=()=>null;
 let rejectPreference=Boolean(options.rejectPreference),networkRelease=null;
 const networkGate=options.holdFetch ? new Promise(resolve=>{networkRelease=resolve;}) : null;
 function area(name,store){return {
  get(keys,cb){const k=Array.isArray(keys)?keys:[keys],out={};for(const x of k)if(Object.hasOwn(store,x))out[x]=copy(store[x]);
   const run=()=>queueMicrotask(()=>cb(out));
   if(name==='local'&&options.holdTutorialRead&&k.length===1&&k[0]===KEY)heldTutorial.push(run);
   else if(name==='local'&&options.holdInitialRead&&k.includes('savedState'))heldInitial.push(run);
   else run();},
  set(values,cb){if(name==='local'&&rejectPreference&&Object.hasOwn(values,PREF)){
    queueMicrotask(()=>{w.chrome.runtime.lastError={message:'fictional save failure'};if(cb)cb();w.chrome.runtime.lastError=null;});return;}
   const changes={};for(const [k,v] of Object.entries(values)){changes[k]={oldValue:copy(store[k]),newValue:copy(v)};store[k]=copy(v);}
   queueMicrotask(()=>{if(w.document)listeners.forEach(fn=>fn(changes,name));if(cb)cb();});},
  remove(keys,cb){for(const k of Array.isArray(keys)?keys:[keys])delete store[k];queueMicrotask(()=>{if(cb)cb();});},async setAccessLevel(){}
 };}
 const localArea=area('local',local),sessionArea=area('session',session);
 w.chrome={runtime:{lastError:null,sendMessage(msg,cb){assert.equal(msg.type,'BETTER_SMS_TUTORIAL_DISMISS_V1');localArea.set({[KEY]:'done'},()=>cb({ok:true}));}},
  storage:{local:localArea,session:sessionArea,onChanged:{addListener(fn){listeners.push(fn);}}},
  tabs:{query(_q,cb){queueMicrotask(()=>cb([]));},sendMessage(_id,_msg,cb){queueMicrotask(()=>cb(null));}}};
 w.fetch=async(url,init)=>{calls.push(String(url));if(networkGate)await networkGate;
  const u=new URL(url);return {url:String(url),status:200,ok:true,headers:{get:()=>null},text:async()=>response(u.searchParams.get('date'))};};
 for(const f of files)w.eval(fs.readFileSync(path.join(root,f),'utf8'));
 function emit(key,value){const oldValue=copy(local[key]);local[key]=copy(value);listeners.forEach(fn=>fn({[key]:{oldValue,newValue:copy(value)}},'local'));}
 return {dom,w,d:w.document,local,session,calls,errors,emit,heldTutorial,heldInitial,releaseNetwork:()=>networkRelease&&networkRelease(),
  setRejectPreference:value=>{rejectPreference=value;}};
}
async function until(predicate,ms=3000){const start=Date.now();while(!predicate()){if(Date.now()-start>ms)throw Error('Timed out in first-run test');await new Promise(r=>setTimeout(r,10));}}
const localBase=()=>({savedState:{dateFilter:'ALL',fromDate:'2026-12-01',mathGroup:'Gp6',x1:'HIST',x2:'BIO',x3:'ICT'},
 recordsSchemaVersion:2,homeworkList:[old],reminderList:[],sourceStartDate:'2026-12-01',isSynced:true,completedHomeworkMap:{'fictional-old-tick':true}});

test('late pending beats an earlier empty tutorial read; no network or cached homework until the choice is saved',async t=>{
 const a=create({local:localBase(),holdTutorialRead:true,holdFetch:true});t.after(()=>{a.releaseNetwork();a.dom.window.close();});
 await until(()=>a.heldTutorial.length>0);a.emit(KEY,'pending');assert.equal(a.d.querySelector('#tutorial-layer').hidden,false);
 a.heldTutorial.shift()();await new Promise(r=>setTimeout(r,25));
 assert.equal(a.d.querySelector('#sync-setup').hidden,true);assert.equal(a.calls.length,0);
 assert.equal(a.d.querySelector('#hw-list').textContent.includes(old.content),false);
 a.d.querySelector('#refresh').click();a.d.querySelector('#tab-calendar').click();assert.equal(a.calls.length,0);
 a.d.querySelector('#tutorial-skip').click();await until(()=>!a.d.querySelector('#sync-setup').hidden);
 a.emit(KEY,'pending');assert.equal(a.d.querySelector('#tutorial-layer').hidden,true,'late stale pending cannot cover the choice');
 assert.equal(a.local.completedHomeworkMap['fictional-old-tick'],true);assert.equal(a.calls.length,0);
 a.d.querySelector('input[name="sync-setup-choice"][value="html"]').click();a.d.querySelector('#sync-setup-confirm').click();
 await until(()=>a.local[PREF]==='html'&&a.calls.length>0);
 assert.equal(a.d.querySelector('#sync-setup').hidden,true);
 assert.equal(a.d.querySelector('#sync-loading').hidden,false);
 assert.match(a.d.querySelector('#hw-list').textContent,/Fictional hidden cached homework/);
 a.releaseNetwork();await until(()=>a.d.querySelector('#sync-loading').hidden);
 assert.equal(a.local.completedHomeworkMap['fictional-old-tick'],true);
 assert.deepEqual(a.errors,[]);
});

test('tutorial may close before the slower main storage read; setup waits for both',async t=>{
 const a=create({local:{...localBase(),[KEY]:'pending'},holdInitialRead:true});t.after(()=>a.dom.window.close());
 await until(()=>a.heldInitial.length>0&&!a.d.querySelector('#tutorial-layer').hidden);
 a.d.querySelector('#tutorial-skip').click();assert.equal(a.d.querySelector('#sync-setup').hidden,true);assert.equal(a.calls.length,0);
 a.heldInitial.shift()();await until(()=>!a.d.querySelector('#sync-setup').hidden);
 assert.equal(a.calls.length,0);assert.equal(a.d.querySelector('#hw-list .hw-card'),null);assert.deepEqual(a.errors,[]);
});

test('failed preference write keeps setup, old data and token intact without starting a request; retry succeeds',async t=>{
 const a=create({local:{...localBase(),[KEY]:'done',betterSmsApiToken119:'FAKE_OLD_KEY'},rejectPreference:true,holdFetch:true});
 t.after(()=>{a.releaseNetwork();a.dom.window.close();});await until(()=>!a.d.querySelector('#sync-setup').hidden);
 a.d.querySelector('input[name="sync-setup-choice"][value="html"]').click();a.d.querySelector('#sync-setup-confirm').click();
 await until(()=>a.d.querySelector('#sync-setup-status').classList.contains('is-error'));
 assert.equal(a.d.querySelector('#sync-setup').hidden,false);assert.equal(a.calls.length,0);assert.equal(a.local[PREF],undefined);
 assert.equal(a.local.betterSmsApiToken119,'FAKE_OLD_KEY');assert.deepEqual(a.local.homeworkList,[old]);
 assert.match(a.d.querySelector('#sync-setup-status').textContent,/failure|未能|儲存/);
 a.setRejectPreference(false);a.d.querySelector('#sync-setup-confirm').click();
 await until(()=>a.local[PREF]==='html'&&a.calls.length>0);assert.equal(a.d.querySelector('#sync-loading').hidden,false);
 a.releaseNetwork();await until(()=>a.d.querySelector('#sync-loading').hidden);assert.deepEqual(a.errors,[]);
});

test('a missing install state safely starts the guide rather than assuming it was skipped',async t=>{
 const a=create({local:localBase()});t.after(()=>a.dom.window.close());
 await until(()=>!a.d.querySelector('#tutorial-layer').hidden,2000);assert.equal(a.d.querySelector('#sync-setup').hidden,true);assert.equal(a.calls.length,0);
 a.d.querySelector('#tutorial-skip').click();await until(()=>!a.d.querySelector('#sync-setup').hidden);
 assert.equal(a.calls.length,0);assert.deepEqual(a.errors,[]);
});

test('a source saved by another popup is reread, unlocked and synced once',async t=>{
 const a=create({local:{...localBase(),[KEY]:'done'},holdFetch:true});t.after(()=>{a.releaseNetwork();a.dom.window.close();});
 await until(()=>!a.d.querySelector('#sync-setup').hidden);a.emit(PREF,'html');
 await until(()=>a.calls.length===1);assert.equal(a.d.querySelector('#sync-setup').hidden,true);
 assert.equal(a.d.querySelector('#sync-loading').hidden,false);a.releaseNetwork();
 await until(()=>a.d.querySelector('#sync-loading').hidden);assert.equal(a.calls.length,1);assert.deepEqual(a.errors,[]);
});

test('configured upgrades never see the source choice and keep the saved motion preference',async t=>{
 const a=create({local:{...localBase(),[KEY]:'done',[PREF]:'html',savedState:{motionStyle:'fade',motionSpeed:'slow',lowPerformance:true,futureFlag:'kept'}}});
 t.after(()=>a.dom.window.close());await until(()=>a.d.querySelector('#sync-status').classList.contains('synced'));
 assert.equal(a.d.querySelector('#sync-setup').hidden,true);assert.equal(a.d.querySelector('#tutorial-layer').hidden,true);
 assert.equal(a.d.querySelector('#motion-style').value,'fade');assert.equal(a.d.querySelector('#motion-speed').value,'0');
 assert.equal(a.d.querySelector('#low-performance').checked,true);assert.equal(a.local.savedState.futureFlag,'kept');assert.deepEqual(a.errors,[]);
});

test('CSD quizzes follow common subjects in both HTML and API, but API uncertainty remains',async t=>{
 const a=create({local:{[KEY]:'done',[PREF]:'html'}});t.after(()=>a.dom.window.close());
 const decide=a.w.BetterSMSCalendarUI.quizDecision;
 for(const mathGroup of ['ALL','Gp1','Gp2','Gp3','Gp4','Gp5','Gp6']){
  const profile={mathGroup,x1:'HIST',x2:'BIO',x3:'ICT'};
  const event={subject:'CSD',title:'M2 X1 fictional quiz',category:'Quiz · X3',author:'Added by DEMO'};
  assert.deepEqual(copy(decide(event,profile)),{visible:true,warning:''});
  const api=copy(decide({...event,apiSource:true},profile));assert.equal(api.visible,true);
  assert.match(api.warning,/API/);assert.doesNotMatch(api.warning,/未列於選科表/);
 }
 assert.equal(a.w.BetterSMSSubjectFilter.isCommonSubject('XCSD2'),false);
 await until(()=>a.d.querySelector('#sync-status').classList.contains('synced'));
});
