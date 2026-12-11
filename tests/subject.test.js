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
test('elective teacher mapping takes priority and reports conflicts',()=>{
 const result=S.evaluate({subject:'Physics',content:'X1 demo',teacher:'JKL'},profile);assert.equal(result.visible,false);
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
