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
    if(options.tutorialDone) w.BetterSMSTutorial={isOpen:()=>false,decisionMade:()=>true,ensureStarted:()=>{}};
    if(options.locks)Object.defineProperty(w.navigator,'locks',{value:options.locks,configurable:true});
    function area(name,store) {
        return {
            get(keys,cb){const out={};for(const key of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(store,key))out[key]=copy(store[key]);queueMicrotask(()=>cb(out));},
            set(values,cb){
                if(options.failSet && options.failSet(name, values)) {
                    queueMicrotask(()=>{if(!w.document)return;w.chrome.runtime.lastError={message:'synthetic storage failure'};if(cb)cb();w.chrome.runtime.lastError=null;});
                    return;
                }
                const changes={};for(const [key,value] of Object.entries(values)){changes[key]={oldValue:copy(store[key]),newValue:copy(value)};store[key]=copy(value);}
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

test('first-run API selection waits for saving and old homework/reminder ticks survive both source switches',async t=>{
    const fixtureDom=new JSDOM(htmlBody('2026-12-10'));
    const oldCache=require('../sms-document.js').parseDocument(fixtureDom.window.document,'2026-12-10');
    fixtureDom.window.close();
    const app=makeApp({tutorialDone:true,local:{...oldCache,recordsSchemaVersion:2,isSynced:true,
        completedHomeworkMap:{[oldHw]:true,[oldRem]:true},savedState:{dateFilter:'ALL',fromDate:'2026-12-10',motionStyle:'off'}}});
    t.after(()=>app.dom.window.close());const {doc,w,local,session}=app;
    await waitFor(()=>!doc.querySelector('#sync-setup').hidden);
    assert.equal(app.calls.length,0,'no preselection fetch');
    assert.equal(doc.querySelector('#hw-list input.hw-checkbox'),null,'cached records remain hidden');
    assert.equal(local.completedHomeworkMap[oldHw],true,'old ticks stay stored');
    doc.querySelector('input[name="sync-setup-choice"][value="api"]').click();
    doc.querySelector('#setup-api-token').value='FAKE_SESSION_TOKEN';
    doc.querySelector('#sync-setup-confirm').click();
    await waitFor(()=>synced(app,'API') && local[preferenceKey]==='api');
    assert.equal(doc.querySelector('#sync-setup').hidden,true);
    assert.equal(local[tokenKey],'FAKE_SESSION_TOKEN');assert.equal(session[tokenKey],undefined);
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
    doc.querySelector('#settings-api-token').value='FAKE_PERSISTENT_TOKEN';assert.equal(doc.querySelector('#settings-api-remember'),null);
    doc.querySelector('#save-api-token').click();await waitFor(()=>local[tokenKey]==='FAKE_PERSISTENT_TOKEN');
    await waitFor(()=>doc.querySelector('#api-token-status').textContent.includes('已儲存'));
    assert.equal(session[tokenKey],undefined);assert.equal(doc.querySelector('#settings-api-token').value,'');
    doc.querySelector('#delete-api-token').click();await waitFor(()=>local[tokenKey]===undefined&&doc.querySelector('#api-token-status').textContent.includes('尚未設定'));
    assert.equal(session[tokenKey],undefined);assert.equal(local[preferenceKey],'html');
});

test('an API empty result is not presented as a verified green zero',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'TODAY'}},session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
        if(url.includes('/api/v1/homework.php'))return response(url,{...meta,homework:[],reminders:[]});
    }});t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.match(app.doc.querySelector('#hw-list').textContent,/API 已回傳資料中沒有/);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/API 已回傳資料中沒有/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/完整性尚未核實/);
    assert.equal(app.doc.querySelector('#sync-warning-indicator').hidden,false);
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
    assert.match(app.doc.querySelector('[data-warning-group="calendar"]').textContent,/完整性、測驗類型及組別尚未核實/);
    assert.match(app.doc.querySelector('[data-warning-group="calendar"]').textContent,/上學日及假期標記/);
    assert.equal(app.doc.querySelector('#calendar-content .calendar-data-incomplete'),null);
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
    assert.match(app.doc.querySelector('#sync-message').textContent,/API 首日資料可能不完整/);
    assert.doesNotMatch(app.doc.querySelector('#analysis-content').textContent,/API 首日資料可能不完整/);
    assert.equal(app.doc.querySelector('#sync-warning-indicator').hidden,false);
    assert.deepEqual(app.errors,[]);
});

