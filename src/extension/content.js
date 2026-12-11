/* Runs only on the student's own opened SMS tab. Read-only requests, inert
 * local parsing. Only explicitly selected fields go to the extension worker.
 */
(() => {
 'use strict';
 const ORIGIN='https://sms.twghlkss.edu.hk';
 const paths={homework:'/student/records.php',quiz:'/student/exam-calendar.php',detention:'/student/detention-calendar.php'};
 async function capture(kind,value){
  if(location.origin!==ORIGIN||!location.pathname.startsWith('/student/')||!Object.prototype.hasOwnProperty.call(paths,kind))throw Error('請先開啟並登入 SMS 學生頁。');
  if(kind==='homework'&&!BetterSMSDateUtils.fromDateKey(value))throw Error('功課起始日期無效。');
  if(kind!=='homework'&&!BetterSMSCalendarParser.validMonth(value))throw Error('月曆月份無效。');
  const url=new URL(paths[kind],ORIGIN);
  if(kind==='homework'){url.searchParams.set('feature','homework');url.searchParams.set('date',value);}else url.searchParams.set('month',value);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  let html;
  try{
   const response=await fetch(url.href,{method:'GET',credentials:'include',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   if(!response.ok)throw Error('SMS 回應失敗；請確認已登入。');
   const final=new URL(response.url||url.href);
   if(final.origin!==ORIGIN||final.pathname!==paths[kind])throw Error('SMS 導向了其他頁面，沒有同步。');
   const len=Number(response.headers.get('content-length'));if(Number.isFinite(len)&&len>2500000)throw Error('SMS 頁面過大，沒有同步。');
   html=await response.text();if(html.length>2500000)throw Error('SMS 頁面過大，沒有同步。');
  }finally{clearTimeout(timer);}
  // Template contents remain inert/disconnected: no page scripts run and no
  // fetched document resource is attached to the live SMS page.
  const template=document.createElement('template');template.innerHTML=html;const doc=template.content;
  if(kind==='homework'){
   const out=BetterSMSSmsDocument.parseDocument(doc,value);
   const pick=x=>({date:x.date,dateISO:x.dateISO,subject:x.subject,content:x.content,teacher:x.teacher,time:x.time});
   return {sourceStartDate:out.sourceStartDate,homeworkList:out.homeworkList.map(pick),reminderList:out.reminderList.map(pick)};
  }
  const out=BetterSMSCalendarParser.parseDocument(doc,kind,value);
  const days=out.days.map(x=>({date:x.date,schoolDay:x.schoolDay||'',closure:x.closure||'',holiday:!!x.holiday,nonSchool:!!x.nonSchool,weekend:!!x.weekend,events:(x.events||[]).map(e=>({status:e.status,label:e.label,detail:e.detail}))}));
  return kind==='quiz'?{kind,month:value,days,events:out.events.map(x=>({date:x.date,subject:x.subject,title:x.title,category:x.category,notes:x.notes,author:x.author}))}:{kind,month:value,days,statedTotal:out.statedTotal,parsedTotal:out.parsedTotal,incomplete:out.incomplete};
 }
 chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  // Chrome's MV3 service worker may report origin but omit sender.url.
  // Content scripts have sender.tab; extension pages with a URL must be the
  // worker, so ordinary web pages/content scripts cannot request captures.
  if(!sender||sender.id!==chrome.runtime.id||sender.tab||sender.origin!=='chrome-extension://'+chrome.runtime.id||(sender.url&&sender.url!==chrome.runtime.getURL('background.js'))||!message||message.type!=='BSMS_REAL_FETCH_V1')return false;
  capture(message.kind,message.value).then(data=>respond({ok:true,data}),error=>respond({ok:false,error:String(error&&error.message||'SMS 讀取失敗。').slice(0,300)}));
  return true;
 });
})();
