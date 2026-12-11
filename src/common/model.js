/* Better.SMS Hybrid: structured, least-privilege state and safe merge rules.
 * No SMS HTML, cookies, passwords, sessions, or attachments enter this model.
 */
(function attachBetterSMSModel(root) {
  'use strict';
  const MAX_ITEMS=1000, MAX_MONTHS=24, MAX_FLAGS=5000, MAX_BYTES=800000;
  const SOURCES=['ipad_bookmark','desktop_manual','desktop_auto'];
  const STATUSES=['scheduled','attended','absent','postponed','cancelled','exempted'];
  const idPattern=/^r-[0-9a-f]{64}$/;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const object=x=>!!x && typeof x==='object' && !Array.isArray(x);
  function fail(message){throw new Error(message);}
  function exact(o, keys){
    if(!object(o) || Object.keys(o).length!==keys.length || keys.some(k=>!own(o,k)))fail('資料格式不符，沒有同步。');
  }
  function text(v,max,required=false){
    if(typeof v!=='string' || v.length>max)fail('資料欄位太長或格式不符，沒有同步。');
    const s=v.replace(/\r/g,'').trim();
    if(required && !s)fail('資料缺少必要欄位，沒有同步。');
    return s;
  }
  function validDate(v){
    if(typeof v!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
    const [y,m,d]=v.split('-').map(Number);const dt=new Date(Date.UTC(y,m-1,d));
    return y>=1000 && y<=9999 && dt.getUTCFullYear()===y && dt.getUTCMonth()===m-1 && dt.getUTCDate()===d;
  }
  function validMonth(v){return typeof v==='string' && /^(?:1\d{3}|2\d{3})-(?:0[1-9]|1[0-2])$/.test(v);}
  function validTimestamp(v){return v===null || (typeof v==='string' && v.length<=30 && Number.isFinite(Date.parse(v)) && /Z$/.test(v));}
  function validSource(v){return v===null || SOURCES.includes(v);}
  function emptySection(){return {from:null,items:[],capturedAt:null,source:null};}
  function emptyState(){return {
    schema:1,homework:emptySection(),reminders:emptySection(),
    calendars:{quiz:{},detention:{}},completed:{},
    profile:{mathGroup:'ALL',x1:'ALL',x2:'ALL',x3:'ALL',excludeSubjects:[],teacherMap:{math:{},electives:{x1:{},x2:{},x3:{}}}}
  };}
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function validId(id){return typeof id==='string' && idPattern.test(id);}
  async function digest(kind,fields){
    if(!root.crypto || !root.crypto.subtle)fail('瀏覽器不支援安全識別，沒有同步。');
    const buf=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([kind,...fields])));
    return 'r-'+Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function homeworkItem(record,kind){
    if(!object(record) || !['homework','reminders'].includes(kind))fail('功課資料格式不符。');
    const date=text(record.date,100,true),dateISO=text(record.dateISO,10,true);
    if(!validDate(dateISO))fail('功課日期無效，沒有同步。');
    const subject=text(record.subject,200,true),content=text(record.content,8000),teacher=text(record.teacher,200),time=text(record.time,100);
    const id=await digest(kind,[dateISO,date,subject,content,teacher,time]);
    return {id,date,dateISO,subject,content,teacher,time};
  }
  async function quizItem(item,month){
    if(!object(item))fail('小測資料格式不符。');
    const date=text(item.date,10,true);
    if(!validDate(date) || date.slice(0,7)!==month)fail('小測日期不符，沒有同步。');
    const subject=text(item.subject,200,true),title=text(item.title,1000,true),category=text(item.category,200),notes=text(item.notes,8000),author=text(item.author,200);
    const id=await digest('quiz',[date,subject,title,category,notes,author]);
    return {id,date,subject,title,category,notes,author};
  }
  async function detentionItem(item,date,month){
    if(!object(item) || !validDate(date) || date.slice(0,7)!==month)fail('留堂日期不符，沒有同步。');
    const status=text(item.status,40,true),label=text(item.label,200,true),detail=text(item.detail,8000);
    if(!STATUSES.includes(status))fail('留堂狀態未能辨識，保留之前資料。');
    const id=await digest('detention',[date,status,label,detail]);
    return {id,date,status,label,detail};
  }
  function unique(items){const out=[],seen=new Set();for(const x of items){if(!seen.has(x.id)){seen.add(x.id);out.push(x);}}return out;}
  function normalizeDays(days,month){
    if(!Array.isArray(days) || days.length>50)fail('月曆日期格式不符。');
    const result=[],seen=new Set();
    for(const d of days){
      if(!object(d) || !validDate(d.date))fail('月曆日期無效。');
      if(d.date.slice(0,7)!==month)continue;
      if(seen.has(d.date))fail('月曆有重複日期。');
      seen.add(d.date);
      result.push({date:d.date,schoolDay:text(d.schoolDay||'',80),closure:text(d.closure||'',500),holiday:Boolean(d.holiday || d.nonSchool || d.weekend)});
    }
    const [y,m]=month.split('-').map(Number),expected=new Date(Date.UTC(y,m,0)).getUTCDate();
    if(result.length!==expected)fail('月曆月份不完整，保留之前資料。');
    return result.sort((a,b)=>a.date.localeCompare(b.date));
  }
  async function normalizeCapture(kind,data){
    if(!object(data))fail('未收到可辨識的資料。');
    if(kind==='homework'){
      const from=text(data.sourceStartDate,10,true);
      if(!validDate(from) || !Array.isArray(data.homeworkList) || !Array.isArray(data.reminderList) || data.homeworkList.length>MAX_ITEMS || data.reminderList.length>MAX_ITEMS)fail('功課或提醒資料不完整。');
      const homework=unique(await Promise.all(data.homeworkList.map(x=>homeworkItem(x,'homework'))));
      const reminders=unique(await Promise.all(data.reminderList.map(x=>homeworkItem(x,'reminders'))));
      return {kind,from,homework,reminders};
    }
    if(!['quiz','detention'].includes(kind) || data.kind!==kind || !validMonth(data.month))fail('月曆類別或月份不符。');
    const month=data.month,days=normalizeDays(data.days,month);
    let items=[];
    if(kind==='quiz'){
      if(!Array.isArray(data.events) || data.events.length>MAX_ITEMS)fail('小測資料不完整。');
      items=unique(await Promise.all(data.events.map(x=>quizItem(x,month))));
    }else{
      // Real non-empty detention pages have not been independently verified.
      // A mismatch or unknown structure must NEVER erase older cloud data.
      if(data.incomplete!==false || !Number.isInteger(data.statedTotal) || !Number.isInteger(data.parsedTotal) || data.statedTotal!==data.parsedTotal)fail('留堂資料可能不完整，請直接核對 SMS；沒有同步。');
      const tasks=[];
      for(const d of data.days){
        if(d.date.slice(0,7)!==month)continue;
        if(!Array.isArray(d.events))fail('留堂資料不完整。');
        for(const ev of d.events)tasks.push(detentionItem(ev,d.date,month));
      }
      if(tasks.length!==data.parsedTotal || tasks.length>MAX_ITEMS)fail('留堂數量不符，沒有同步。');
      items=unique(await Promise.all(tasks));
      if(items.length!==tasks.length)fail('留堂項目重複，請核對 SMS；沒有同步。');
    }
    return {kind,month,days,items};
  }
  function checkItem(item,kind,month){
    if(kind==='homework' || kind==='reminders'){
      exact(item,['id','date','dateISO','subject','content','teacher','time']);
      if(!validId(item.id) || !validDate(item.dateISO))fail('功課資料不符。');
      text(item.date,100,true);text(item.subject,200,true);text(item.content,8000);text(item.teacher,200);text(item.time,100);return;
    }
    if(kind==='quiz'){
      exact(item,['id','date','subject','title','category','notes','author']);
      if(!validId(item.id)||!validDate(item.date)||item.date.slice(0,7)!==month)fail('小測資料不符。');
      text(item.subject,200,true);text(item.title,1000,true);text(item.category,200);text(item.notes,8000);text(item.author,200);return;
    }
    exact(item,['id','date','status','label','detail']);
    if(!validId(item.id)||!validDate(item.date)||item.date.slice(0,7)!==month||!STATUSES.includes(item.status))fail('留堂資料不符。');
    text(item.label,200,true);text(item.detail,8000);
  }
  function checkProfile(p){
    exact(p,['mathGroup','x1','x2','x3','excludeSubjects','teacherMap']);
    if(!['ALL','Gp1','Gp2','Gp3','Gp4','Gp5','Gp6'].includes(p.mathGroup))fail('數學組別設定不符。');
    for(const key of ['x1','x2','x3'])if(typeof p[key]!=='string'||!/^(?:ALL|[A-Z]{1,8})$/.test(p[key]))fail('選科設定不符。');
    if(!Array.isArray(p.excludeSubjects)||p.excludeSubjects.length>100)fail('科目設定不符。');
    p.excludeSubjects.forEach(s=>text(s,200,true));
    exact(p.teacherMap,['math','electives']);exact(p.teacherMap.electives,['x1','x2','x3']);
    if(!object(p.teacherMap.math)||Object.keys(p.teacherMap.math).length>6)fail('數學對照設定不符。');
    for(const [group,teacher] of Object.entries(p.teacherMap.math))if(!/^Gp[1-6]$/.test(group)||typeof teacher!=='string'||!/^[A-Z]{2,8}$/.test(teacher))fail('數學對照設定不符。');
    for(const block of ['x1','x2','x3']){
      const map=p.teacherMap.electives[block];if(!object(map)||Object.keys(map).length>30)fail('選科對照設定不符。');
      for(const [subject,teacher] of Object.entries(map))if(!/^[A-Z]{1,8}$/.test(subject)||typeof teacher!=='string'||!/^[A-Z]{2,8}$/.test(teacher))fail('選科對照設定不符。');
    }
  }
  function validateState(s){
    exact(s,['schema','homework','reminders','calendars','completed','profile']);
    if(s.schema!==1)fail('雲端資料版本不符。');
    for(const kind of ['homework','reminders']){
      const section=s[kind];exact(section,['from','items','capturedAt','source']);
      if((section.from!==null&&!validDate(section.from)) || !validTimestamp(section.capturedAt)||!validSource(section.source)||!Array.isArray(section.items)||section.items.length>MAX_ITEMS)fail('功課範圍不符。');
      const ids=new Set();for(const item of section.items){checkItem(item,kind);if(ids.has(item.id))fail('重複的功課項目。');ids.add(item.id);}
    }
    exact(s.calendars,['quiz','detention']);
    for(const kind of ['quiz','detention']){
      const months=s.calendars[kind];if(!object(months)||Object.keys(months).length>MAX_MONTHS)fail('月曆數量超過上限。');
      for(const [month,snap] of Object.entries(months)){
        if(!validMonth(month))fail('月曆月份不符。');exact(snap,['days','items','capturedAt','source']);
        if(!validTimestamp(snap.capturedAt)||!validSource(snap.source)||!Array.isArray(snap.days)||!Array.isArray(snap.items)||snap.items.length>MAX_ITEMS)fail('月曆資料不符。');
        const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate();
        if(snap.days.length!==n)fail('月曆不完整。');const dates=new Set();
        for(const day of snap.days){exact(day,['date','schoolDay','closure','holiday']);if(!validDate(day.date)||day.date.slice(0,7)!==month||dates.has(day.date)||typeof day.holiday!=='boolean')fail('月曆日期不符。');dates.add(day.date);text(day.schoolDay,80);text(day.closure,500);}
        const ids=new Set();for(const item of snap.items){checkItem(item,kind,month);if(ids.has(item.id))fail('月曆項目重複。');ids.add(item.id);}
      }
    }
    if(!object(s.completed)||Object.keys(s.completed).length>MAX_FLAGS)fail('完成狀態數量不符。');
    for(const [id,v] of Object.entries(s.completed))if(!validId(id)||typeof v!=='boolean')fail('完成狀態不符。');
    checkProfile(s.profile);
    if(new TextEncoder().encode(JSON.stringify(s)).length>MAX_BYTES)fail('資料已達容量上限，請先匯出及清理。');
    return s;
  }
  function applyCapture(state,capture,source,now=new Date()){
    validateState(state);
    if(!object(capture)||!SOURCES.includes(source)||!(now instanceof Date)||!Number.isFinite(now.getTime()))fail('同步資料不符。');
    const s=clone(state),capturedAt=now.toISOString();
    if(capture.kind==='homework'){
      exact(capture,['kind','from','homework','reminders']);
      if(!validDate(capture.from))fail('起始日期不符。');
      for(const kind of ['homework','reminders']){
        if(!Array.isArray(capture[kind])||capture[kind].length>MAX_ITEMS)fail('同步項目超出上限。');
        capture[kind].forEach(item=>checkItem(item,kind));
        // A later start date must not erase previously loaded earlier records.
        const previous=s[kind],older=previous.items.filter(x=>x.dateISO<capture.from);
        previous.items=unique([...older,...capture[kind]]);
        previous.from=previous.from && previous.from<capture.from ? previous.from : capture.from;
        previous.capturedAt=capturedAt;previous.source=source;
      }
    }else if(['quiz','detention'].includes(capture.kind)){
      exact(capture,['kind','month','days','items']);
      if(!validMonth(capture.month))fail('月曆月份不符。');
      if(!own(s.calendars[capture.kind],capture.month)&&Object.keys(s.calendars[capture.kind]).length>=MAX_MONTHS)fail('月曆數量已達上限，請先清理。');
      s.calendars[capture.kind][capture.month]={days:clone(capture.days),items:clone(capture.items),capturedAt,source};
    }else fail('同步類別不符。');
    return validateState(s);
  }
  function setCompleted(state,id,value){
    validateState(state);
    if(!validId(id)||typeof value!=='boolean'||![...state.homework.items,...state.reminders.items].some(x=>x.id===id))fail('找不到要更新的項目。');
    const s=clone(state);if(value)s.completed[id]=true;else delete s.completed[id];return validateState(s);
  }
  const api={MAX_BYTES,MAX_ITEMS,MAX_MONTHS,MAX_FLAGS,emptyState,validateState,normalizeCapture,applyCapture,setCompleted,validDate,validMonth,clone};
  root.BSMSRealModel=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