test('first-day empty API stays visibly unverified and never becomes a green confirmed zero',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from}},session:{[tokenKey]:'FAKE_TOKEN'},
        handleRequest:async url=>url.includes('/api/v1/homework.php')?response(url,{...meta,homework:[],reminders:[]}):null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    assert.equal(app.local.recordsSchemaVersion,4);
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(app.doc.querySelector('#hw-list').textContent,/API 已回傳資料中沒有/);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/API 已回傳資料中沒有/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/完整性尚未核實/);
    assert.equal(app.doc.querySelector('#sync-warning-indicator').hidden,false);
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

test('1.19.2 puts global warnings only in the header with a compact, accessible persistent indicator',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    const {doc,w}=app,host=doc.querySelector('#sync-message'),panel=doc.querySelector('#sync-details');
    assert.equal(doc.querySelectorAll('#sync-message').length,1);
    assert.equal(host.closest('.header'),doc.querySelector('.header'));
    assert.equal(host.closest('#sync-details'),panel);assert.equal(panel.hidden,true);
    assert.equal(doc.querySelector('#sync-warning-indicator').hidden,false);
    assert.match(doc.querySelector('#sync-info-button').getAttribute('aria-label'),/有 \d+ 項提示/);
    assert.match(host.textContent,/API 首日資料可能不完整/);
    assert.match(host.textContent,/其他日期的 API 完整性尚未核實/);
    assert.equal((host.textContent.match(/API 首日資料可能不完整/g)||[]).length,1);
    const trigger=doc.querySelector('#sync-info-button');
    trigger.focus();assert.equal(panel.hidden,false);
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(panel.hidden,true);
    trigger.click();assert.equal(panel.hidden,false);trigger.click();assert.equal(panel.hidden,true);
    assert.match(host.textContent,/首日資料可能不完整/);
    assert.deepEqual(app.errors,[]);
});

test('item and unknown-time warnings are grouped, text-safe, and point to the exact fictional record',async t=>{
    const tricky='<img src=x onerror=alert(1)> fictional warning task';
    const a={...hw,id:81,subject:'Mathematics',details:tricky,estimated_completion_minutes:null};
    const b={...rem,id:82,subject:'Mathematics',details:'Fictional warning reminder'};
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,mathGroup:'Gp1',motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>url.includes('/api/v1/homework.php')
            ? response(url,{...meta,homework:[a],reminders:[b]}) : null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    const {doc}=app;
    assert.match(doc.querySelector('[data-warning-group=homework]').textContent,/數學組別未能確認/);
    assert.match(doc.querySelector('[data-warning-group=reminders]').textContent,/數學組別未能確認/);
    assert.match(doc.querySelector('[data-warning-group=homework]').textContent,/<img src=x/);
    assert.equal(doc.querySelector('#sync-message img'),null);
    assert.equal(doc.querySelector('#hw-list .verify-note'),null);assert.equal(doc.querySelector('#reminder-list .verify-note'),null);
    assert.match(doc.querySelector('[data-warning-group=analysis]').textContent,/時間未能辨識/);
    doc.querySelector('[data-warning-group=analysis] button').click();
    assert.equal(doc.querySelector('#analysis-section').hidden,false);
    assert.equal(doc.activeElement.dataset.analysisWarningIndex,'0');
    assert.equal(doc.activeElement.closest('details').open,true);
    assert.equal(doc.querySelector('#analysis-content .analysis-alert'),null);
    assert.equal(doc.querySelector('#analysis-content .analysis-task-warning'),null);
    doc.querySelector('[data-warning-group=homework] button').click();
    assert.equal(doc.querySelector('#homework-section').hidden,false);
    assert.equal(doc.activeElement.classList.contains('hw-checkbox'),true);
    assert.match(doc.activeElement.closest('.hw-card').textContent,/fictional warning task/);
    doc.activeElement.click();await waitFor(()=>!doc.querySelector('[data-warning-group=analysis]'));
    assert.ok(doc.querySelector('[data-warning-group=homework]'),'subject caveat remains for the completed item');
    assert.deepEqual(app.errors,[]);
});

