'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const API = require('../api-client.js');
const clone = x => JSON.parse(JSON.stringify(x));
const meta = { api_version:'1', scope:'class', mode:'read', class_name:'FAKE_CLASS', from:'2026-11-01', to:'2027-01-02', generated_at:'fake' };
const hw = { id:101, handin_date:'2026-12-03', class_name:'FAKE_CLASS', slot_number:1, subject:'Fictional Science', details:'Fictional work', estimated_completion_minutes:25, teacher_code:'TEST_TEACHER', last_updated_at:'fake' };
const rem = { ...hw, id:102, details:'Fictional reminder', estimated_completion_minutes:0 };
const q = { id:201, class_name:'FAKE_CLASS', exam_date:'2026-12-04', event_type:'Fictional type', subject:'Fictional Science', quiz_group:'Fake group', title:'Fictional test', notes:'Fictional note', teacher_code:'TEST_TEACHER', updated_at:'fake' };
function hwBody() { return {...meta,homework:[clone(hw)],reminders:[clone(rem)]}; }
function quizBody() { return {...meta,quizzes:[clone(q)]}; }
const ok = (url, body) => ({url:String(url),ok:true,status:200,json:async()=>clone(body),headers:{get:()=>null}});

test('homework conversion still excludes boundary records when the requested start is interior',()=>{
    const body=hwBody();body.homework.push({...hw,id:103,handin_date:meta.from},{...hw,id:104,handin_date:meta.to});
    const data=API.homework(body,'2026-11-02');
    assert.equal(data.homeworkList.length,1);assert.equal(data.reminderList.length,1);
    assert.equal(data.sourceStartDate,'2026-11-02');assert.equal(data.sourceEndDate,'2027-01-01');
    assert.equal(data.homeworkList[0].dateISO,'2026-12-03');assert.equal(data.homeworkList[0].time,'25 分鐘');
    assert.equal(data.homeworkList[0].apiId,101);assert.equal(data.homeworkList[0].apiSource,true);
    assert.equal(data.unverifiedFirstDay,false);
    assert.throws(()=>API.homework(body,'2026-10-31'),e=>e.code==='COVERAGE');
    assert.throws(()=>API.homework(body,'2027-01-02'),e=>e.code==='COVERAGE');
    assert.throws(()=>API.homework(body,'2027-01-03'),e=>e.code==='COVERAGE');
});

test('API first-day homework and reminders are returned but explicitly marked unverified',()=>{
    const body=hwBody();
    body.homework.push({...hw,id:103,handin_date:meta.from,details:'Fictional first-day work'},
        {...hw,id:104,handin_date:meta.to,details:'Fictional unverified tail'});
    body.reminders.push({...rem,id:105,handin_date:meta.from,details:'Fictional first-day reminder'},
        {...rem,id:106,handin_date:meta.to,details:'Fictional tail reminder'});
    const data=API.homework(body,meta.from);
    assert.equal(data.unverifiedFirstDay,true);assert.equal(data.sourceStartDate,meta.from);
    assert.equal(data.sourceEndDate,'2027-01-01');
    assert.ok(data.homeworkList.some(row=>row.dateISO===meta.from));
    assert.ok(data.reminderList.some(row=>row.dateISO===meta.from));
    assert.ok(data.homeworkList.every(row=>row.dateISO!==meta.to));
    assert.ok(data.reminderList.every(row=>row.dateISO!==meta.to));
    assert.throws(()=>API.homework({...body,has_more:true},meta.from),e=>e.code==='PAGINATION');
    assert.throws(()=>API.homework({...body,homework:[{...hw,class_name:'OTHER_CLASS'}]},meta.from),e=>e.code==='STRUCTURE');
    assert.throws(()=>API.homework({...body,to:'2026-11-02'},meta.from),e=>e.code==='COVERAGE');
});

test('empty API arrays stay empty and missing or invalid durations are not treated as zero',()=>{
    const body=hwBody();body.homework=[];body.reminders=[];
    const empty=API.homework(body,'2026-11-02');assert.deepEqual(empty.homeworkList,[]);assert.deepEqual(empty.reminderList,[]);
    const x=hwBody();x.homework[0].estimated_completion_minutes=null;x.homework[0].teacher_code=null;
    const result=API.homework(x,'2026-11-02').homeworkList[0];assert.equal(result.time,'時間未明');assert.equal(result.teacher,'無');
    x.homework[0].estimated_completion_minutes=-1;assert.throws(()=>API.homework(x,'2026-11-02'),e=>e.code==='STRUCTURE');
});

