'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../sync-service.js');
const B = require('../completion-bridge.js');
const meta={api_version:'1',scope:'class',mode:'read',class_name:'FAKE_CLASS',from:'2026-11-01',to:'2027-01-02'};
const r={id:11,handin_date:'2026-12-03',class_name:'FAKE_CLASS',slot_number:1,subject:'Fictional Science',details:'Fictional work',estimated_completion_minutes:20,teacher_code:'TEST_TEACHER'};
const q={id:21,class_name:'FAKE_CLASS',exam_date:'2026-12-04',event_type:'quiz',subject:'Fictional Science',quiz_group:'FAKE',title:'Fictional quiz',notes:'',teacher_code:'TEST_TEACHER'};
const hw=()=>({...meta,homework:[{...r}],reminders:[]});
const quiz=()=>({...meta,quizzes:[{...q}]});
const htmlRow=()=>({date:'03/12/2026',dateISO:'2026-12-03',subject:'Fictional Science',content:'Fictional work',teacher:'TEST_TEACHER',time:'20 分鐘'});
const html=()=>({sourceStartDate:'2026-11-02',homeworkList:[htmlRow()],reminderList:[]});
const htmlCalendar=(kind,month)=>({kind,month,days:[],events:[]});
function fixture(options={}) {
    const calls=[];let pref=options.preference||'api';let state=options.state||{};
    const apiClient={async fetchJson(kind){calls.push('api:'+kind);if(options.apiError)throw options.apiError;return kind==='homework'?hw():quiz();}};
    const s=S.create({apiClient,getPreference:()=>pref,getState:()=>state,
        fetchHtmlRecords:async(from)=>{calls.push('html:homework');if(options.htmlError)throw options.htmlError;const data=html();data.sourceStartDate=from;return {source:'html',data};},
        fetchHtmlCalendar:async(kind,month)=>{calls.push('html:'+kind);if(options.htmlError)throw options.htmlError;return {source:'html',data:htmlCalendar(kind,month)};}});
    return {s,calls,setPreference:x=>pref=x,setState:x=>state=x};
}

test('API priority uses only the preferred source on success and preserves an old completion alias',async()=>{
    const h=htmlRow(),old=B.legacyKey(h,'homework');
    const app=fixture({state:{htmlReference:{from:'2026-11-02',homework:[h],reminders:[]},completed:{[old]:true},decisions:{}}});
    const result=await app.s.records('2026-11-02');assert.deepEqual(app.calls,['api:homework']);
    assert.equal(result.source,'api');assert.equal(result.fallback,false);
    assert.equal(B.isCompleted(result.data.homeworkList[0],'homework',{[old]:true},{}),true);
});

test('HTML priority does not call API when HTML is successful',async()=>{
    const app=fixture({preference:'html'});const result=await app.s.records('2026-11-02');
    assert.deepEqual(app.calls,['html:homework']);assert.equal(result.source,'html');assert.equal(result.fallback,false);
});

test('both preferred methods fall back in the selected order',async()=>{
    const a=fixture({apiError:Object.assign(Error('token hidden'),{code:'TOKEN'})});
    const x=await a.s.records('2026-11-02');assert.deepEqual(a.calls,['api:homework','html:homework']);
    assert.equal(x.fallback,true);assert.equal(x.source,'html');
    const b=fixture({preference:'html',htmlError:Error('FAKE_PRIVATE_ERROR')});
    const y=await b.s.records('2026-11-02');assert.deepEqual(b.calls,['html:homework','api:homework']);
    assert.equal(y.fallback,true);assert.equal(y.source,'api');assert.ok(!y.fallbackReason.includes('FAKE_PRIVATE_ERROR'));
});

test('completed legacy records that cannot be uniquely matched trigger HTML rather than losing ticks',async()=>{
    const h=htmlRow(),old=B.legacyKey(h,'homework');
    const app=fixture({state:{htmlReference:{from:'2026-11-02',homework:[{...h,content:'Changed legacy'}],reminders:[]},
        completed:{[B.legacyKey({...h,content:'Changed legacy'},'homework')]:true},decisions:{}}});
    const result=await app.s.records('2026-11-02');assert.deepEqual(app.calls,['api:homework','html:homework']);
    assert.equal(result.source,'html');assert.equal(result.fallback,true);assert.match(result.fallbackReason,/勾選/);
    assert.equal(old.includes('Fictional work'),true);
});