test('date and token validation errors coexist with sync failure and are not echoed next to the fields',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/homework.php'))return response(url,{},401);
            if(url.includes('/student/records.php'))return response(url,'fictional failure',500);
        }});t.after(()=>app.dom.window.close());
    const {doc}=app;await waitFor(()=>doc.querySelector('#sync-status').classList.contains('error'));
    doc.querySelector('#custom-date').value='';doc.querySelector('#apply-custom-date').click();
    assert.equal(doc.querySelector('#custom-date').getAttribute('aria-invalid'),'true');
    assert.match(doc.querySelector('[data-warning-group=validation-custom]').textContent,/有效的指定日期/);
    assert.equal(doc.querySelector('#sync-details').hidden,false,'explicit validation opens the central details');
    doc.querySelector('#settings-button').click();doc.querySelector('#settings-token-details').open=true;
    const input=doc.querySelector('#settings-api-token');input.value='fictional bad token';doc.querySelector('#save-api-token').click();
    await waitFor(()=>doc.querySelector('[data-warning-group=token-action]'));
    assert.equal(input.getAttribute('aria-invalid'),'true');
    assert.match(doc.querySelector('[data-warning-group=token-action]').textContent,/不要包含 Bearer/);
    assert.doesNotMatch(doc.querySelector('#api-token-status').textContent,/Bearer/);
    assert.doesNotMatch(doc.querySelector('#sync-message').textContent,/fictional bad token/);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/失敗|無法|登入/);
    assert.ok(doc.querySelector('[data-warning-group=validation-custom]'));
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'error');
    const trigger=doc.querySelector('#sync-info-button');trigger.click();trigger.click();
    assert.equal(doc.querySelector('#settings-panel').hidden,false,'opening the nav must not dismiss settings');
    input.value='FAKE_REPLACEMENT';doc.querySelector('#save-api-token').click();
    await waitFor(()=>!doc.querySelector('[data-warning-group=token-action]'));
    assert.ok(doc.querySelector('[data-warning-group=validation-custom]'),'successful token save does not clear another error');
    assert.equal(input.getAttribute('aria-invalid'),null);
    assert.deepEqual(app.errors,[]);
});

test('failed completion saves are tracked per fictional item and survive an unrelated successful save',async t=>{
    let fail=true;
    const first={...hw,id:91,details:'Fictional first checkbox'};
    const second={...hw,id:92,details:'Fictional second checkbox'};
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},failSet:(area,values)=>area==='local'&&fail&&Object.hasOwn(values,'completedHomeworkMap'),
        handleRequest:async url=>url.includes('/api/v1/homework.php') ? response(url,{...meta,homework:[first,second],reminders:[]}) : null});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));const {doc}=app;
    const firstCard=[...doc.querySelectorAll('#hw-list .hw-card')].find(n=>n.textContent.includes('Fictional first checkbox'));
    const secondCard=[...doc.querySelectorAll('#hw-list .hw-card')].find(n=>n.textContent.includes('Fictional second checkbox'));
    firstCard.querySelector('input').click();secondCard.querySelector('input').click();
    await waitFor(()=>doc.querySelector('[data-warning-group=completion-save]')?.querySelectorAll('li').length===2);
    assert.match(doc.querySelector('[data-warning-group=completion-save]').textContent,/Fictional first checkbox/);
    assert.match(doc.querySelector('[data-warning-group=completion-save]').textContent,/Fictional second checkbox/);
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'error');
    await new Promise(resolve=>setTimeout(resolve,25));fail=false;
    const card=[...doc.querySelectorAll('#hw-list .hw-card')].find(n=>n.textContent.includes('Fictional first checkbox'));
    card.querySelector('input').click();
    await waitFor(()=>doc.querySelector('[data-warning-group=completion-save]')?.querySelectorAll('li').length===1);
    assert.match(doc.querySelector('[data-warning-group=completion-save]').textContent,/Fictional second checkbox/);
    assert.doesNotMatch(doc.querySelector('[data-warning-group=completion-save]').textContent,/Fictional first checkbox/);
    assert.deepEqual(app.errors,[]);
});