test('quiz requires an entire month inside the conservative range and does not invent group semantics',()=>{
    const data=API.quiz(quizBody(),'2026-12');assert.equal(data.events.length,1);assert.equal(data.days.length,31);
    assert.equal(data.events[0].apiGroup,'Fake group');assert.equal(data.events[0].category,'API 測驗項目（類型未核實）');
    assert.equal(data.events[0].author,'');assert.equal(data.events[0].apiSource,true);assert.equal(data.days[0].holiday,null);
    assert.match(data.notice,/未核實/);
    assert.throws(()=>API.quiz(quizBody(),'2026-11'),e=>e.code==='COVERAGE');
    assert.throws(()=>API.quiz(quizBody(),'2027-01'),e=>e.code==='COVERAGE');
});

test('malformed rows, different class, duplicate IDs, pagination and out-of-range dates fail closed',()=>{
    const cases=[
        x=>{x.homework[0].id=Number.MAX_SAFE_INTEGER+1;},
        x=>{x.homework.push({...x.homework[0]});},
        x=>{x.homework[0].class_name='OTHER_CLASS';},
        x=>{x.homework[0].handin_date='2028-01-01';},
        x=>{x.homework[0].details={bad:true};},
        x=>{x.has_more=true;},
        x=>{x.from='unknown';},
        x=>{x.homework='not an array';}
    ];
    for(const mutate of cases){const b=hwBody();mutate(b);assert.throws(()=>API.homework(b,'2026-11-02'));}
});

test('fetches only fixed school API endpoints with Bearer header, no cookies, queries or redirects',async()=>{
    const calls=[];
    const c=API.create({getToken:async()=> 'FAKE_PRIVATE_TOKEN',fetch:async(url,init)=>{calls.push({url,init});return ok(url,hwBody());}});
    await c.fetchJson('homework');
    assert.equal(calls.length,1);const {url,init}=calls[0];
    assert.equal(url,API.ORIGIN+'/api/v1/homework.php');assert.equal(new URL(url).search,'');
    assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
    assert.equal(init.headers.Authorization,'Bearer FAKE_PRIVATE_TOKEN');assert.deepEqual(Object.keys(init.headers),['Authorization']);
    await assert.rejects(c.fetchJson('detention'),e=>e.code==='STRUCTURE');assert.equal(calls.length,1);
});

test('authentication, malformed response and exceptions are sanitized without exposing token or body',async()=>{
    for (const response of [
        url=>({url,ok:false,status:401}),
        url=>({url,ok:true,status:200,json:async()=>{throw Error('FAKE_PRIVATE_TOKEN private response');}}),
        _url=>{throw Error('FAKE_PRIVATE_TOKEN private exception');},
        _url=>({url:'https://outside.invalid/FAKE_PRIVATE_TOKEN',ok:true,status:200})
    ]) {
        const c=API.create({getToken:async()=> 'FAKE_PRIVATE_TOKEN',fetch:async(url)=>response(url)});
        await assert.rejects(c.fetchJson('homework'),e=>!String(e.message).includes('FAKE_PRIVATE_TOKEN'));
    }
});

test('enforces a conservative per-minute and per-hour budget with a session-backed rate state',async()=>{
    let clock=1000000000, calls=0, saved=null;
    const store={read:async()=>saved,write:async x=>{saved=clone(x);}};
    const opts={now:()=>clock,getToken:async()=> 'fake',rateStore:store,fetch:async url=>{calls++;return ok(url,hwBody());}};
    const c=API.create(opts);
    for(let i=0;i<15;i++)await c.fetchJson('homework');
    await assert.rejects(c.fetchJson('homework'),e=>e.code==='RATE_LIMIT');assert.equal(calls,15);
    for(let block=0;block<3;block++){clock+=61000;for(let i=0;i<15;i++)await c.fetchJson('homework');}
    clock+=61000;const anotherPopup=API.create(opts);
    await assert.rejects(anotherPopup.fetchJson('homework'),e=>e.code==='RATE_LIMIT');assert.equal(calls,60);
});