test('old completed state without sufficient HTML reference fails safely and uses HTML',async()=>{
    const app=fixture({state:{completed:{'legacy-key':true},decisions:{}}});
    const result=await app.s.records('2026-11-02');assert.equal(result.source,'html');assert.match(result.fallbackReason,/勾選/);
});

test('existing API-only completion links back to a later unique HTML record',async()=>{
    const a={date:'2026-12-03',dateISO:'2026-12-03',subject:r.subject,content:r.details,teacher:r.teacher_code,time:'20 分鐘',apiSource:true,apiId:r.id,apiClassName:meta.class_name};
    const completed={},decisions={};B.setCompleted(a,'homework',true,completed,decisions,100);
    const app=fixture({preference:'html',state:{apiReference:{className:meta.class_name,homework:[a],reminders:[]},completed,decisions}});
    const result=await app.s.records('2026-11-02');
    assert.equal(B.isCompleted(result.data.homeworkList[0],'homework',completed,decisions),true);
});

test('the API first day can be used but keeps its explicit unverified flag',async()=>{
    const app=fixture();const result=await app.s.records(meta.from);
    assert.equal(result.source,'api');assert.equal(result.fallback,false);assert.equal(result.data.unverifiedFirstDay,true);
    assert.deepEqual(app.calls,['api:homework']);assert.match(result.notice,/帳號/);
});

test('HTML failure can still use the unverified API first day as a fallback',async()=>{
    const app=fixture({preference:'html',htmlError:Error('FAKE_HTML_ERROR')});
    const result=await app.s.records(meta.from);
    assert.deepEqual(app.calls,['html:homework','api:homework']);
    assert.equal(result.source,'api');assert.equal(result.fallback,true);assert.equal(result.data.unverifiedFirstDay,true);
});

test('dates before the API first day and at the API tail still fall back',async()=>{
    for(const start of ['2026-10-31','2027-01-02','2027-01-03']){
        const app=fixture();const result=await app.s.records(start);
        assert.equal(result.source,'html');assert.equal(result.fallback,true);assert.match(result.fallbackReason,/起始日期/);
    }
});

test('first-day access never bypasses completion safety or selected-end coverage',async()=>{
    const completed=fixture({state:{completed:{'fictional-legacy-key':true},decisions:{}}});
    const first=await completed.s.records(meta.from);
    assert.equal(first.source,'html');assert.match(first.fallbackReason,/勾選/);
    const tail=fixture();const second=await tail.s.records(meta.from,undefined,meta.to);
    assert.equal(second.source,'html');assert.match(second.fallbackReason,/完整範圍/);
});

test('quiz follows priority but detention never contacts the API',async()=>{
    const app=fixture();const x=await app.s.calendar('quiz','2026-12');
    assert.equal(x.source,'api');assert.deepEqual(app.calls,['api:quiz']);
    const d=await app.s.calendar('detention','2026-12');assert.equal(d.source,'html');
    assert.deepEqual(app.calls,['api:quiz','html:detention']);
});

test('quiz month outside API coverage falls back to HTML; both-source failure does not leak errors',async()=>{
    const app=fixture();const x=await app.s.calendar('quiz','2026-11');
    assert.equal(x.source,'html');assert.equal(x.fallback,true);assert.deepEqual(app.calls,['api:quiz','html:quiz']);
    const bad=fixture({apiError:Object.assign(Error('fake'),{code:'TOKEN'}),htmlError:Error('FAKE_PRIVATE_BODY')});
    await assert.rejects(bad.s.records('2026-11-02'),e=>e.code==='BOTH_FAILED'&&!e.message.includes('FAKE_PRIVATE_BODY'));
});

test('aborted primary request never triggers fallback',async()=>{
    const error=Object.assign(Error('stop'),{name:'AbortError'});const app=fixture({apiError:error});
    await assert.rejects(app.s.records('2026-11-02'),e=>e.name==='AbortError');assert.deepEqual(app.calls,['api:homework']);
});

test('selected end beyond API coverage reaches the service and falls back to HTML',async()=>{
    const app=fixture();
    const result=await app.s.records('2026-12-01',undefined,'2027-01-05');
    assert.deepEqual(app.calls,['api:homework','html:homework']);
    assert.equal(result.source,'html');assert.match(result.fallbackReason,/完整範圍/);
});