test('cached completion or class notice stays with first-day cache through errors and reopening, but not a different cache',async t=>{
    let fail=false;
    const local={[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'},
        betterSmsApiReference119:{className:'ANOTHER-FICTIONAL-CLASS',homework:[],reminders:[]}};
    const session={[tokenKey]:'FAKE_TOKEN'};
    const handler=async url=>{
        if(fail&&url.includes('/api/v1/homework.php'))return response(url,{},401);
        if(fail&&url.includes('/student/records.php'))return response(url,'fictional failure',500);
    };
    const app=makeApp({local,session,handleRequest:handler});t.after(()=>app.dom.window.close());
    await waitFor(()=>synced(app,'API'));assert.match(app.doc.querySelector('#sync-message').textContent,/班別與舊對照不同/);
    assert.equal(local.betterSmsCacheSafetyNotice1192.schema,4);
    fail=true;app.doc.querySelector('#refresh').click();await waitFor(()=>app.doc.querySelector('#sync-status').classList.contains('error'));
    assert.match(app.doc.querySelector('#sync-message').textContent,/首日資料可能不完整/);
    assert.match(app.doc.querySelector('#sync-message').textContent,/班別與舊對照不同/);
    // Chrome storage may return identical objects with keys in a different
    // order than when the cache was first created. This is not a new cache.
    const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?
        Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
    local.homeworkList=sorted(local.homeworkList);local.reminderList=sorted(local.reminderList);
    const reopened=makeApp({local,session,handleRequest:handler});t.after(()=>reopened.dom.window.close());
    await waitFor(()=>reopened.doc.querySelector('#sync-status').classList.contains('error'));
    assert.match(reopened.doc.querySelector('#sync-message').textContent,/班別與舊對照不同/);
    // Mimic an older version replacing the records but leaving our extra key.
    local.homeworkList=[{date:'2026-12-12',dateISO:'2026-12-12',subject:'English',content:'Different fictional cache',teacher:'DEMO'}];
    const changed=makeApp({local,session,handleRequest:handler});t.after(()=>changed.dom.window.close());
    await waitFor(()=>changed.doc.querySelector('#sync-status').classList.contains('error'));
    assert.doesNotMatch(changed.doc.querySelector('#sync-message').textContent,/班別與舊對照不同/);
    assert.match(changed.doc.querySelector('#sync-message').textContent,/帳號是否屬同一班別/);
});

test('quiz item and source warnings are central; fallback labels the actual SMS source',async t=>{
    let failQuiz=false;
    const unlisted={...quiz,id:111,subject:'Imaginary Subject',title:'Fictional unlisted quiz'};
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/quizzes.php'))return failQuiz ? response(url,{},401) : response(url,{...meta,quizzes:[unlisted]});
            if(url.includes('/student/exam-calendar.php'))return response(url,calendarFixtures.quiz(new URL(url).searchParams.get('month'),{events:[]}));
        }});t.after(()=>app.dom.window.close());const {doc}=app;await waitFor(()=>synced(app,'API'));
    doc.querySelector('#tab-calendar').click();await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('SMS'));
    doc.querySelector('#calendar-quiz').click();await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('API'));
    const group=doc.querySelector('[data-warning-group=calendar]');
    assert.match(group.textContent,/完整性、測驗類型及組別尚未核實/);
    assert.match(group.textContent,/Fictional unlisted quiz/);assert.match(group.textContent,/未列於選科表/);
    assert.equal(doc.querySelector('#calendar-content .calendar-data-incomplete'),null);
    assert.equal(doc.querySelector('#calendar-content .verify-note'),null);
    doc.querySelector('#tab-homework').click();doc.querySelector('[data-warning-group=calendar] button').click();
    assert.equal(doc.querySelector('#calendar-section').hidden,false);
    assert.equal(doc.activeElement.classList.contains('calendar-detail-link'),true);
    const dialog=doc.querySelector('#calendar-dialog');dialog.showModal=function(){this.setAttribute('open','');};dialog.close=function(){this.removeAttribute('open');};
    doc.activeElement.click();assert.equal(dialog.open,true);
    assert.doesNotMatch(doc.querySelector('#calendar-dialog-body').textContent,/未列於選科表/);
    doc.querySelector('#calendar-dialog-body .sync-warning-action').click();
    assert.equal(dialog.open,false);assert.equal(doc.querySelector('#sync-details').hidden,false);
    failQuiz=true;doc.querySelector('#calendar-refresh').click();
    await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('備援'));
    assert.match(doc.querySelector('#calendar-status').textContent,/SMS 網頁/);
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/已改用 SMS 網頁/);
    assert.deepEqual(app.errors,[]);
});

