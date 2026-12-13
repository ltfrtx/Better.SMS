/* Integration tests for the real popup and fictional records only. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const calendarFixtures = require('./fixtures/calendar-synthetic.js');
const root = path.join(__dirname, '..');
const markup = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const scripts = ['date-utils.js','homework-parser.js','sms-document.js','sms-client.js','subject-filter.js','analysis-utils.js','analysis-ui.js',
    'calendar-parser.js','calendar-client.js','compact-popover.js','calendar-ui.js','motion.js','glass-nav.js','date-picker.js','subject-picker.js',
    'global-motion.js','api-client.js','completion-bridge.js','token-vault.js','sync-service.js','popup.js'];
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const tokenKey = 'betterSmsApiToken119', preferenceKey = 'betterSmsSyncPreference119';
const oldHw = '12/12/2026_Chinese Language_Fictional reading_DEMO';
const oldRem = 'reminder:13/12/2026_English_Fictional reminder_DEMO';
function htmlBody(from) {
    return `<!doctype html><html lang="en"><body><section class="student-record-content">
      <form class="student-homework-record-filter"><input name="date" value="${from}"></form>
      <h2 class="student-table-title">功課</h2><div class="student-homework-record-table"><table>
      <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
      <tbody><tr><td>12/12/2026</td><td>1</td><td>Chinese Language</td><td>Fictional reading</td><td>15 分鐘</td><td>DEMO</td></tr></tbody></table></div>
      <h2 class="student-table-title">提醒</h2><div class="student-homework-record-table"><table>
      <thead><tr><th>日期</th><th>編號</th><th>科目</th><th>內容</th><th>預計時間</th><th>指派老師</th></tr></thead>
      <tbody><tr><td>13/12/2026</td><td>2</td><td>English</td><td>Fictional reminder</td><td>0 分鐘</td><td>DEMO</td></tr></tbody></table></div>
      </section></body></html>`;
}
const meta = { api_version:'1',scope:'class',mode:'read',class_name:'DEMO-CLASS',from:'2026-11-01',to:'2027-01-02',generated_at:'fictional' };
const hw = {id:1,handin_date:'2026-12-12',class_name:'DEMO-CLASS',slot_number:1,subject:'Chinese Language',details:'Fictional reading',estimated_completion_minutes:15,teacher_code:'DEMO',last_updated_at:'fictional'};
const rem = {id:2,handin_date:'2026-12-13',class_name:'DEMO-CLASS',slot_number:2,subject:'English',details:'Fictional reminder',estimated_completion_minutes:0,teacher_code:'DEMO',last_updated_at:'fictional'};
const quiz = {id:7,class_name:'DEMO-CLASS',exam_date:'2026-12-15',event_type:'unverified type',subject:'Mathematics',quiz_group:'unverified group',title:'Group 4 fictional quiz',notes:'Fictional note',teacher_code:'DEMO',updated_at:'fictional'};
function response(url, body, status=200) {
    return {url:String(url),status,ok:status>=200&&status<300,headers:{get:()=>null},json:async()=>copy(body),text:async()=>String(body)};
}
function makeApp(options={}) {
    const errors=[],calls=[],tabMessages=[],listeners=[];
    const local=options.local || {}, session=options.session || {};
    const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
    const dom=new JSDOM(markup,{url:'https://extension.test/popup.html',runScripts:'outside-only',virtualConsole});
    const w=dom.window, Real=w.Date, fixed=new Real('2026-12-10T04:00:00Z').getTime();
    w.Date=class extends Real {constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};
    if(options.locks)Object.defineProperty(w.navigator,'locks',{value:options.locks,configurable:true});
    function area(name,store) {
        return {
            get(keys,cb){const out={};for(const key of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(store,key))out[key]=copy(store[key]);queueMicrotask(()=>cb(out));},
            set(values,cb){const changes={};for(const [key,value] of Object.entries(values)){changes[key]={oldValue:copy(store[key]),newValue:copy(value)};store[key]=copy(value);}
                queueMicrotask(()=>{if(w.document)listeners.forEach(fn=>fn(changes,name));if(cb)cb();});},
            remove(keys,cb){const changes={};for(const key of Array.isArray(keys)?keys:[keys]){if(Object.hasOwn(store,key))changes[key]={oldValue:copy(store[key])};delete store[key];}
                queueMicrotask(()=>{if(w.document)listeners.forEach(fn=>fn(changes,name));if(cb)cb();});},
            async setAccessLevel(){}
        };
    }
    w.chrome={runtime:{lastError:null},storage:{local:area('local',local),session:area('session',session),onChanged:{addListener(fn){listeners.push(fn);}}},
        tabs:{query(_q,cb){queueMicrotask(()=>cb([]));},sendMessage(_id,msg,cb){tabMessages.push(copy(msg));queueMicrotask(()=>cb(null));}}};
    w.fetch=async(url,init)=>{
        url=String(url);calls.push({url,init});
        if(options.handleRequest){const result=await options.handleRequest(url,init,calls);if(result)return result;}
        const u=new URL(url);
        if(u.pathname==='/api/v1/homework.php') return response(url,{...meta,homework:[hw],reminders:[rem]});
        if(u.pathname==='/api/v1/quizzes.php') return response(url,{...meta,quizzes:[quiz]});
        if(u.pathname==='/student/records.php') return response(url,htmlBody(u.searchParams.get('date')));
        if(u.pathname==='/student/detention-calendar.php') return response(url,calendarFixtures.detention(u.searchParams.get('month')));
        if(u.pathname==='/student/exam-calendar.php') return response(url,calendarFixtures.quiz(u.searchParams.get('month')));
        throw Error('Unexpected fictional test URL');
    };
    for(const script of scripts) w.eval(fs.readFileSync(path.join(root,script),'utf8'));
    return {dom,w,doc:w.document,local,session,calls,tabMessages,errors};
}
async function waitFor(predicate,timeout=4000) {
    const start=Date.now();while(!predicate()) {if(Date.now()-start>timeout)throw Error('Timed out waiting for 1.19 popup');await new Promise(r=>setTimeout(r,10));}
}
function change(w,el,value) {el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));}
function apiCalls(app,pathPart='') {return app.calls.filter(x=>x.url.includes('/api/v1/')&&x.url.includes(pathPart));}
function synced(app,source) {return app.doc.querySelector('#sync-status').classList.contains('synced')&&app.doc.querySelector('#sync-status').textContent.includes(source);}

test('first-run API selection, session token and old homework/reminder ticks survive both source switches',async t=>{
    const app=makeApp({local:{completedHomeworkMap:{[oldHw]:true,[oldRem]:true},savedState:{dateFilter:'ALL',motionStyle:'off'}}});
    t.after(()=>app.dom.window.close());const {doc,w,local,session}=app;
    await waitFor(()=>synced(app,'SMS'));assert.equal(doc.querySelector('#sync-setup').hidden,false);
    assert.equal(doc.querySelector('#hw-list input.hw-checkbox').checked,true);
    doc.querySelector('input[name="sync-setup-choice"][value="api"]').click();
    doc.querySelector('#setup-api-token').value='FAKE_SESSION_TOKEN';
    doc.querySelector('#sync-setup-confirm').click();
    await waitFor(()=>synced(app,'API') && local[preferenceKey]==='api');
    assert.equal(doc.querySelector('#sync-setup').hidden,true);
    assert.equal(session[tokenKey],'FAKE_SESSION_TOKEN');assert.equal(local[tokenKey],undefined);
    assert.equal(local.recordsSchemaVersion,3,'older versions must not interpret API rows as HTML cache');
    assert.equal(doc.querySelector('#hw-list input.hw-checkbox').checked,true);
    assert.equal(doc.querySelector('#reminder-list input.hw-checkbox').checked,true);
    assert.match(doc.querySelector('#sync-message').textContent,/完整性尚未核實/);
    const request=apiCalls(app,'homework')[0];assert.equal(new URL(request.url).search,'');
    assert.equal(request.init.headers.Authorization,'Bearer FAKE_SESSION_TOKEN');assert.equal(request.init.credentials,'omit');
    assert.ok(!JSON.stringify(local.syncDiagnostics).includes('FAKE_SESSION_TOKEN'));
    doc.querySelector('#hw-list input.hw-checkbox').click();
    await waitFor(()=>local.completedHomeworkMap[oldHw]===undefined);
    change(w,doc.querySelector('#sync-preference'),'html');await waitFor(()=>synced(app,'SMS')&&local[preferenceKey]==='html');
    assert.equal(local.recordsSchemaVersion,2,'HTML cache retains the original schema');
    assert.equal(doc.querySelector('#hw-list input.hw-checkbox').checked,false);
    assert.equal(doc.querySelector('#reminder-list input.hw-checkbox').checked,true);
    doc.querySelector('#reminder-list input.hw-checkbox').click();
    await waitFor(()=>local.completedHomeworkMap[oldRem]===undefined);
    change(w,doc.querySelector('#sync-preference'),'api');await waitFor(()=>synced(app,'API')&&local[preferenceKey]==='api');
    assert.equal(doc.querySelector('#hw-list input.hw-checkbox').checked,false);
    assert.equal(doc.querySelector('#reminder-list input.hw-checkbox').checked,false);
    assert.deepEqual(app.errors,[]);
});

test('both fallback directions report the source without disclosing the token or overwriting preference',async t=>{
    const a=makeApp({local:{[preferenceKey]:'api'},session:{[tokenKey]:'FAKE_BAD_TOKEN'},handleRequest:async url=>{
        if(url.includes('/api/v1/'))return response(url,{},401);
    }});t.after(()=>a.dom.window.close());await waitFor(()=>synced(a,'SMS'));
    assert.equal(a.local[preferenceKey],'api');assert.match(a.doc.querySelector('#sync-message').textContent,/改用 SMS 網頁/);
    assert.equal(apiCalls(a).length,1);assert.ok(!JSON.stringify(a.local.syncDiagnostics).includes('FAKE_BAD_TOKEN'));
    const b=makeApp({local:{[preferenceKey]:'html'},session:{[tokenKey]:'FAKE_OTHER_TOKEN'},handleRequest:async url=>{
        if(url.includes('/student/records.php'))return {...response(url,'not logged in'),url:'https://sms.twghlkss.edu.hk/login.php'};
    }});t.after(()=>b.dom.window.close());await waitFor(()=>synced(b,'API'));
    assert.equal(b.local[preferenceKey],'html');assert.match(b.doc.querySelector('#sync-message').textContent,/改用 API/);
    assert.ok(b.calls.every(call=>!call.url.includes('FAKE_OTHER_TOKEN')));
    assert.ok(b.tabMessages.every(msg=>!JSON.stringify(msg).includes('FAKE_OTHER_TOKEN')));
});

test('settings explicitly remember a token locally, then delete it from both areas',async t=>{
    const app=makeApp({local:{[preferenceKey]:'html'}});t.after(()=>app.dom.window.close());const {doc,local,session}=app;
    await waitFor(()=>synced(app,'SMS'));
    doc.querySelector('#settings-api-token').value='FAKE_PERSISTENT_TOKEN';doc.querySelector('#settings-api-remember').checked=true;
    doc.querySelector('#save-api-token').click();await waitFor(()=>local[tokenKey]==='FAKE_PERSISTENT_TOKEN');
    await waitFor(()=>doc.querySelector('#api-token-status').textContent.includes('非加密密碼庫'));
    assert.equal(session[tokenKey],undefined);assert.equal(doc.querySelector('#settings-api-token').value,'');
    doc.querySelector('#delete-api-token').click();await waitFor(()=>local[tokenKey]===undefined&&doc.querySelector('#api-token-status').textContent.includes('尚未設定'));
    assert.equal(session[tokenKey],undefined);assert.equal(local[preferenceKey],'html');
});

test('an API empty result is not presented as a verified green zero',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'TODAY'}},session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
        if(url.includes('/api/v1/homework.php'))return response(url,{...meta,homework:[],reminders:[]});
    }});t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.match(app.doc.querySelector('#hw-list').textContent,/完整性未核實/);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/完整性未核實/);
    assert.equal(app.doc.querySelector('.reminder-empty-success'),null);
});

test('selecting a day beyond the API end falls back to HTML instead of inventing an empty API day',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api'},session:{[tokenKey]:'FAKE_TOKEN'}});t.after(()=>app.dom.window.close());
    await waitFor(()=>synced(app,'API'));const {doc,w}=app;
    doc.querySelector('#custom-date').value='2027-02-15';doc.querySelector('#apply-custom-date').click();
    await waitFor(()=>synced(app,'SMS')&&doc.querySelector('#sync-message').textContent.includes('完整範圍'));
    assert.equal(app.local.sourceEndDate119,'');assert.equal(app.local.savedState.customDate,'2027-02-15');
});

test('a future date chosen while a shorter API request is in flight is rechecked before commit',async t=>{
    let release;let apiCount=0;
    const prior={recordsSchemaVersion:2,homeworkList:[],reminderList:[],sourceStartDate:'2026-12-01',isSynced:true,
        savedState:{dateFilter:'TODAY',fromDate:'2026-12-01'},[preferenceKey]:'api'};
    const app=makeApp({local:prior,session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
        if(url.includes('/api/v1/homework.php') && ++apiCount===1) {await new Promise(resolve=>{release=resolve;});return response(url,{...meta,homework:[hw],reminders:[rem]});}
    }});t.after(()=>app.dom.window.close());await waitFor(()=>typeof release==='function');
    app.doc.querySelector('#custom-date').value='2027-02-15';app.doc.querySelector('#apply-custom-date').click();release();
    await waitFor(()=>synced(app,'SMS')&&app.doc.querySelector('#sync-message').textContent.includes('完整範圍'));
    assert.ok(apiCount>=2);assert.equal(app.local.sourceEndDate119,'');assert.equal(app.local.savedState.customDate,'2027-02-15');
});

test('detention stays on HTML; API quiz keeps uncertain groups visible and flags missing school-day data',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{mathGroup:'Gp1',dateFilter:'ALL',motionStyle:'off'}},session:{[tokenKey]:'FAKE_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    app.doc.querySelector('#tab-calendar').click();await waitFor(()=>app.doc.querySelector('#calendar-status').textContent.includes('SMS'));
    assert.equal(apiCalls(app,'quizzes').length,0);
    app.doc.querySelector('#calendar-quiz').click();await waitFor(()=>app.doc.querySelector('#calendar-status').textContent.includes('API'));
    assert.equal(apiCalls(app,'quizzes').length,1);
    assert.match(app.doc.querySelector('.calendar-agenda').textContent,/Group 4 fictional quiz/);
    assert.match(app.doc.querySelector('#calendar-content').textContent,/完整性、測驗類型及組別尚未核實/);
    assert.match(app.doc.querySelector('#calendar-content').textContent,/上學日及假期標記/);
    assert.equal(app.doc.querySelectorAll('#calendar-content .calendar-school-day').length,0);
    assert.deepEqual(app.errors,[]);
});

test('unmatched API completion is visibly warned on HTML, without deleting the old key',async t=>{
    const B=require('../completion-bridge.js');
    const a={date:'2026-12-12',dateISO:'2026-12-12',subject:'Chinese Language',content:'Earlier fictional text',teacher:'DEMO',apiSource:true,apiId:1,apiClassName:'DEMO-CLASS'};
    const done={},decisions={};B.setCompleted(a,'homework',true,done,decisions,10);
    const app=makeApp({local:{[preferenceKey]:'html',completedHomeworkMap:done,betterSmsCompletionDecisions119:decisions,
        betterSmsApiReference119:{className:'DEMO-CLASS',homework:[a],reminders:[]}}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'SMS'));
    assert.match(app.doc.querySelector('#sync-message').textContent,/API 勾選未能唯一對照網頁/);
    assert.equal(app.local.completedHomeworkMap[B.apiKey(a,'homework')],true);
});

test('edited same-ID API completion gives a visible warning and retains the old reference',async t=>{
    const B=require('../completion-bridge.js');
    const a={date:'2026-12-12',dateISO:'2026-12-12',subject:'Chinese Language',content:'Earlier fictional text',teacher:'DEMO',apiSource:true,apiId:1,apiClassName:'DEMO-CLASS'};
    const done={},decisions={};B.setCompleted(a,'homework',true,done,decisions,10);
    const app=makeApp({local:{[preferenceKey]:'api',completedHomeworkMap:done,betterSmsCompletionDecisions119:decisions,
        betterSmsApiReference119:{className:'DEMO-CLASS',homework:[a],reminders:[]}},session:{[tokenKey]:'FAKE_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.match(app.doc.querySelector('#sync-message').textContent,/已變更或未再回傳/);
    assert.ok(app.local.betterSmsApiReference119.homework.some(row=>row.content==='Earlier fictional text'));
    assert.equal(app.local.completedHomeworkMap[B.apiKey(a,'homework')],true);
});

test('concurrent popup windows merge different completion edits under the shared origin lock',async t=>{
    let tail=Promise.resolve();const locks={request(_name,_options,operation){const next=tail.catch(()=>{}).then(operation);tail=next.catch(()=>{});return next;}};
    const local={[preferenceKey]:'html'},a=makeApp({local,locks}),b=makeApp({local,locks});
    t.after(()=>{a.dom.window.close();b.dom.window.close();});
    await waitFor(()=>synced(a,'SMS')&&synced(b,'SMS'));
    a.doc.querySelector('#hw-list .hw-checkbox').click();
    b.doc.querySelector('#reminder-list .hw-checkbox').click();
    await waitFor(()=>local.completedHomeworkMap&&local.completedHomeworkMap[oldHw]&&local.completedHomeworkMap[oldRem]);
    assert.equal(local.completedHomeworkMap[oldHw],true);assert.equal(local.completedHomeworkMap[oldRem],true);
});

test('first-day API result displays a persistent caution and preserves unique first-day completion aliases',async t=>{
    const firstHw={...hw,id:51,handin_date:meta.from,details:'Fictional first-day work'};
    const firstRem={...rem,id:52,handin_date:meta.from,details:'Fictional first-day reminder'};
    const oldFirstHw='01/11/2026_Chinese Language_Fictional first-day work_DEMO';
    const oldFirstRem='reminder:01/11/2026_English_Fictional first-day reminder_DEMO';
    const oldRow=(row,content)=>({date:'01/11/2026',dateISO:meta.from,subject:row.subject,content,teacher:'DEMO',time:'15 分鐘'});
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'},
        completedHomeworkMap:{[oldFirstHw]:true,[oldFirstRem]:true},
        betterSmsHtmlReference119:{from:meta.from,homework:[oldRow(firstHw,firstHw.details)],reminders:[oldRow(firstRem,firstRem.details)]}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/homework.php'))return response(url,{...meta,homework:[firstHw],reminders:[firstRem]});
        }});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.recordsSchemaVersion,4,'boundary cache has its own downgrade-safe schema marker');
    assert.equal(app.local.sourceStartDate,meta.from);assert.equal(app.local.sourceEndDate119,'2027-01-01');
    assert.equal(app.doc.querySelector('#sync-message').hidden,false);
    assert.match(app.doc.querySelector('#sync-message').textContent,/API 首日資料可能不完整/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/請與 SMS 網頁核對/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/帳號是否屬同一班別/);
    assert.match(app.doc.querySelector('#hw-list').textContent,/Fictional first-day work/);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/Fictional first-day reminder/);
    assert.equal(app.doc.querySelector('#hw-list input.hw-checkbox').checked,true);
    assert.equal(app.doc.querySelector('#reminder-list input.hw-checkbox').checked,true);
    assert.equal(app.local.completedHomeworkMap[oldFirstHw],true);
    assert.equal(app.local.completedHomeworkMap[oldFirstRem],true);
    app.doc.querySelector('#tab-analysis').click();
    assert.match(app.doc.querySelector('#analysis-content').textContent,/API 首日資料可能不完整/);
    assert.deepEqual(app.errors,[]);
});

test('first-day empty API stays visibly unverified and never becomes a green confirmed zero',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from}},session:{[tokenKey]:'FAKE_TOKEN'},
        handleRequest:async url=>url.includes('/api/v1/homework.php')?response(url,{...meta,homework:[],reminders:[]}):null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.recordsSchemaVersion,4);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(app.doc.querySelector('#hw-list').textContent,/完整性未核實/);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/完整性未核實/);
    assert.equal(app.doc.querySelector('.reminder-empty-success'),null);
});

test('first-day caveat survives a refresh in flight, both-source failure and popup reopen',async t=>{
    let fail=false,release;
    const local={[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}};
    const session={[tokenKey]:'FAKE_TOKEN'};
    const handleRequest=async url=>{
        if(fail && url.includes('/api/v1/homework.php')){
            await new Promise(resolve=>{release=resolve;});return response(url,{},401);
        }
        if(fail && url.includes('/student/records.php'))return response(url,'fictional error',500);
        return null;
    };
    const app=makeApp({local,session,handleRequest});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(local.recordsSchemaVersion,4);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    fail=true;app.doc.querySelector('#refresh').click();await waitFor(()=>typeof release==='function');
    assert.match(app.doc.querySelector('#sync-status').textContent,/同步中/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    release();await waitFor(()=>app.doc.querySelector('#sync-status').classList.contains('error'));
    assert.equal(local.recordsSchemaVersion,4);assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/上次成功資料/);
    app.dom.window.close();
    const reopened=makeApp({local,session,handleRequest:async url=>{
        if(url.includes('/api/v1/homework.php'))return response(url,{},401);
        if(url.includes('/student/records.php'))return response(url,'fictional error',500);
    }});
    t.after(()=>reopened.dom.window.close());
    await waitFor(()=>reopened.doc.querySelector('#sync-status').classList.contains('error'));
    assert.equal(local.recordsSchemaVersion,4);assert.match(reopened.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(reopened.doc.querySelector('#hw-list').textContent,/Fictional reading/);
});

test('first-day caution remains visible alongside class conflict and clears after successful HTML sync',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from},
        betterSmsApiReference119:{className:'OLD_FAKE_CLASS',homework:[],reminders:[]}},session:{[tokenKey]:'FAKE_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.recordsSchemaVersion,4);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/班別與舊對照不同/);
    change(app.w,app.doc.querySelector('#sync-preference'),'html');await waitFor(()=>synced(app,'SMS'));
    assert.equal(app.local.recordsSchemaVersion,2);
    assert.doesNotMatch(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
});

test('legacy schema 3 API cache remains readable after the upgrade without a false first-day flag',async t=>{
    const cached={date:'2026-12-12',dateISO:'2026-12-12',subject:'Chinese Language',content:'Fictional cached record',teacher:'DEMO',apiSource:true,apiId:1,apiClassName:'DEMO-CLASS'};
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:'2026-12-10'},recordsSchemaVersion:3,
        homeworkList:[cached],reminderList:[],sourceStartDate:'2026-12-10',sourceEndDate119:'2027-01-01',isSynced:true,
        syncDiagnostics:{source:'api',status:'synced'}},session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/homework.php'))return response(url,{},401);
            if(url.includes('/student/records.php'))return response(url,'fictional error',500);
        }});
    t.after(()=>app.dom.window.close());await waitFor(()=>app.doc.querySelector('#sync-status').classList.contains('error'));
    assert.match(app.doc.querySelector('#hw-list').textContent,/Fictional cached record/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/完整性尚未核實/);
    assert.doesNotMatch(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.equal(app.local.recordsSchemaVersion,3);
});

test('default today equal to API first day no longer forces the SMS fallback',async t=>{
    const today='2026-12-10';
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',motionStyle:'off'}},session:{[tokenKey]:'FAKE_TOKEN'},
        handleRequest:async url=>url.includes('/api/v1/homework.php')?response(url,{...meta,from:today,homework:[hw],reminders:[rem]}):null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.sourceStartDate,today);assert.equal(app.local.recordsSchemaVersion,4);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.equal(app.calls.filter(call=>call.url.includes('/student/records.php')).length,0);
});

test('HTML failure to API first-day fallback displays both fallback and first-day warnings',async t=>{
    const app=makeApp({local:{[preferenceKey]:'html',savedState:{dateFilter:'ALL',fromDate:meta.from}},session:{[tokenKey]:'FAKE_TOKEN'},
        handleRequest:async url=>url.includes('/student/records.php')?response(url,'fictional error',500):null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.recordsSchemaVersion,4);assert.equal(app.local[preferenceKey],'html');
    assert.match(app.doc.querySelector('#sync-message').textContent,/改用 API/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
});

test('first-day API still falls back rather than bypass an unsafe legacy completion bridge',async t=>{
    const legacy='fictional-old-completion-key';
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from},
        completedHomeworkMap:{[legacy]:true}},session:{[tokenKey]:'FAKE_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'SMS'));
    assert.equal(app.local.completedHomeworkMap[legacy],true);assert.equal(app.local.recordsSchemaVersion,2);
    assert.match(app.doc.querySelector('#sync-message').textContent,/勾選/);
    assert.doesNotMatch(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
});