test('a relevant old tick missing from the HTML reference forces a visible fallback',async()=>{
    const missing=htmlRow(),key=B.legacyKey(missing,'homework');
    const app=fixture({state:{htmlReference:{from:'2026-11-02',homework:[],reminders:[]},completed:{[key]:true},decisions:{}}});
    const result=await app.s.records('2026-11-02');
    assert.equal(result.source,'html');assert.match(result.fallbackReason,/舊勾選/);
});

test('HTML warns about an API completion that could not be matched rather than silently dropping it',async()=>{
    const a={date:'2026-12-03',dateISO:'2026-12-03',subject:r.subject,content:'Different API content',teacher:r.teacher_code,
        apiSource:true,apiId:r.id,apiClassName:meta.class_name};
    const completed={},decisions={};B.setCompleted(a,'homework',true,completed,decisions,10);
    const app=fixture({preference:'html',state:{apiReference:{className:meta.class_name,homework:[a],reminders:[]},completed,decisions}});
    const result=await app.s.records('2026-11-02');
    assert.match(result.notice,/API 勾選未能唯一對照/);
    assert.equal(completed[B.apiKey(a,'homework')],true);
});

test('same-ID changed content retains the old completed reference and surfaces a warning',async()=>{
    const old={date:'2026-12-03',dateISO:'2026-12-03',subject:r.subject,content:'Former content',teacher:r.teacher_code,
        apiSource:true,apiId:r.id,apiClassName:meta.class_name};
    const completed={},decisions={}; B.setCompleted(old,'homework',true,completed,decisions,10);
    const app=fixture({state:{apiReference:{className:meta.class_name,homework:[old],reminders:[]},completed,decisions}});
    const result=await app.s.records('2026-11-02');
    assert.equal(result.source,'api');assert.match(result.notice,/已變更或未再回傳/);
    assert.equal(result.apiReference.homework.length,2);
    assert.ok(result.apiReference.homework.some(row=>row.content==='Former content'));
    assert.equal(completed[B.apiKey(old,'homework')],true);
});

test('a changed API class does not reuse prior HTML aliases on this or the next sync',async()=>{
    const h=htmlRow(), a={date:'2026-12-03',dateISO:'2026-12-03',subject:r.subject,content:r.details,teacher:r.teacher_code,
        apiSource:true,apiId:r.id,apiClassName:'PREVIOUS_CLASS'};
    const app=fixture({state:{htmlReference:{from:'2026-11-02',homework:[h],reminders:[]},
        apiReference:{className:'PREVIOUS_CLASS',homework:[a],reminders:[]},completed:{},decisions:{}}});
    const first=await app.s.records('2026-11-02');
    assert.equal(first.source,'api');assert.match(first.notice,/班別/);
    assert.equal(first.htmlReference.assumedApiClassName,'PREVIOUS_CLASS');
    assert.equal(first.data.homeworkList[0].completionAliases119.length,1);
    app.setState({htmlReference:first.htmlReference,apiReference:first.apiReference,completed:{},decisions:{}});
    const second=await app.s.records('2026-11-02');
    assert.equal(second.source,'api');assert.match(second.notice,/班別/);
    assert.equal(second.data.homeworkList[0].completionAliases119.length,1);
    app.setPreference('html');
    const third=await app.s.records('2026-11-02');assert.match(third.notice,/跨班別/);
});

test('class-change fallback with old ticks does not create cross-class aliases',async()=>{
    const h=htmlRow(), old=B.legacyKey(h,'homework'), a={date:'2026-12-03',dateISO:'2026-12-03',subject:r.subject,content:r.details,teacher:r.teacher_code,
        apiSource:true,apiId:r.id,apiClassName:'PREVIOUS_CLASS'};
    const app=fixture({state:{htmlReference:{from:'2026-11-02',homework:[h],reminders:[]},
        apiReference:{className:'PREVIOUS_CLASS',homework:[a],reminders:[]},completed:{[old]:true},decisions:{}}});
    const result=await app.s.records('2026-11-02');
    assert.equal(result.source,'html');assert.match(result.fallbackReason,/班別/);assert.match(result.notice,/跨班別/);
    assert.deepEqual(result.data.homeworkList[0].completionAliases119,[old]);
});