test('retry keeps the last sync error and cache source until replacement succeeds',async t=>{
    let mode='ok',release;
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/homework.php') && mode==='fail')return response(url,{},401);
            if(url.includes('/student/records.php') && mode==='fail')return response(url,'fictional failure',500);
            if(url.includes('/api/v1/homework.php') && mode==='pending'){
                await new Promise(resolve=>{release=resolve;});return response(url,{...meta,homework:[hw],reminders:[rem]});
            }
        }});t.after(()=>{if(release)release();app.dom.window.close();});
    const {doc}=app;await waitFor(()=>synced(app,'API'));
    mode='fail';doc.querySelector('#refresh').click();await waitFor(()=>doc.querySelector('#sync-status').classList.contains('error'));
    const text=doc.querySelector('[data-warning-group=sync]').textContent;
    assert.match(text,/失敗|無法|登入/);assert.match(text,/首日資料可能不完整/);
    assert.match(doc.querySelector('#sync-detail-status').textContent,/上次成功的 API 資料/);
    mode='pending';doc.querySelector('#refresh').click();await waitFor(()=>typeof release==='function');
    assert.match(doc.querySelector('#sync-status').textContent,/同步中/);
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'error');
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/上次同步未成功/);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/首日資料可能不完整/);
    assert.match(doc.querySelector('#sync-detail-status').textContent,/上次成功的 API 資料/);
    mode='ok';release();release=null;await waitFor(()=>synced(app,'API'));
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'warning');
    assert.doesNotMatch(doc.querySelector('[data-warning-group=sync]').textContent,/上次同步未成功/);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/首日資料可能不完整/);
    assert.deepEqual(app.errors,[]);
});

test('cached backup notice remains visible during a subsequent retry',async t=>{
    let pending=false,release;
    const app=makeApp({local:{[preferenceKey]:'html',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/student/records.php')){
                if(pending)await new Promise(resolve=>{release=resolve;});
                return response(url,'fictional failure',500);
            }
        }});t.after(()=>{if(release)release();app.dom.window.close();});
    const {doc}=app;await waitFor(()=>synced(app,'API'));
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/已改用 API/);
    pending=true;doc.querySelector('#refresh').click();await waitFor(()=>typeof release==='function');
    assert.match(doc.querySelector('#sync-status').textContent,/同步中/);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/已改用 API/);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/首日資料可能不完整/);
    pending=false;release();release=null;await waitFor(()=>synced(app,'API'));
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/已改用 API/);
});

