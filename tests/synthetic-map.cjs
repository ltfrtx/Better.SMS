'use strict';
// Entirely fictional teacher codes, never based on a real student or timetable.
const S=require('../src/common/subject-filter.js');
function map(){
 const math={},electives={x1:{},x2:{},x3:{}};let i=0;
 for(const g of S.mathGroups)math[g]='QM'+String.fromCharCode(65+i++);
 i=0;for(const [b,codes] of Object.entries(S.BLOCK_SUBJECTS))for(const code of codes)electives[b][code]='QE'+String.fromCharCode(65+i++);
 return {math,electives};
}
module.exports={map};
