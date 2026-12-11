'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../src/common/subject-filter.js');
const profile={mathGroup:'Gp1',x1:'PHY',x2:'BIO',x3:'ECON',excludeSubjects:[],teacherMap:{math:{Gp1:'AAA',Gp2:'BBB',Gp3:'CCC',Gp4:'DDD',Gp5:'EEE',Gp6:'FFF'},electives:{x1:{PHY:'ABC',CHEM:'DEF'},x2:{BIO:'GHI'},x3:{PHY:'JKL',ECON:'MNO'}}}};
test('core subjects remain visible and Chinese history remains elective',()=>{
 for(const subject of ['Chinese Language','English','STEAM'])assert.equal(S.evaluate({subject,content:'',teacher:''},profile).visible,true);
 assert.equal(S.electiveSubject('Chinese History'),'CHIS');assert.equal(S.isCommonSubject('Chinese History'),false);
});
test('math groups and modules use explicit markers and local map',()=>{
 assert.equal(S.moduleForMathGroup('Gp1'),'M1');assert.equal(S.moduleForMathGroup('Gp2'),'M2');assert.equal(S.moduleForMathGroup('Gp6'),'NONE');
 assert.equal(S.evaluate({subject:'Mathematics',content:'Gp3 exercise',teacher:''},profile).visible,false);
 assert.equal(S.evaluate({subject:'Mathematics',content:'M1 exercise',teacher:''},profile).visible,true);
 assert.equal(S.evaluate({subject:'Mathematics',content:'M2 exercise',teacher:''},profile).visible,false);
 const uncertain=S.evaluate({subject:'Mathematics',content:'exercise',teacher:''},profile);assert.equal(uncertain.visible,true);assert.match(uncertain.warning,/核對/);
});
test('conflicting elective markers and teachers remain visible with warnings',()=>{
 const result=S.evaluate({subject:'Physics',content:'X1 demo',teacher:'JKL'},profile);assert.equal(result.visible,true);assert.match(result.warning,/不一致/);
 const shown=S.evaluate({subject:'Physics',content:'X3 demo',teacher:'ABC'},profile);assert.equal(shown.visible,true);assert.match(shown.warning,/不一致/);
 const mismatch=S.evaluate({subject:'Biology',content:'',teacher:'ABC'},profile);assert.equal(mismatch.visible,true);assert.match(mismatch.warning,/不一致/);
});
test('without private mapping, uncertain records are never hidden just from assumptions',()=>{
 const p={...profile,teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}};
 const unknown=S.evaluate({subject:'Physics',content:'exercise',teacher:'XYZ'},p);assert.equal(unknown.visible,true);assert.match(unknown.warning,/核對/);
 assert.equal(S.evaluate({subject:'Chemistry',content:'X1 exercise',teacher:'XYZ'},p).visible,false);
});
test('quiz added-by conflicts retain both possible groups rather than assuming teacher',()=>{
 const p={...profile,x1:'CHEM',x3:'PHY'};
 const e={subject:'Physics',title:'demo',notes:'',category:'Quiz X1',author:'Added by JKL'};
 const decision=S.quizDecision(e,p);assert.equal(decision.visible,true);assert.match(decision.warning,/新增者/);
});
test('legacy import extracts only structured fictional map without executing source',()=>{
 const text="const MATH = { Gp1:'AAA', Gp2:'BBB', Gp3:'CCC', Gp4:'DDD', Gp5:'EEE', Gp6:'FFF' };\nconst ELECTIVES = {\n x1:{ PHY:'ABC' }, x2:{ BIO:'GHI' }, x3:{ ECON:'MNO' }\n };\nglobalThis.pwned=true;";
 const m=S.importLegacyMap(text);assert.equal(m.math.Gp1,'AAA');assert.equal(m.electives.x3.ECON,'MNO');assert.equal(globalThis.pwned,undefined);
 assert.throws(()=>S.importLegacyMap('not the expected file'),/找不到/);
 assert.throws(()=>S.importLegacyMap(text.replace("Gp6:'FFF'",'')),/不完整/);
});

