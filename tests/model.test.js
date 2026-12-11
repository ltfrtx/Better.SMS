'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
const M=require('../src/common/model.js');
const rec=(iso,content,extra={})=>({date:iso,dateISO:iso,subject:'Fictional Science',content,teacher:'FAKE',time:'20 minutes',...extra});
const hwr=(from='2026-12-01',homeworkList=[rec('2026-12-03','demo work')],reminderList=[rec('2026-12-04','demo reminder')])=>({sourceStartDate:from,homeworkList,reminderList,diagnostics:{html:'DO NOT UPLOAD'}});
const days=(month='2026-12')=>Array.from({length:new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate()},(_,i)=>({date:month+'-'+String(i+1).padStart(2,'0'),schoolDay:'Day '+(i%6+1),closure:'',weekend:false,events:[]}));
const quiz=()=>({kind:'quiz',month:'2026-12',days:days(),events:[{date:'2026-12-03',subject:'Fictional Science',title:'Demo quiz',category:'Quiz',notes:'Practice',author:'FAKE'}]});
const detention=()=>{const d=days();d[3].events.push({status:'scheduled',label:'Demo detention',detail:'Fictional detail'});return {kind:'detention',month:'2026-12',days:d,statedTotal:1,parsedTotal:1,incomplete:false};};

test('empty state validates and rejects extra or credential-shaped fields',()=>{
 const s=M.emptyState();assert.equal(M.validateState(s),s);
 assert.throws(()=>M.validateState({...s,cookie:'not allowed'}));
 assert.throws(()=>M.validateState({...s,homework:{...s.homework,html:'not allowed'}}));
 assert.throws(()=>M.validateState({...s,completed:{'__proto__':true,'bad-id':true}}));
});

test('homework and reminders normalize to exact allowed fields and distinct stable IDs',async()=>{
 const raw=hwr('2026-12-01',[rec('2026-12-03','demo',{html:'<private>',cookie:'secret'})],[rec('2026-12-03','demo')]);
 const cap=await M.normalizeCapture('homework',raw),a=cap.homework[0],b=cap.reminders[0];
 assert.deepEqual(Object.keys(a),['id','date','dateISO','subject','content','teacher','time']);
 assert.notEqual(a.id,b.id);assert.equal(a.id,(await M.normalizeCapture('homework',raw)).homework[0].id);
 assert.doesNotMatch(JSON.stringify(cap),/<private>|cookie|diagnostics|html/);
 assert.equal(M.applyCapture(M.emptyState(),cap,'ipad_bookmark',new Date('2026-12-01T00:00:00Z')).homework.items.length,1);
});

test('same or overlapping imports preserve earlier coverage, replace current range, and preserve marks',async()=>{
 let s=M.emptyState();const t=new Date('2026-12-01T00:00:00Z');
 s=M.applyCapture(s,await M.normalizeCapture('homework',hwr('2026-12-01',[rec('2026-12-02','early'),rec('2026-12-08','old')],[])),'ipad_bookmark',t);
 const oldId=s.homework.items[0].id;s=M.setCompleted(s,oldId,true);
 s=M.applyCapture(s,await M.normalizeCapture('homework',hwr('2026-12-05',[rec('2026-12-08','changed')],[])),'desktop_manual',t);
 assert.deepEqual(s.homework.items.map(x=>x.content),['early','changed']);
 assert.equal(s.homework.from,'2026-12-01');assert.equal(s.completed[oldId],true);
});

test('invalid dates, missing sections and oversized content fail without mutation',async()=>{
 const before=M.emptyState(),snapshot=JSON.stringify(before);
 await assert.rejects(M.normalizeCapture('homework',hwr('2026-02-30')),/日期|完整/);
 await assert.rejects(M.normalizeCapture('homework',hwr('2026-12-01',[rec('bad','x')],[])),/日期/);
 await assert.rejects(M.normalizeCapture('homework',hwr('2026-12-01',[rec('2026-12-03','x'.repeat(8001))],[])),/太長/);
 await assert.rejects(M.normalizeCapture('homework',{sourceStartDate:'2026-12-01',homeworkList:[]}),/完整/);
 assert.equal(JSON.stringify(before),snapshot);
});

test('quiz month snapshot accepts a complete fictional grid and rejects missing days or wrong month',async()=>{
 const c=await M.normalizeCapture('quiz',quiz());assert.equal(c.days.length,31);assert.equal(c.items.length,1);
 let s=M.applyCapture(M.emptyState(),c,'desktop_manual');assert.equal(s.calendars.quiz['2026-12'].items[0].title,'Demo quiz');
 const broken=quiz();broken.days.pop();await assert.rejects(M.normalizeCapture('quiz',broken),/不完整/);
 const wrong=quiz();wrong.events[0].date='2027-01-01';await assert.rejects(M.normalizeCapture('quiz',wrong),/日期/);
});

test('detention mismatch or unknown status fails closed, never erasing previous data',async()=>{
 const c=await M.normalizeCapture('detention',detention()),s=M.applyCapture(M.emptyState(),c,'desktop_auto');
 assert.equal(s.calendars.detention['2026-12'].items.length,1);
 const bad=detention();bad.incomplete=true;await assert.rejects(M.normalizeCapture('detention',bad),/不完整/);
 const mismatch=detention();mismatch.statedTotal=2;await assert.rejects(M.normalizeCapture('detention',mismatch),/不完整/);
 const unknown=detention();unknown.days[3].events[0].status='unknown';await assert.rejects(M.normalizeCapture('detention',unknown),/未能辨識/);
 assert.equal(s.calendars.detention['2026-12'].items.length,1);
});

test('completion applies only to existing record and leaves the input unchanged',async()=>{
 const cap=await M.normalizeCapture('homework',hwr()),s=M.applyCapture(M.emptyState(),cap,'ipad_bookmark');
 const id=s.homework.items[0].id,t=M.setCompleted(s,id,true);assert.equal(t.completed[id],true);assert.equal(s.completed[id],undefined);
 assert.throws(()=>M.setCompleted(s,'r-'+'0'.repeat(64),true),/找不到/);
 assert.throws(()=>M.setCompleted(s,id,'true'),/找不到/);
});

test('rejects unexpected nested fields and oversized or malformed profile maps',async()=>{
 const c=await M.normalizeCapture('quiz',quiz());let s=M.applyCapture(M.emptyState(),c,'ipad_bookmark');
 s.calendars.quiz['2026-12'].items[0].rawHtml='not allowed';assert.throws(()=>M.validateState(s),/格式/);
 s=M.emptyState();s.profile.teacherMap.math.Gp1='BAD COOKIE VALUE';assert.throws(()=>M.validateState(s),/對照/);
 s=M.emptyState();s.profile.excludeSubjects=Array(101).fill('fiction');assert.throws(()=>M.validateState(s),/科目/);
});

test('duplicate or missing detention days and duplicate event identities are rejected',async()=>{
 const bad=detention();bad.days[1].date=bad.days[0].date;await assert.rejects(M.normalizeCapture('detention',bad),/重複/);
 const dupe=detention();dupe.days[3].events.push({...dupe.days[3].events[0]});dupe.statedTotal=2;dupe.parsedTotal=2;
 await assert.rejects(M.normalizeCapture('detention',dupe),/重複/);
});

test('invalid sources and impossible months fail before commit',async()=>{
 const c=await M.normalizeCapture('homework',hwr());assert.throws(()=>M.applyCapture(M.emptyState(),c,'unknown'),/不符/);
 const q=quiz();q.month='2026-13';await assert.rejects(M.normalizeCapture('quiz',q),/月份/);
});