test('successful SMS without item warnings hides the warning indicator',async t=>{
    const app=makeApp({local:{[preferenceKey]:'html',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'SMS'));
    const {doc}=app;assert.equal(doc.querySelector('#sync-warning-indicator').hidden,true);
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'none');
    assert.match(doc.querySelector('#sync-info-button').getAttribute('aria-label'),/目前沒有警告/);
    assert.equal(doc.querySelector('#sync-message').hidden,true);
});

test('calendar retry retains its previous backup warning until a new source succeeds',async t=>{
    let quizMode='fail',release;
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},handleRequest:async url=>{
            if(url.includes('/api/v1/quizzes.php')){
                if(quizMode==='fail')return response(url,{},401);
                if(quizMode==='pending')await new Promise(resolve=>{release=resolve;});
                return response(url,{...meta,quizzes:[quiz]});
            }
        }});t.after(()=>{if(release)release();app.dom.window.close();});const {doc}=app;
    await waitFor(()=>synced(app,'API'));doc.querySelector('#tab-calendar').click();
    await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('SMS'));
    doc.querySelector('#calendar-quiz').click();await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('備援'));
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/已改用 SMS 網頁/);
    quizMode='pending';doc.querySelector('#calendar-refresh').click();await waitFor(()=>typeof release==='function');
    assert.match(doc.querySelector('#calendar-status').textContent,/正在重新載入/);
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/已改用 SMS 網頁/);
    quizMode='ok';release();release=null;await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('API'));
    assert.doesNotMatch(doc.querySelector('[data-warning-group=calendar]').textContent,/已改用 SMS 網頁/);
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/完整性/);
    assert.deepEqual(app.errors,[]);
});

test('changing source invalidates inactive calendar warnings and the old calendar view',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'}});t.after(()=>app.dom.window.close());const {doc,w}=app;
    await waitFor(()=>synced(app,'API'));doc.querySelector('#tab-calendar').click();
    await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('SMS'));
    doc.querySelector('#calendar-quiz').click();await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('API'));
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/完整性/);
    doc.querySelector('#tab-homework').click();change(w,doc.querySelector('#sync-preference'),'html');
    await waitFor(()=>synced(app,'SMS')&&app.local[preferenceKey]==='html');
    assert.equal(doc.querySelector('[data-warning-group=calendar]'),null);
    assert.equal(doc.querySelector('#calendar-content').children.length,0);
    doc.querySelector('#tab-calendar').click();await waitFor(()=>doc.querySelector('#calendar-status').textContent.includes('SMS') &&
        !doc.querySelector('#calendar-refresh').disabled && doc.querySelector('#calendar-content .calendar-grid'));
    assert.doesNotMatch(doc.querySelector('[data-warning-group=calendar]')?.textContent || '',/API 測驗類型/);
    assert.deepEqual(app.errors,[]);
});

test('motion playback failure is central and intentional low performance mode clears it',async t=>{
    const app=makeApp({local:{[preferenceKey]:'html',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'slide'}}});
    t.after(()=>app.dom.window.close());const {doc}=app;await waitFor(()=>synced(app,'SMS'));
    app.w.BetterSMSMotion.play=()=>({played:false,reason:'unsupported'});
    doc.querySelector('#motion-preview-button').click();
    assert.match(doc.querySelector('[data-warning-group=motion]').textContent,/未能播放預覽/);
    assert.equal(doc.querySelector('#motion-status').textContent,'預覽未播放。');
    doc.querySelector('#low-performance').click();
    assert.equal(doc.querySelector('[data-warning-group=motion]'),null);
    assert.match(doc.querySelector('#motion-status').textContent,/低性能模式/);
    doc.querySelector('#motion-preview-button').click();
    assert.equal(doc.querySelector('[data-warning-group=motion]'),null);
    assert.deepEqual(app.errors,[]);
});