test('429 sets a cooldown without retrying and the next client sees the session state',async()=>{
    let clock=1000000000,calls=0,saved=null;
    const opts={now:()=>clock,getToken:async()=> 'fake',rateStore:{read:async()=>saved,write:async x=>{saved=clone(x);}},
        fetch:async url=>{calls++;return {url,ok:false,status:429,headers:{get:()=> '90'}};}};
    await assert.rejects(API.create(opts).fetchJson('homework'),e=>e.code==='RATE_LIMIT');assert.equal(calls,1);
    clock+=61000;await assert.rejects(API.create(opts).fetchJson('homework'),e=>e.code==='RATE_LIMIT');assert.equal(calls,1);
    clock+=30000;await assert.rejects(API.create(opts).fetchJson('homework'),e=>e.code==='RATE_LIMIT');assert.equal(calls,2);
});

test('missing token and abort do not transmit an API request',async()=>{
    let calls=0;const c=API.create({getToken:async()=>'',fetch:async()=>{calls++;}});
    await assert.rejects(c.fetchJson('homework'),e=>e.code==='TOKEN');assert.equal(calls,0);
    const controller=new AbortController();controller.abort();
    await assert.rejects(c.fetchJson('homework',{signal:controller.signal}),e=>e.name==='AbortError');assert.equal(calls,0);
});

test('concurrent extension clients use an origin lock for one shared request budget',async()=>{
    let tail=Promise.resolve(),saved=null,calls=0;
    const locks={request(_name,_opts,fn){const next=tail.catch(()=>{}).then(fn);tail=next.catch(()=>{});return next;}};
    const rateStore={read:async()=>{await new Promise(r=>setTimeout(r,1));return saved;},
        write:async value=>{await new Promise(r=>setTimeout(r,1));saved=clone(value);}};
    const opts={now:()=>1000000000,getToken:async()=> 'FAKE_TOKEN',rateStore,locks,
        fetch:async url=>{calls++;return ok(url,hwBody());}};
    const clients=Array.from({length:20},()=>API.create(opts));
    const responses=await Promise.allSettled(clients.map(c=>c.fetchJson('homework')));
    assert.equal(responses.filter(r=>r.status==='fulfilled').length,15);
    assert.equal(responses.filter(r=>r.status==='rejected' && r.reason.code==='RATE_LIMIT').length,5);
    assert.equal(calls,15);assert.equal(saved.times.length,15);
});

test('Retry-After longer than one hour is not shortened',()=>{
    assert.equal(API.retryMilliseconds('7200',1000000000),7200000);
    assert.ok(API.retryMilliseconds('Fri, 13 Nov 2026 16:00:00 GMT',Date.parse('Fri, 13 Nov 2026 14:00:00 GMT'))>=7200000);
});

test('explicit numeric, textual and total-page indicators cannot be mistaken for complete data',()=>{
    for(const patch of [{has_more:1},{hasMore:'true'},{pagination:{total_pages:3,current_page:1}},
        {pagination:{next_cursor:'fictional-next'}},{pagination:'unknown'}]) {
        assert.throws(()=>API.homework({...hwBody(),...patch},'2026-11-02'),e=>e.code==='PAGINATION');
    }
    assert.doesNotThrow(()=>API.homework({...hwBody(),has_more:false,pagination:{total_pages:1,current_page:1}},'2026-11-02'));
});

test('first-day flag and excluded tail work across leap day and year boundaries',()=>{
    for(const {from,to,last} of [
        {from:'2028-02-29',to:'2028-03-03',last:'2028-03-02'},
        {from:'2026-12-31',to:'2027-01-03',last:'2027-01-02'}
    ]){
        const body={...hwBody(),from,to,homework:[{...hw,handin_date:from}],reminders:[]};
        const result=API.homework(body,from);
        assert.equal(result.unverifiedFirstDay,true);assert.equal(result.sourceStartDate,from);assert.equal(result.sourceEndDate,last);
        assert.equal(result.homeworkList[0].dateISO,from);
        assert.throws(()=>API.homework(body,to),e=>e.code==='COVERAGE');
    }
});
