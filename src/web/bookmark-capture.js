/* Build-time template. PARSERS are embedded, never downloaded on SMS. */
(function(appOrigin){
 'use strict';
 const allowed=['https://bettersms-ipad-demo.vercel.app','https://bettersms-ipad-demo-ltf306s-projects.vercel.app'];
 const smsOrigin='https://sms.twghlkss.edu.hk';
 if(!allowed.includes(appOrigin)||location.origin!==smsOrigin){alert('這個書籤只適用於指定的 SMS 學生頁；沒有讀取或傳送資料。');return;}
 const child=window.opener;
 if(!child||child.closed){alert('找不到 Better.SMS 原分頁。請從 Better.SMS 的按鈕重新開啟 SMS，再使用書籤。');return;}
 const p=Object.create(null);const module=undefined,require=undefined;
 /* BSMS_PARSERS */
 try{
  const url=new URL(location.href);let kind,data;
  if(url.pathname==='/student/records.php'&&url.searchParams.get('feature')==='homework'){
   kind='homework';const from=url.searchParams.get('date')||'';
   const out=p.BetterSMSSmsDocument.parseDocument(document,from);
   const pick=x=>({date:x.date,dateISO:x.dateISO,subject:x.subject,content:x.content,teacher:x.teacher,time:x.time});
   data={sourceStartDate:out.sourceStartDate,homeworkList:out.homeworkList.map(pick),reminderList:out.reminderList.map(pick)};
  }else if(url.pathname==='/student/exam-calendar.php'||url.pathname==='/student/detention-calendar.php'){
   kind=url.pathname==='/student/exam-calendar.php'?'quiz':'detention';
   let month=url.searchParams.get('month')||'';
   if(!month){const d=new Date();month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
   const out=p.BetterSMSCalendarParser.parseDocument(document,kind,month);
   const days=out.days.map(x=>({date:x.date,schoolDay:x.schoolDay||'',closure:x.closure||'',holiday:!!x.holiday,nonSchool:!!x.nonSchool,weekend:!!x.weekend,events:(x.events||[]).map(e=>({status:e.status,label:e.label,detail:e.detail}))}));
   if(kind==='quiz')data={kind,month,days,events:out.events.map(x=>({date:x.date,subject:x.subject,title:x.title,category:x.category,notes:x.notes,author:x.author}))};
   else data={kind,month,days,statedTotal:out.statedTotal,parsedTotal:out.parsedTotal,incomplete:out.incomplete};
  }else{alert('請從 Better.SMS 開啟指定的功課、小測或留堂頁。此頁沒有讀取或傳送資料。');return;}
  child.postMessage({type:'BSMS_REAL_CAPTURE_V1',kind,data},appOrigin);
  alert('已嘗試傳送已解析項目。請切回 Better.SMS 檢查預覽，再按確認上傳；這一步尚未寫入雲端。');
 }catch(err){alert('未能完整辨識此頁，沒有傳送資料。請核對 SMS 或重新開啟。'+String(err&&err.message?'\n'+err.message:''));}
})(__BSMS_APP_ORIGIN__);void(0);