test('tutorial save failure joins the warning center and successful retry clears only its own warning',async t=>{
    let fail=true;
    const app=makeApp({local:{[preferenceKey]:'api',betterSmsTutorialV1:'done',savedState:{dateFilter:'ALL',fromDate:meta.from,motionStyle:'off'}},
        session:{[tokenKey]:'FAKE_TOKEN'},failSet:(area,values)=>area==='local'&&fail&&Object.hasOwn(values,'betterSmsTutorialV1')});
    t.after(()=>app.dom.window.close());const {doc,w}=app;await waitFor(()=>synced(app,'API'));
    w.requestAnimationFrame=fn=>setTimeout(fn,0);
    w.chrome.runtime.sendMessage=(_msg,cb)=>queueMicrotask(()=>cb(fail?{ok:false}:{ok:true}));
    w.eval(fs.readFileSync(path.join(root,'tutorial.js'),'utf8'));
    doc.querySelector('#tutorial-replay').click();assert.equal(doc.querySelector('#tutorial-layer').hidden,false);
    doc.querySelector('#tutorial-skip').click();await waitFor(()=>doc.querySelector('[data-warning-group=tutorial]'));
    assert.match(doc.querySelector('[data-warning-group=tutorial]').textContent,/未能記住教程選擇/);
    assert.equal(doc.querySelector('#tutorial-notice').hidden,true);
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/首日資料可能不完整/);
    fail=false;doc.querySelector('#tutorial-replay').click();doc.querySelector('#tutorial-skip').click();
    await waitFor(()=>!doc.querySelector('[data-warning-group=tutorial]'));
    assert.match(doc.querySelector('[data-warning-group=sync]').textContent,/首日資料可能不完整/);
    assert.deepEqual(app.errors,[]);
});

test('an existing session-only key is not silently persisted on upgrade; saving replaces it persistently',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api'},session:{[tokenKey]:'FAKE_LEGACY_SESSION'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    await waitFor(()=>app.doc.querySelector('#api-token-status').textContent.includes('重新開啟'));
    assert.equal(app.local[tokenKey],undefined);assert.equal(app.session[tokenKey],'FAKE_LEGACY_SESSION');
    app.doc.querySelector('#settings-api-token').value='FAKE_NEW_PERSISTENT';app.doc.querySelector('#save-api-token').click();
    await waitFor(()=>app.local[tokenKey]==='FAKE_NEW_PERSISTENT'&&app.session[tokenKey]===undefined);
    app.doc.querySelector('#delete-api-token').click();await waitFor(()=>app.local[tokenKey]===undefined);
    assert.equal(app.session[tokenKey],undefined);
});

test('glass sync source reflects the persisted option and selection dispatches the original change',async t=>{
    const app=makeApp({local:{[preferenceKey]:'api'},session:{[tokenKey]:'FAKE_PICKER_TOKEN'}});
    t.after(()=>app.dom.window.close());await waitFor(()=>synced(app,'API'));
    const {doc,w}=app,select=doc.querySelector('#sync-preference'),trigger=doc.querySelector('#sync-preference-glass-trigger');
    assert.equal(select.hidden,true);assert.match(trigger.textContent,/API 優先/);
    assert.deepEqual([...select.options].map(o=>o.value),['html','api']);
    let changes=0;select.addEventListener('change',()=>changes++);
    // jsdom does not compute geometry; provide only the synthetic picker bounds.
    trigger.getClientRects=()=>[{x:5,y:5,width:200,height:38}];
    trigger.click();assert.equal(doc.querySelector('#better-sms-subject-picker').dataset.picker,'sync');
    doc.querySelector('#better-sms-subject-options [data-index="0"]').click();
    await waitFor(()=>app.local[preferenceKey]==='html');assert.equal(changes,1);assert.equal(select.value,'html');
    assert.match(trigger.textContent,/SMS 網頁優先/);assert.equal(doc.activeElement,trigger);
});