test('subject-only selection table filters every X choice without teacher codes',()=>{
 assert.deepEqual(S.BLOCK_SUBJECTS,{
  x1:['PHY','CHEM','HIST','CHIS','JAP','ECON'],
  x2:['BAFS','BIO','CHEM','CHIS','TH','VA'],
  x3:['BIO','ECON','GEOG','HIST','ICT','PHY']
 });
 const empty={math:{},electives:{x1:{},x2:{},x3:{}}};let cases=0;
 for(const x1 of ['ALL',...S.BLOCK_SUBJECTS.x1])for(const x2 of ['ALL',...S.BLOCK_SUBJECTS.x2])for(const x3 of ['ALL',...S.BLOCK_SUBJECTS.x3]){
  const p={mathGroup:'ALL',x1,x2,x3,teacherMap:empty};
  for(const code of S.CODES){
   const blocks=Object.keys(S.BLOCK_SUBJECTS).filter(b=>S.BLOCK_SUBJECTS[b].includes(code));
   const possible=blocks.map(b=>p[b]==='ALL'||p[b]===code);
   const got=S.evaluate({subject:S.LABELS[code],teacher:'',content:'Fictional exercise'},p);
   assert.equal(got.visible,possible.some(Boolean),`selection-case ${++cases}`);
   const ambiguous=possible.some(Boolean)&&possible.some(x=>!x);
   if(ambiguous)assert.match(got.warning,/跨多個 X 組/);
   else assert.equal(got.warning,'');
  }
 }
 assert.equal(cases,4116);
});

test('unselected subjects are filtered, unique X subjects need no teacher, and ambiguous ones stay visible',()=>{
 const p={mathGroup:'ALL',x1:'CHEM',x2:'BIO',x3:'ECON',teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}};
 assert.deepEqual(S.evaluate({subject:'Chinese History',teacher:'',content:'Fictional'},p),{visible:false,warning:''});
 const unique=S.evaluate({subject:'BAFS',teacher:'',content:'Fictional'},p);assert.equal(unique.visible,false);assert.equal(unique.warning,'');
 const chosen=S.evaluate({subject:'Biology',teacher:'',content:'Fictional'},p);assert.equal(chosen.visible,true);assert.match(chosen.warning,/跨多個 X 組/);
 const both={...p,x2:'BIO',x3:'BIO'};assert.deepEqual(S.evaluate({subject:'Biology',teacher:'',content:'Fictional'},both),{visible:true,warning:''});
 const unconfigured={...p,x2:'ALL'};assert.equal(S.evaluate({subject:'Chinese History',teacher:'',content:'Fictional'},unconfigured).visible,true);
});

test('explicit X markers classify supported subjects and conflicts fail safe',()=>{
 const p={mathGroup:'ALL',x1:'PHY',x2:'BIO',x3:'ICT',teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}};
 assert.deepEqual(S.evaluate({subject:'Physics',teacher:'',content:'X1 fictional task'},p),{visible:true,warning:''});
 assert.deepEqual(S.evaluate({subject:'Physics',teacher:'',content:'X3 fictional task'},p),{visible:false,warning:''});
 const impossible=S.evaluate({subject:'ICT',teacher:'',content:'X1 fictional task'},p);assert.equal(impossible.visible,true);assert.match(impossible.warning,/選科表不一致/);
 const q=S.quizDecision({subject:'ICT',title:'Fictional',notes:'',category:'Quiz X1',author:''},p);assert.equal(q.visible,true);assert.match(q.warning,/選科表不一致/);
});

test('old out-of-block saved selections remain unresolved rather than hiding work',()=>{
 const p={mathGroup:'ALL',x1:'ICT',x2:'BIO',x3:'ECON',teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}};
 assert.equal(S.evaluate({subject:'Japanese',teacher:'',content:'Fictional'},p).visible,true);
 assert.equal(S.quizDecision({subject:'Japanese',title:'Fictional',notes:'',category:'Quiz X1',author:''},p).visible,true);
});

test('private fictional teacher map disambiguates the same subject in different blocks',()=>{
 const p={mathGroup:'Gp5',x1:'PHY',x2:'BIO',x3:'ICT',teacherMap:{math:{Gp5:'QAA'},electives:{x1:{PHY:'QAB',JAP:'QAC'},x2:{BIO:'QAD'},x3:{PHY:'QAE',HIST:'QAC',ICT:'QAF'}}}};
 assert.equal(S.evaluate({subject:'Physics',content:'Fictional',teacher:'QAB'},p).visible,true);
 assert.equal(S.evaluate({subject:'Physics',content:'Fictional',teacher:'QAE'},p).visible,false);
 assert.equal(S.evaluate({subject:'History',content:'Fictional',teacher:'QAC'},p).visible,false);
 assert.equal(S.evaluate({subject:'Japanese',content:'Fictional',teacher:'QAC'},{...p,x1:'JAP'}).visible,true);
 assert.deepEqual(S.evaluate({subject:'Mathematics',content:'Fictional',teacher:'QAA'},p),{visible:true,warning:''});
});

