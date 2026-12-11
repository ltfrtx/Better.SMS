/* Selective subject filtering. No private timetable/teacher mapping is embedded.
 * The authenticated reference is held in memory; older personal maps are kept.
 */
(function attachBetterSMSSubjectFilter(root){
 'use strict';
 const CODES=['PHY','CHEM','HIST','CHIS','JAP','ECON','BAFS','BIO','TH','VA','GEOG','ICT'];
 const LABELS=Object.freeze({PHY:'Physics',CHEM:'Chemistry',HIST:'History',CHIS:'Chinese History',JAP:'Japanese',ECON:'Economics',BAFS:'BAFS',BIO:'Biology',TH:'THS／旅遊與款待',VA:'Visual Arts',GEOG:'Geography',ICT:'ICT'});
 // Subject availability only, transcribed from the supplied selection table.
 // Teacher codes and any student's individual selections are NOT included.
 const BLOCK_SUBJECTS=Object.freeze({
  x1:Object.freeze(['PHY','CHEM','HIST','CHIS','JAP','ECON']),
  x2:Object.freeze(['BAFS','BIO','CHEM','CHIS','TH','VA']),
  x3:Object.freeze(['BIO','ECON','GEOG','HIST','ICT','PHY'])
 });
 const mathGroups=Object.freeze(['Gp1','Gp2','Gp3','Gp4','Gp5','Gp6']);
 const normal=v=>String(v==null?'':v).normalize('NFKC').toUpperCase().replace(/\s+/g,' ').trim();
 const tokens=v=>new Set(normal(v).match(/\b[A-Z]{2,8}\b/g)||[]);
 const res=(visible,warning='')=>({visible,warning});
 function electiveSubject(value){
  const s=normal(value);
  if(/\b(?:CHIS|CHINESE\s+HISTORY)\b|中國歷史|中国历史|中史/.test(s))return 'CHIS';
  if(/\b(?:PHY|PHYSICS)\b|物理/.test(s))return 'PHY';
  if(/\b(?:CHEM|CHEMISTRY)\b|化學|化学/.test(s))return 'CHEM';
  if(/\b(?:HIST|HISTORY)\b|歷史|历史/.test(s))return 'HIST';
  if(/\b(?:JAP|JAPANESE)\b|日語|日语|日文/.test(s))return 'JAP';
  if(/\b(?:ECON|ECONOMICS)\b|經濟|经济/.test(s))return 'ECON';
  if(/\b(?:BAFS|BUSINESS\s*,?\s*ACCOUNTING\s+AND\s+FINANCIAL\s+STUDIES)\b|企會財|企会财|企業、?會計與財務|企业、?会计与财务/.test(s))return 'BAFS';
  if(/\b(?:BIO|BIOLOGY)\b|生物/.test(s))return 'BIO';
  if(/\b(?:TH|THS|TOURISM(?:\s+AND\s+HOSPITALITY(?:\s+STUDIES)?)?)\b|旅遊與款待|旅游与款待|旅遊|旅游|旅航|旅款/.test(s))return 'TH';
  if(/\b(?:VA|VAD|VISUAL\s+ARTS?)\b|視覺藝術|视觉艺术|視藝|视艺/.test(s))return 'VA';
  if(/\b(?:GEOG|GEOGRAPHY)\b|地理/.test(s))return 'GEOG';
  if(/\b(?:ICT|INFORMATION\s+(?:AND|&)\s+COMMUNICATION(?:S)?\s+TECHNOLOGY)\b|資訊(?:及|與)?通訊科技|资讯(?:及|与)?通讯科技|資訊科技|资讯科技|電腦|电脑/.test(s))return 'ICT';
  return null;
 }
 function isCommonSubject(v){const s=normal(v);if(electiveSubject(s)==='CHIS')return false;return /\bSTEAM\b|科學科技工程藝術數學|科学科技工程艺术数学/.test(s)||/^(?:CHINESE(?:\s+LANG(?:UAGE)?)?|CHI|中國語文|中国语文|中文|華文|华文|語文|语文)(?:\s*[-(（:]|$)/.test(s)||/\bENGLISH\b|^ENG(?:\s*[-(（:]|$)|英文|英語|英语|英國語文|英国语文/.test(s);}
 function mathNumbers(value){const s=normal(value),found=new Set();for(const m of s.matchAll(/(?:^|[^A-Z0-9])(?:M\s*([12])|MODULE\s*([12]))(?![A-Z0-9])/g))found.add(m[1]||m[2]);for(const m of s.matchAll(/(?:延伸|延伸單元|延伸单元|單元|单元)\s*([一二12])/g))found.add(m[1]==='一'?'1':m[1]==='二'?'2':m[1]);return [...found];}
 function groupMarkers(value){const s=normal(value),found=new Set();for(const m of s.matchAll(/\b(?:GP|GROUP)\s*0?([1-6])\b/g))found.add('Gp'+m[1]);const digits={'一':1,'二':2,'三':3,'四':4,'五':5,'六':6};for(const m of s.matchAll(/(?:第\s*)?([1-6一二三四五六])\s*[組组]/g))found.add('Gp'+(digits[m[1]]||m[1]));return [...found];}
 function electiveBlocks(value){const found=new Set();for(const m of normal(value).matchAll(/(?:^|[^A-Z0-9])X\s*([123])(?![A-Z0-9])/g))found.add('x'+m[1]);return [...found];}
 function moduleForMathGroup(group){if(group==='Gp1')return 'M1';if(group==='Gp2')return 'M2';if(mathGroups.includes(group))return 'NONE';return 'ALL';}
 function moduleAllowed(n,choice){return choice==='ALL'||choice==='M'+n;}
 const isObject=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
 const exactKeys=(o,ks)=>isObject(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(o,k));
 function validTeacherReference(map){
  // The server reference must match the supplied selection table exactly.
  // Reject missing, extra or malformed entries rather than treating them as fact.
  if(!exactKeys(map,['math','electives'])||!exactKeys(map.math,mathGroups)||!exactKeys(map.electives,['x1','x2','x3']))return false;
  if(!mathGroups.every(g=>typeof map.math[g]==='string'&&/^[A-Z]{2,8}$/.test(map.math[g])))return false;
  return ['x1','x2','x3'].every(b=>exactKeys(map.electives[b],BLOCK_SUBJECTS[b])&&BLOCK_SUBJECTS[b].every(c=>typeof map.electives[b][c]==='string'&&/^[A-Z]{2,8}$/.test(map.electives[b][c])));
 }
 function effectiveProfile(profile,reference){
  const old=profile.teacherMap||{math:{},electives:{x1:{},x2:{},x3:{}}},base=validTeacherReference(reference)?reference:{math:{},electives:{x1:{},x2:{},x3:{}}};
  // Per-account overrides from previous releases remain authoritative. Neither
  // the downloaded reference nor a merged copy is written to the cloud state.
  const electives={};for(const b of ['x1','x2','x3'])electives[b]={...base.electives[b],...((old.electives||{})[b]||{})};
  return {...profile,teacherMap:{math:{...base.math,...(old.math||{})},electives}};
 }
 function mapFor(profile){return profile&&profile.teacherMap&&typeof profile.teacherMap==='object'?profile.teacherMap:{math:{},electives:{}};}
 function allPairs(profile){const maps=mapFor(profile).electives||{};const out=[];for(const b of ['x1','x2','x3'])for(const [code,teacher] of Object.entries(maps[b]||{}))if(CODES.includes(code)&&/^[A-Z]{2,8}$/.test(String(teacher)))out.push({block:b,code,teacher});return out;}
 function blockAllows(profile,block,code){
  const choice=profile[block];
  // A legacy choice outside the current table is unresolved, not an exclusion.
  return !choice||choice==='ALL'||!BLOCK_SUBJECTS[block]?.includes(choice)||choice===code;
 }
 function filterMath(record,profile){
  const subject=normal(record.subject),content=normal(record.content),teachers=tokens(record.teacher),contentTokens=tokens(content),map=mapFor(profile).math||{};
  let modules=mathNumbers(subject+' '+content);const choice=moduleForMathGroup(profile.mathGroup),t1=map.Gp1,t2=map.Gp2;
  const teacherModules=[];if(t1&&teachers.has(t1))teacherModules.push('1');if(t2&&teachers.has(t2))teacherModules.push('2');
  if(!modules.length&&(/\bEXTENDED\b|延伸/.test(subject))){modules=teacherModules;if(!modules.length)return res(true,'延伸單元未能確認，請核對 SMS');}
  if(modules.length){
   if(teacherModules.length&&!teacherModules.some(x=>modules.includes(x)))return res(true,'M1／M2 標記與老師不一致；請核對 SMS');
   return res(modules.some(n=>moduleAllowed(n,choice)));
  }
  const chosen=mathGroups.includes(profile.mathGroup)?profile.mathGroup:'ALL';if(chosen==='ALL')return res(true);
  const explicit=groupMarkers(subject+' '+content),fromTeacher=mathGroups.filter(g=>map[g]&&teachers.has(map[g])),fromContent=mathGroups.filter(g=>map[g]&&contentTokens.has(map[g]));
  const candidates=new Set([...explicit,...fromTeacher,...fromContent]);if(!candidates.size)return res(true,'數學組別未能確認，請核對 SMS');
  const conflict=fromTeacher.length&&((explicit.length&&!explicit.some(g=>fromTeacher.includes(g)))||(fromContent.length&&!fromContent.some(g=>fromTeacher.includes(g))));
  if(conflict)return res(true,'數學組別或內容與老師不一致，請核對 SMS');
  if(candidates.has(chosen))return res(true);
  if(!explicit.length&&((t1&&(teachers.has(t1)||contentTokens.has(t1))&&moduleAllowed('1',choice))||(t2&&(teachers.has(t2)||contentTokens.has(t2))&&moduleAllowed('2',choice))))return res(true,'可能是 M1／M2，缺少明確組別標記，請核對 SMS');
  return res(false);
 }
 function filterElective(record,profile){
  const code=electiveSubject(record.subject),blocks=electiveBlocks((record.subject||'')+' '+(record.content||'')),teacher=tokens(record.teacher),pairs=allPairs(profile),teacherPairs=pairs.filter(p=>teacher.has(p.teacher)),matching=code?teacherPairs.filter(p=>p.code===code):[];
  const allowed=p=>blockAllows(profile,p.block,p.code),show=(a,w='')=>res(a.some(allowed),w);
  // An unrecognised subject cannot safely be excluded by guessing its teacher.
  if(!code)return res(true,'未列於選科表，請核對是否適用');
  const possible=Object.keys(BLOCK_SUBJECTS).filter(block=>BLOCK_SUBJECTS[block].includes(code)).map(block=>({block,code}));
  if(!possible.length)return res(true,'未列於選科表，請核對是否適用');
  if(blocks.some(block=>!BLOCK_SUBJECTS[block]?.includes(code)))return res(true,'X 組標記與選科表不一致，請核對 SMS');
  if(matching.some(p=>!BLOCK_SUBJECTS[p.block]?.includes(code)))return res(true,'私人老師對照與選科表不一致，請核對 SMS');
  if(matching.length){
   if(blocks.length){
    const teacherBlocks=new Set(matching.map(p=>p.block));
    if(blocks.some(b=>!teacherBlocks.has(b)))return res(true,'X 組標記與老師對照不一致，請核對 SMS');
    // A marker can distinguish the same teacher teaching this subject in more
    // than one block; honour the explicit, consistent marker.
    return show(blocks.map(block=>({block,code})),blocks.length>1?'有多個 X 組標記，請核對 SMS':'');
   }
   // A partial map cannot prove the teacher does not also teach an unmapped
   // block. Keep those blocks possible rather than treating missing entries as
   // negative evidence. A complete imported map remains fully discriminating.
   const maps=mapFor(profile).electives||{},missing=possible.filter(p=>!(maps[p.block]&&maps[p.block][code]));
   const candidates=[...new Set([...matching.map(p=>p.block),...missing.map(p=>p.block)])].map(block=>({block,code}));
   const decisions=candidates.map(allowed);if(!decisions.some(Boolean))return res(false);
   if(decisions.some(x=>!x))return res(true,missing.length?'私人老師對照未完整涵蓋此科，未能分辨 X 組；請核對 SMS':'有多個老師或組別，請核對 SMS');
   return res(true,matching.length>1?'有多個老師或組別，請核對 SMS':'');
  }
  if(teacherPairs.length)return res(true,'科目與老師不一致，無法確認組別，請核對 SMS');
  if(blocks.length)return show(blocks.map(block=>({block,code})),blocks.length>1?'有多個 X 組標記，請核對 SMS':'');
  // Use the subject-only selection table even when no teacher map has been
  // imported. If every possible block is excluded, the elective is hidden.
  // If a subject occurs in both an included and excluded block, do NOT guess
  // which teacher/group the item belongs to: retain it with a clear warning.
  const decisions=possible.map(allowed);if(!decisions.some(Boolean))return res(false);
  if(decisions.some(x=>!x))return res(true,'此科跨多個 X 組，未能分辨組別；請核對 SMS 的老師或組別');
  return res(true);
 }
 function evaluate(record,profile={}){
  if(!record||typeof record!=='object')return res(true);
  if(Array.isArray(profile.excludeSubjects)&&profile.excludeSubjects.some(x=>normal(x)===normal(record.subject)))return res(false);
  if(isCommonSubject(record.subject))return res(true);
  const subject=normal(record.subject),otherModule=/^(?:OTHER|其他)$/.test(subject)&&/^\s*[*\[(（-]*\s*(?:M\s*[12]|MODULE\s*[12])\b/.test(normal(record.content));
  if(/\b(?:MATH|MATHS|MATHEMATICS)\b|數學|数学|^M\s*[12]$/.test(subject)||otherModule)return filterMath(record,profile);
  return filterElective(record,profile);
 }
 function quizDecision(event,profile={}){
  if(isCommonSubject(event.subject))return res(true);
  const code=electiveSubject(event.subject),blocks=electiveBlocks(event.category||'');
  if(code&&blocks.length){
   if(blocks.some(block=>!BLOCK_SUBJECTS[block]?.includes(code)))return res(true,'小測 X 標記與選科表不一致，請核對 SMS');
   const creators=tokens(event.author),possibleCreators=allPairs(profile).filter(p=>p.code===code&&creators.has(p.teacher)).map(p=>p.block);
   const conflict=possibleCreators.length&&!possibleCreators.some(b=>blocks.includes(b));
   if(conflict)return res(true,'小測 X 標記與新增者代號不一致；新增者未必是授課老師，請核對 SMS');
   return res(blocks.some(b=>blockAllows(profile,b,code)),blocks.length>1?'有多個 X 組標記，請核對 SMS':'');
  }
  return evaluate({subject:event.subject,content:[event.title,event.notes,event.category].filter(Boolean).join(' '),teacher:''},profile);
 }
 // Import ONLY the structured map from a user-selected original JS file.
 // No evaluation, networking, source text, SMS pages or credentials involved.
 function importLegacyMap(source){
  if(typeof source!=='string'||source.length>200000)throw new Error('選擇的檔案太大或無效。');
  const math=source.match(/\bconst\s+MATH\s*=\s*\{([^{}]{1,3000})\}\s*;/),elect=source.match(/\bconst\s+ELECTIVES\s*=\s*\{([\s\S]{1,12000}?)\n\s*\}\s*;/);
  if(!math||!elect)throw new Error('找不到 1.10.1 對照表；沒有上傳檔案。');
  const result={math:{},electives:{x1:{},x2:{},x3:{}}};
  for(const m of math[1].matchAll(/\b(Gp[1-6])\s*:\s*['"]([A-Z]{2,8})['"]/g)){if(result.math[m[1]])throw new Error('數學對照重複。');result.math[m[1]]=m[2];}
  for(const b of elect[1].matchAll(/\b(x[123])\s*:\s*\{([^{}]{1,3000})\}/g)){
   if(Object.keys(result.electives[b[1]]).length)throw new Error('選科對照重複。');
   for(const m of b[2].matchAll(/\b([A-Z]{1,8})\s*:\s*['"]([A-Z]{2,8})['"]/g)){if(!CODES.includes(m[1])||result.electives[b[1]][m[1]])throw new Error('選科對照無法辨識。');result.electives[b[1]][m[1]]=m[2];}
  }
  if(Object.keys(result.math).length!==6||['x1','x2','x3'].some(b=>!Object.keys(result.electives[b]).length))throw new Error('對照表不完整，請選擇 1.10.1 的 subject-filter.js。');
  return result;
 }
 const api={CODES,LABELS,BLOCK_SUBJECTS,mathGroups,electiveSubject,isCommonSubject,electiveBlocks,moduleForMathGroup,groupMarkers,evaluate,quizDecision,validTeacherReference,effectiveProfile,importLegacyMap};
 root.BSMSRealSubject=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