test('incomplete elective maps never turn a missing entry into negative evidence',()=>{
 const p={mathGroup:'ALL',x1:'CHEM',x2:'BIO',x3:'PHY',teacherMap:{math:{},electives:{x1:{PHY:'QAA'},x2:{},x3:{}}}};
 const r={subject:'Physics',teacher:'QAA',content:'Fictional exercise'};
 const incomplete=S.evaluate(r,p);assert.equal(incomplete.visible,true);assert.match(incomplete.warning,/未完整/);
 assert.equal(S.evaluate({...r,content:'X1 fictional exercise'},p).visible,false,'consistent explicit X1 marker disambiguates');
 const complete={...p,teacherMap:{...p.teacherMap,electives:{...p.teacherMap.electives,x3:{PHY:'QBB'}}}};
 assert.equal(S.evaluate(r,complete).visible,false,'complete map identifies the unselected X1');
 const badMap={...p,teacherMap:{...p.teacherMap,electives:{...p.teacherMap.electives,x2:{PHY:'QAA'}}}};
 const invalid=S.evaluate(r,badMap);assert.equal(invalid.visible,true);assert.match(invalid.warning,/選科表不一致/);
});

test('contradictory math, unknown subjects and quiz evidence are retained for review',()=>{
 const p={...profile,mathGroup:'Gp5',x1:'CHEM',x3:'ICT'};
 for(const r of [
  {subject:'Mathematics',content:'Gp3 fictional exercise',teacher:'DDD'},
  {subject:'Mathematics',content:'M1 fictional exercise',teacher:'BBB'},
  {subject:'Physics',content:'X1 fictional exercise',teacher:'JKL'},
  {subject:'Unknown fictional subject',content:'X1 fictional exercise',teacher:'ABC'}
 ]){const result=S.evaluate(r,p);assert.equal(result.visible,true);assert.match(result.warning,/核對/);}
 const quiz=S.quizDecision({subject:'Physics',title:'Fictional',notes:'',category:'Quiz X1',author:'Added by JKL'},p);
 assert.equal(quiz.visible,true);assert.match(quiz.warning,/不一致/);
});


test('automatic reference strictly follows selection table, merges without changing old settings',()=>{
 const fake=require('./synthetic-map.cjs').map();assert.equal(S.validTeacherReference(fake),true);
 const input={mathGroup:'Gp5',x1:'PHY',x2:'TH',x3:'ICT',excludeSubjects:['fictional excluded'],teacherMap:{math:{Gp5:'QZZ'},electives:{x1:{},x2:{TH:'QZY'},x3:{}}}};
 const copy=JSON.stringify(input),combined=S.effectiveProfile(input,fake);
 assert.equal(combined.teacherMap.math.Gp5,'QZZ');assert.equal(combined.teacherMap.electives.x2.TH,'QZY');
 assert.equal(combined.teacherMap.electives.x3.PHY,fake.electives.x3.PHY);
 assert.equal(JSON.stringify(input),copy,'saved profile must not be changed or filled with reference');
 for(const bad of [null,{}, {...fake,extra:1},{...fake,math:{...fake.math,Gp1:'!!'}},{...fake,electives:{...fake.electives,x1:{...fake.electives.x1,ICT:'QZZ'}}}])assert.equal(S.validTeacherReference(bad),false);
 const fallback=S.effectiveProfile(input,null);assert.equal(fallback.teacherMap.electives.x3.PHY,undefined);assert.equal(fallback.teacherMap.math.Gp5,'QZZ');
});

test('fictional complete reference classifies all table options for all selection combinations',()=>{
 const ref=require('./synthetic-map.cjs').map();let count=0;
 for(const x1 of ['ALL',...S.BLOCK_SUBJECTS.x1])for(const x2 of ['ALL',...S.BLOCK_SUBJECTS.x2])for(const x3 of ['ALL',...S.BLOCK_SUBJECTS.x3]){
  const profile=S.effectiveProfile({mathGroup:'Gp5',x1,x2,x3,excludeSubjects:[],teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}},ref);
  for(const [block,codes] of Object.entries(S.BLOCK_SUBJECTS))for(const code of codes){
   const answer=S.evaluate({subject:S.LABELS[code],content:'Fictional task',teacher:ref.electives[block][code]},profile);
   assert.equal(answer.visible,profile[block]==='ALL'||profile[block]===code,`reference case ${++count}: ${block} ${code}`);
  }
 }
 assert.equal(count,6174);
});
