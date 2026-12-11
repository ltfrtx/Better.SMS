/* Better.SMS Hybrid UI shared by the web app and the independent extension. */
(() => {
 'use strict';
 const M=globalThis.BSMSRealModel,C=globalThis.BSMSRealCloud,S=globalThis.BSMSRealSubject,D=globalThis.BetterSMSDateUtils,A=globalThis.BetterSMSAnalysisUI;
 const desktop=location.protocol==='chrome-extension:';
 const allowedOrigins=['https://bettersms-ipad-demo.vercel.app','https://bettersms-ipad-demo-ltf306s-projects.vercel.app'];
 const SMS='https://sms.twghlkss.edu.hk',sessionKey='bettersms_real_session_v1';
 const $=id=>document.getElementById(id), own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 if(!M||!C||!S||!D||!A)return;
 if(desktop)document.documentElement.classList.add('extension');
 const sessionStore={async get(){try{const x=sessionStorage.getItem(sessionKey);return x?JSON.parse(x):null;}catch(_){return null;}},async set(x){sessionStorage.setItem(sessionKey,JSON.stringify(x));},async remove(){try{sessionStorage.removeItem(sessionKey);}catch(_){}}};
 const sessions=C.sessionManager(sessionStore);
 function err(code){return new C.ErrorCode(code);}
 async function send(type,props={}){
  let r;try{r=await chrome.runtime.sendMessage({type,...props});}catch(_){throw err('SERVER');}
  if(!r||r.ok!==true)throw err(r&&r.code||'SERVER');return r;
 }
 const api=desktop?{
  status:async()=>send('STATUS'),login:async(email,password)=>send('LOGIN',{email,password}),logout:async()=>send('LOGOUT'),
  read:async()=> (await send('READ')).result,subjectReference:async()=> (await send('SUBJECT_REFERENCE')).result,commit:async(expected,state)=>(await send('COMMIT',{expected,state})).result,
  sync:async(from,month)=>send('SYNC_NOW',{from,month}),auto:async(enabled)=>send('AUTO_SET',{enabled}),openSms:async()=>send('OPEN_SMS'),clearLocal:async()=>{}
 }:{
  status:async()=>({signedIn:!!(await sessions.peek())}),
  login:async(email,password)=>{const s=await C.login(email,password);try{await sessions.save(s);}catch(e){try{await C.logout(s);}catch(_){}throw err('SERVER');}},
  logout:async()=>{const old=await sessions.peek();await sessions.clear();try{await C.logout(old);return {};}catch(_){return {warning:'NETWORK'};}},
  read:async()=>C.read(await sessions.getValid()),subjectReference:async()=>C.readSubjectReference(await sessions.getValid()),commit:async(expected,state)=>C.commit(await sessions.getValid(),expected,state),clearLocal:async()=>sessions.clear()
 };
 const explanations={NETWORK:'未能連接雲端，沒有確認這次操作成功。請檢查網絡後再試。',LOGIN_FAILED:'未能登入，請檢查 Better.SMS 雲端帳號及密碼；不要輸入 SMS 密碼。',SESSION_EXPIRED:'雲端登入已過期，請重新登入。',SESSION_CHANGED:'登入狀態已改變，請再試。',RATE_LIMIT:'服務暫時限制請求，請稍後再試。',BAD_STATE:'雲端或擷取的資料格式不符；沒有套用。',BAD_INPUT:'輸入資料不正確。',CONFLICT:'另一部裝置剛更新了雲端。沒有覆蓋；請重新檢查最新資料後再操作。',NO_TAB:'請先開啟並登入一個 SMS 學生頁，重新載入後再試。',MULTIPLE_TABS:'找到多個 SMS 學生頁；請只保留一個，避免混淆帳號。',NO_CAPTURE:'未能完整辨識任何類別；雲端沒有更新，請核對 SMS。',SERVER:'服務暫時未能完成，請稍後再試。'};
 function explain(e){return explanations[e&&e.code]||'未能完成，請檢查資料後再試。';}
 function note(id,text,kind=''){const n=$(id);n.textContent=text;n.classList.toggle('error',kind==='error');n.classList.toggle('success',kind==='success');}
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
 let signed=false,current=null,busy=false,active='homework',calKind='quiz',calMonth='',captureRequest=null,preview=null,pendingEvent=null;
 let profileDirty=false,profileRevision=0,lastStatus='',referenceMap=null,referenceStatus='loading';
 const today=()=>D.toDateKey(new Date());
 const stateButtons=['open-homework','open-quiz','open-detention','desktop-sync','save-profile','export-data','clear-data','delete-month'];
 function setBusy(v){
  busy=v;document.querySelectorAll('[data-busy-disable]').forEach(n=>{n.disabled=v||(stateButtons.includes(n.id)&&!current);});
  document.querySelectorAll('.record-card input[type=checkbox]').forEach(n=>{n.disabled=v;});
  if(!v&&pendingEvent){const e=pendingEvent;pendingEvent=null;queueMicrotask(()=>void receiveCapture(e));}
 }
 function signedUI(value){signed=value;$('login-card').hidden=value;$('signed-in').hidden=!value;}
 function removePrivateUI(){for(const id of ['homework-list','reminders-list','analysis-content','calendar-content','preview-items'])$(id).replaceChildren();$('capture-preview').hidden=true;for(const id of ['global-status','capture-status','desktop-status','profile-status','profile-choice-status','profile-map-summary','subject-filter-summary'])$(id).textContent='';$('password').value='';$('show-all-subjects').checked=false;profileDirty=false;referenceMap=null;referenceStatus='loading';preview=null;captureRequest=null;pendingEvent=null;}
 async function handleError(e,node='global-status'){
  if(e&&e.code==='SESSION_EXPIRED'){await api.clearLocal();signedUI(false);current=null;removePrivateUI();note('login-status',explain(e),'error');}
  else note(node,explain(e),'error');
 }
 function formatTime(value){if(!value)return '—';try{return new Date(value).toLocaleString('zh-HK',{dateStyle:'medium',timeStyle:'short'});}catch(_){return value;}}
 function choose(n,value){
  // Keep previous settings that the older, unrestricted dropdown allowed.
  // Never silently turn a saved selection into ALL during an unrelated save.
  n.querySelectorAll('option[data-legacy-choice]').forEach(x=>x.remove());
  if(!Array.from(n.options).some(x=>x.value===value)&&n.id.startsWith('profile-x')&&value!=='ALL'){
   const legacy=new Option((S.LABELS[value]||value)+'（舊設定，請核對此 X 組）',value);legacy.dataset.legacyChoice='true';n.add(legacy);
  }
  n.value=Array.from(n.options).some(x=>x.value===value)?value:'ALL';
 }
 function mapSummary(personal){
  const count=Object.keys(personal.math).length+Object.values(personal.electives).reduce((n,m)=>n+Object.keys(m).length,0);
  const state=referenceStatus==='ready'?'已自動載入私人老師對照，不需匯入檔案。':referenceStatus==='loading'?'正在載入私人老師對照。':'私人老師對照未能載入；請按「重新讀取雲端」重試，部分項目可能無法分組。';
  $('profile-map-summary').textContent=state+(count?' 已保留原有個人對照，並優先使用。':'');
 }
 function populateProfile(){
  if(!current||profileDirty)return;
  const p=current.state.profile;choose($('profile-math'),p.mathGroup);for(const k of ['x1','x2','x3'])choose($('profile-'+k),p[k]);
  const invalid=['x1','x2','x3'].filter(b=>p[b]!=='ALL'&&!S.BLOCK_SUBJECTS[b].includes(p[b]));
  $('profile-choice-status').textContent=invalid.length?invalid.map(b=>b.toUpperCase()).join('／')+' 有舊設定不在現有選科表，已保留，請自行核對。':'';
  profileRevision=current.revision;mapSummary(p.teacherMap);
 }
 function setCurrent(value){
  if(!value||!Number.isSafeInteger(value.revision)||value.revision<0)throw err('BAD_STATE');
  try{M.validateState(value.state);}catch(_){throw err('BAD_STATE');}
  current=value;render();setBusy(busy);
 }
 async function readCurrent(){
  // The reference is independent of per-account homework state and is never
  // persisted in it. A failure cannot discard or prevent reading the state.
  const pending=api.subjectReference().then(map=>({map}),()=>({map:null}));
  const result=await api.read(),ref=await pending;
  referenceMap=ref.map;referenceStatus=ref.map?'ready':'error';
  setCurrent(result);return result;
 }
 function filterProfile(){return S.effectiveProfile(current.state.profile,referenceMap);}
 async function conflictRefresh(e,node){
  if(e&&e.code==='CONFLICT'){
   try{await readCurrent();}catch(readError){await handleError(readError,node);return;}
   note(node,explain(e),'error');
  }else await handleError(e,node);
 }
 function classifiedRecords(list){
  const filter=$('date-filter').value,date=$('custom-date').value,p=filterProfile();
  return list.filter(item=>D.matchesDateFilter(item,filter,new Date(),date)).map(item=>({item,decision:S.evaluate(item,p)})).sort((a,b)=>a.item.dateISO.localeCompare(b.item.dateISO));
 }
 function card(record,kind){
  const {item,decision}=record,done=current.state.completed[item.id]===true;
  const box=el('article','record-card'+(done?' is-done':'')),top=el('div','record-top'),label=el('label'),check=el('input');check.type='checkbox';check.checked=done;check.disabled=busy;check.setAttribute('aria-label','標記'+(kind==='homework'?'功課':'提醒')+'完成：'+item.subject+' '+item.date);
  label.append(check,el('strong','',item.subject));top.append(label,el('span','record-date',item.date));box.append(top,el('p','record-content',item.content||'（沒有內容）'));
  if(!decision.visible||decision.warning){const warning=[!decision.visible?'按選科原本隱藏（核對模式）':'',decision.warning].filter(Boolean).join('；');box.append(el('p','verify-note','⚠ '+warning));}
  const meta=el('div','record-meta');meta.append(el('span','record-time','時間：'+(item.time||'未指定時間')),el('span','record-teacher','老師：'+(item.teacher||'無')));box.append(meta);
  check.addEventListener('change',async()=>{
   if(busy||!current)return;const expected=current.revision;let next;
   try{next=M.setCompleted(current.state,item.id,check.checked);}catch(e){check.checked=done;note('global-status','項目已改變，請重新讀取雲端。','error');return;}
   setBusy(true);try{const result=await api.commit(expected,next);setCurrent(result);note('global-status','完成狀態已同步。','success');}catch(e){await conflictRefresh(e,'global-status');render();}finally{setBusy(false);}
  });return box;
 }
 function list(id,records,kind){
  const target=$(id);target.replaceChildren();const available=!!current.state[kind].capturedAt;
  if(!available){target.append(el('div','empty','尚未成功同步'+(kind==='homework'?'功課':'提醒')+'。請登入 SMS 並從上方同步。'));return;}
  if(!records.length){target.append(el('div','empty','目前已載入範圍內，沒有符合條件的'+(kind==='homework'?'功課':'提醒')+'。'));return;}
  for(const r of records)target.append(card(r,kind));
 }
 function coverage(){
  const dateFilter=$('date-filter').value,range=D.getFilterRange(dateFilter,new Date(),$('custom-date').value),from=current.state.homework.from;
  let text='';if(dateFilter==='CUSTOM'&&!$('custom-date').value)text='請選擇指定日期。';
  else if(from&&range&&range.start&&D.toDateKey(range.start)<from)text='目前快取由 '+from+' 起，未涵蓋所選較早日期；請調整同步起始日期再同步。';
  else if(from)text='目前保留由 '+from+' 起載入的資料；若 SMS 頁面有變動，請重新同步。';
  $('coverage-note').hidden=!text;$('coverage-note').textContent=text;
 }
 function renderRecords(){
  const allHw=classifiedRecords(current.state.homework.items),allRem=classifiedRecords(current.state.reminders.items),review=$('show-all-subjects').checked;
  const hidden=[...allHw,...allRem].filter(x=>!x.decision.visible).length;
  const hw=allHw.filter(x=>review||x.decision.visible),rem=allRem.filter(x=>review||x.decision.visible);
  const p=current.state.profile,choice=k=>p[k]==='ALL'?'未選':(S.LABELS[p[k]]||p[k]),unresolved=[...hw,...rem].filter(x=>x.decision.warning).length;
  const selected='目前已儲存：Math '+(p.mathGroup==='ALL'?'未選':p.mathGroup.replace('Gp','Group '))+' · X1 '+choice('x1')+' · X2 '+choice('x2')+' · X3 '+choice('x3')+'。';
  $('subject-filter-summary').textContent=(review?'核對模式：顯示全部；原本會隱藏 '+hidden+' 項。':'按選科隱藏 '+hidden+' 項；可勾選「顯示全部」核對。')+selected+(profileDirty?' 修改尚未儲存。':'')+(unresolved?' '+unresolved+' 項資料不足或有衝突，已保留並標記。':'')+(referenceStatus==='error'?' 老師對照未能載入，請按「重新讀取雲端」重試。':'');
  $('homework-count').textContent=String(hw.length);$('reminder-count').textContent=String(rem.length);
  list('homework-list',hw,'homework');list('reminders-list',rem,'reminders');coverage();
  const pending=hw.filter(x=>current.state.completed[x.item.id]!==true).map(x=>({...x.item,analysisWarning:!x.decision.visible?'按選科原本隱藏（核對模式）':x.decision.warning}));
  A.render($('analysis-content'),pending,{filterLabel:$('date-filter').selectedOptions[0].textContent+(review?' · 全部科目核對模式':''),dataAvailable:!!current.state.homework.capturedAt,syncMessage:''});
 }
 function moveMonth(month,step){const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+step,1));const out=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');return M.validMonth(out)?out:month;}
 function renderCalendar(){
  $('calendar-month').value=calMonth;for(const kind of ['quiz','detention'])$('calendar-'+kind).classList.toggle('selected',calKind===kind);
  const snap=current.state.calendars[calKind][calMonth],target=$('calendar-content');target.replaceChildren();
  $('calendar-notice').textContent=calKind==='detention'?'留堂有紀錄的解析尚未以真實非空頁驗證，請以 SMS 原頁為準；無法確認完整時不會覆蓋舊資料。':'小測按選科及月份顯示；新增者未必是授課老師，未能確定的項目會保留。';
  if(!snap){target.append(el('div','empty','尚未同步這個月份；請在上方同步區選擇月份後讀取 SMS。'));return;}
  let events=snap.items.map(item=>({item,decision:calKind==='quiz'?S.quizDecision(item,filterProfile()):{visible:true,warning:''}})).filter(x=>x.decision.visible);
  events.sort((a,b)=>a.item.date.localeCompare(b.item.date));
  const grid=el('div','calendar-grid');grid.setAttribute('role','table');grid.setAttribute('aria-label',calMonth+' '+(calKind==='quiz'?'小測':'留堂')+'月曆');
  for(const d of ['日','一','二','三','四','五','六'])grid.append(el('div','calendar-weekday',d));
  const [y,m]=calMonth.split('-').map(Number),first=new Date(Date.UTC(y,m-1,1)).getUTCDay(),daysInMonth=new Date(Date.UTC(y,m,0)).getUTCDate(),total=Math.ceil((first+daysInMonth)/7)*7;
  const days=new Map(snap.days.map(x=>[x.date,x]));
  for(let i=0;i<total;i++){
   const d=new Date(Date.UTC(y,m-1,1-first+i)),key=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0'),day=days.get(key),cell=el('div','calendar-day'+(key.slice(0,7)!==calMonth?' outside':'')+(key===today()?' today':'')+(day&&day.holiday?' holiday':''));
   cell.setAttribute('role','cell');cell.setAttribute('aria-label',key);cell.append(el('span','calendar-number',d.getUTCDate()));
   if(day&&day.schoolDay)cell.append(el('span','calendar-school',day.schoolDay));if(day&&day.closure)cell.append(el('span','calendar-school',day.closure));
   for(const e of events.filter(x=>x.item.date===key))cell.append(el('span','calendar-event'+(calKind==='detention'?' detention':''),calKind==='quiz'?e.item.subject+' · '+e.item.title:e.item.label));
   grid.append(cell);
  }
  target.append(grid,el('p','micro','上次同步：'+formatTime(snap.capturedAt)+' · '+events.length+' 項符合目前篩選。'));
  const agenda=el('div','agenda');agenda.append(el('h4','',calKind==='quiz'?'本月小測':'本月留堂'));
  if(!events.length)agenda.append(el('p','empty','已同步的此月份內，沒有符合條件的項目。請以 SMS 為準。'));
  for(const {item,decision} of events){
   const row=el('article','agenda-item');row.append(el('small','',item.date+(calKind==='quiz'&&item.category?' · '+item.category:'')),el('h4','',calKind==='quiz'?item.subject+' · '+item.title:item.label));
   if(calKind==='quiz'&&item.notes)row.append(el('p','',item.notes));if(calKind==='quiz'&&item.author)row.append(el('small','',item.author));
   if(calKind==='detention'&&item.detail)row.append(el('p','',item.detail));if(decision.warning)row.append(el('p','verify-note','⚠ '+decision.warning));agenda.append(row);
  }
  target.append(agenda);
 }
 function render(){
  if(!current)return;
  $('cloud-summary').textContent=current.revision===0?'已登入；雲端尚未有真實同步資料。':'已讀取雲端 · 更新於 '+formatTime(current.updatedAt);
  $('revision-label').textContent=current.revision?'版本 '+current.revision:'';
  populateProfile();renderRecords();renderCalendar();
  for(const view of ['homework','reminders','analysis','calendar'])$(view+'-view').hidden=active!==view;
  $('list-tools').hidden=active==='calendar';$('coverage-note').hidden=active==='calendar'||!$('coverage-note').textContent;
  document.querySelectorAll('.tab').forEach(b=>{const selected=b.dataset.tab===active;b.classList.toggle('active',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 }
 function markProfileDirty(){if(!profileDirty){profileDirty=true;profileRevision=current?current.revision:0;}note('profile-status','設定尚未儲存；目前仍按已儲存設定篩選。');if(current)renderRecords();}
 function options(){
  const math=$('profile-math');math.append(new Option('全部組別（未設定）','ALL'));for(let n=1;n<=6;n++)math.append(new Option('Group '+n,'Gp'+n));
  for(const b of ['x1','x2','x3']){const node=$('profile-'+b);node.append(new Option('全部科目（未設定）','ALL'));for(const code of S.BLOCK_SUBJECTS[b])node.append(new Option(S.LABELS[code],code));}
 }
 options();$('from-date').value=today();calMonth=today().slice(0,7);$('sync-month').value=calMonth;$('calendar-month').value=calMonth;
 $('desktop-sync-description').hidden=!desktop;$('desktop-sync-controls').hidden=!desktop;$('web-sync-description').hidden=desktop;$('web-sync-controls').hidden=desktop;
 if(!desktop){
  if(allowedOrigins.includes(location.origin)&&typeof globalThis.BSMS_BOOKMARK_TEMPLATE==='string'){
   const body=globalThis.BSMS_BOOKMARK_TEMPLATE.replace('__BSMS_APP_ORIGIN__',JSON.stringify(location.origin));$('bookmark-code').value='javascript:'+encodeURIComponent(body);
  }else note('bookmark-status','請使用已批准的 Better.SMS 正式網址開啟；此預覽不支援正式書籤。','error');
 }
 $('copy-bookmark').addEventListener('click',async()=>{
  const f=$('bookmark-code');if(!f.value)return;try{await navigator.clipboard.writeText(f.value);note('bookmark-status','已複製；請在 Safari 編輯書籤並貼到網址欄。','success');}catch(_){f.focus();f.select();note('bookmark-status','請長按已選取的書籤網址並複製。');}
 });
 $('login-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const email=$('email').value.trim(),password=$('password').value;$('password').value='';setBusy(true);
  try{await api.login(email,password);signedUI(true);try{await readCurrent();note('global-status','已登入。請先核對資料，再操作。','success');}catch(x){await handleError(x,'global-status');}}
  catch(x){await handleError(x,'login-status');}finally{setBusy(false);}
 });
 $('logout-button').addEventListener('click',async()=>{
  if(busy)return;setBusy(true);signedUI(false);current=null;removePrivateUI();
  try{const result=await api.logout();note('login-status',result.warning?'已清除本裝置登入；網絡未確認伺服器端登出。':'已登出此裝置；其他裝置不會被主動登出。',result.warning?'error':'success');}
  catch(_){note('login-status','本機畫面已清除；未能確認伺服器端登出。','error');}finally{setBusy(false);}
 });
 $('read-button').addEventListener('click',async()=>{if(busy)return;setBusy(true);try{await readCurrent();note('global-status','已重新讀取雲端。','success');}catch(e){await handleError(e);}finally{setBusy(false);}});
 for(const k of ['math','x1','x2','x3'])$('profile-'+k).addEventListener('change',markProfileDirty);
 $('reset-profile').addEventListener('click',()=>{profileDirty=false;populateProfile();note('profile-status','已放棄未儲存修改。');});
 $('save-profile').addEventListener('click',async()=>{
  if(busy||!current)return;if(!profileDirty){note('profile-status','目前沒有未儲存修改。');return;}
  if(profileRevision!==current.revision){note('profile-status','雲端版本已改變。請按「放棄未儲存修改」並重新選擇，避免覆蓋其他裝置設定。','error');return;}
  const next=M.clone(current.state);next.profile={...next.profile,mathGroup:$('profile-math').value,x1:$('profile-x1').value,x2:$('profile-x2').value,x3:$('profile-x3').value};
  setBusy(true);try{M.validateState(next);const r=await api.commit(current.revision,next);profileDirty=false;setCurrent(r);note('profile-status','選科設定已同步。','success');$('profile-details').open=false;note('global-status','選科設定已同步並套用。','success');}catch(e){await conflictRefresh(e,'profile-status');}finally{setBusy(false);}
 });
 document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{active=b.dataset.tab;render();}));
 $('date-filter').addEventListener('change',()=>{$('custom-date-label').hidden=$('date-filter').value!=='CUSTOM';if(current)renderRecords();});
 $('custom-date').addEventListener('change',()=>{if(current)renderRecords();});
 $('show-all-subjects').addEventListener('change',()=>{if(current)renderRecords();});
 for(const kind of ['quiz','detention'])$('calendar-'+kind).addEventListener('click',()=>{calKind=kind;if(current)renderCalendar();});
 function setMonth(value){if(!M.validMonth(value)){note('global-status','請選擇有效月份。','error');return;}calMonth=value;$('calendar-month').value=value;$('sync-month').value=value;if(current)renderCalendar();}
 $('month-prev').addEventListener('click',()=>setMonth(moveMonth(calMonth,-1)));$('month-next').addEventListener('click',()=>setMonth(moveMonth(calMonth,1)));
 $('calendar-month').addEventListener('change',e=>setMonth(e.target.value));$('sync-month').addEventListener('change',e=>setMonth(e.target.value));
 $('delete-month').addEventListener('click',async()=>{
  if(busy||!current||!own(current.state.calendars[calKind],calMonth))return;
  if(!confirm('清除雲端這個月份的'+(calKind==='quiz'?'小測':'留堂')+'快取？不會改動 SMS。'))return;
  const n=M.clone(current.state);delete n.calendars[calKind][calMonth];setBusy(true);
  try{const r=await api.commit(current.revision,n);setCurrent(r);note('global-status','已清除這個月份的快取。','success');}catch(e){await conflictRefresh(e,'global-status');}finally{setBusy(false);}
 });
 $('export-data').addEventListener('click',()=>{
  if(!current)return;const blob=new Blob([JSON.stringify({format:'bettersms-hybrid-backup-v1',exportedAt:new Date().toISOString(),state:current.state},null,2)],{type:'application/json'}),u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download='bettersms-private-backup.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);note('global-status','已開始下載私人備份；請妥善保存。');
 });
 $('clear-data').addEventListener('click',async()=>{
  if(busy||!current||current.revision===0)return;
  if(!confirm('確定清除這個帳號的功課、提醒、完成、選科、個人老師對照及所有已同步月曆？共用老師參考對照不會被清除。此操作不會改動 SMS，且不能由本程式復原。'))return;
  setBusy(true);try{const r=await api.commit(current.revision,M.emptyState());profileDirty=false;setCurrent(r);note('global-status','已以空白狀態取代雲端資料；其他裝置重新讀取後會看到。','success');}catch(e){await conflictRefresh(e,'global-status');}finally{setBusy(false);}
 });
 function openCapture(kind){
  if(busy||!current||!allowedOrigins.includes(location.origin))return;
  const from=$('from-date').value,month=$('sync-month').value;
  if((kind==='homework'&&!M.validDate(from))||(kind!=='homework'&&!M.validMonth(month))){note('capture-status','請先選擇有效的起始日期或月份。','error');return;}
  const paths={homework:'/student/records.php',quiz:'/student/exam-calendar.php',detention:'/student/detention-calendar.php'},url=new URL(paths[kind],SMS);
  if(kind==='homework'){url.searchParams.set('feature','homework');url.searchParams.set('date',from);}else url.searchParams.set('month',month);
  const w=window.open(url.href,'_blank');if(!w||w.closed){note('capture-status','未能開啟 SMS 分頁。請檢查 Safari 對彈出式視窗的提示。','error');return;}
  preview=null;$('capture-preview').hidden=true;captureRequest={win:w,kind,from,month,revision:current.revision,state:M.clone(current.state)};
  note('capture-status','請在新開的 SMS 分頁登入、點書籤，然後切回本頁檢查預覽。');
 }
 for(const kind of ['homework','quiz','detention'])$('open-'+kind).addEventListener('click',()=>openCapture(kind));
 async function receiveCapture(event){
  const req=captureRequest;
  if(!signed||!req||!event||event.origin!==SMS||event.source!==req.win||!event.data||event.data.type!=='BSMS_REAL_CAPTURE_V1'||event.data.kind!==req.kind)return;
  if(busy){pendingEvent={origin:event.origin,source:event.source,data:event.data};return;}
  setBusy(true);
  try{
   const serialized=JSON.stringify(event.data.data);if(!serialized||serialized.length>1200000)throw Error('資料過大或格式不符，沒有上傳。');
   const cap=await M.normalizeCapture(req.kind,event.data.data);
   if((req.kind==='homework'&&cap.from>req.from)||(req.kind!=='homework'&&cap.month!==req.month))throw Error('SMS 回傳的日期或月份不符，請由本頁重新開啟。');
   if(!current||current.revision!==req.revision)throw err('CONFLICT');
   // Validate size and preservation rules before offering confirmation.
   M.applyCapture(req.state,cap,'ipad_bookmark');preview={req,cap};
   const target=$('preview-items');target.replaceChildren();
   if(cap.kind==='homework'){
    $('capture-summary').textContent='起始日期 '+cap.from+'：功課 '+cap.homework.length+' 項、提醒 '+cap.reminders.length+' 項。確認後取代此日起已同步的同類資料；更早日期保留。';
    for(const [label,items] of [['功課',cap.homework],['提醒',cap.reminders]])for(const x of items)target.append(el('p','',label+' · '+x.date+' · '+x.subject+'\n'+x.content));
   }else{
    $('capture-summary').textContent=cap.month+' '+(cap.kind==='quiz'?'小測':'留堂')+' '+cap.items.length+' 項。確認後只更新此月份。'+(cap.kind==='detention'?' 留堂非空解析未經真實樣本驗證，請核對原頁。':'');
    for(const x of cap.items)target.append(el('p','',x.date+' · '+(cap.kind==='quiz'?x.subject+' · '+x.title:x.label)+'\n'+(x.notes||x.detail||'')));
   }
   if(!target.childNodes.length)target.append(el('p','','沒有擷取到項目；請先核對 SMS 原頁確實為空。'));
   $('capture-preview').hidden=false;note('capture-status','請先核對預覽；尚未寫入雲端。');
  }catch(e){preview=null;$('capture-preview').hidden=true;if(e&&e.code==='CONFLICT')note('capture-status',explain(e),'error');else note('capture-status',String(e&&e.message||'資料不完整，沒有上傳。'),'error');}
  finally{setBusy(false);}
 }
 window.addEventListener('message',e=>{void receiveCapture(e);});
 $('cancel-capture').addEventListener('click',()=>{preview=null;captureRequest=null;$('capture-preview').hidden=true;$('preview-items').replaceChildren();note('capture-status','已取消；沒有上傳。');});
 $('confirm-capture').addEventListener('click',async()=>{
  if(busy||!preview||!current)return;const {req,cap}=preview;
  if(current.revision!==req.revision){preview=null;captureRequest=null;$('capture-preview').hidden=true;note('capture-status',explanations.CONFLICT,'error');return;}
  setBusy(true);try{const next=M.applyCapture(req.state,cap,'ipad_bookmark'),r=await api.commit(req.revision,next);preview=null;captureRequest=null;$('capture-preview').hidden=true;$('preview-items').replaceChildren();setCurrent(r);note('capture-status','已確認寫入雲端。請核對 SMS 原頁。','success');}
  catch(e){preview=null;captureRequest=null;$('capture-preview').hidden=true;$('preview-items').replaceChildren();await conflictRefresh(e,'capture-status');}finally{setBusy(false);}
 });
 $('desktop-open-sms').addEventListener('click',async()=>{if(busy)return;try{await api.openSms();}catch(e){await handleError(e,'desktop-status');}});
 $('desktop-sync').addEventListener('click',async()=>{
  if(busy||!current)return;const from=$('from-date').value,month=$('sync-month').value;if(!M.validDate(from)||!M.validMonth(month)){note('desktop-status','請先選擇有效的起始日期及月份。','error');return;}
  setBusy(true);note('desktop-status','正在讀取 SMS，並檢查各類資料…');
  try{const result=await api.sync(from,month);note('desktop-status',result.status,result.failures.length?'error':'success');await readCurrent();}catch(e){await conflictRefresh(e,'desktop-status');}finally{setBusy(false);}
 });
 $('auto-sync').addEventListener('change',async e=>{
  const value=e.target.checked;if(busy){e.target.checked=!value;return;}
  if(value&&!confirm('允許電腦約每小時嘗試讀取當日起功課與當月小測、留堂，並將可完整辨識的項目同步至私人雲端？裝置、Chrome、登入及單一 SMS 學生頁須可用。')){e.target.checked=false;return;}
  setBusy(true);try{await api.auto(value);note('desktop-status',value?'已開啟約每小時嘗試同步；請保留一個已登入的 SMS 學生頁。':'已關閉定時同步。','success');}catch(x){e.target.checked=!value;await handleError(x,'desktop-status');}finally{setBusy(false);}
 });
 async function refreshVisible(){if(!signed||busy||document.hidden||captureRequest||preview||profileDirty)return;setBusy(true);try{await readCurrent();}catch(e){await handleError(e);}finally{setBusy(false);}}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshVisible();});setInterval(()=>{void refreshVisible();},120000);
 if(desktop)chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local')return;
  if(changes.realAutoEnabled)$('auto-sync').checked=changes.realAutoEnabled.newValue===true;
  if(changes.realLastStatus&&typeof changes.realLastStatus.newValue==='string'){
   const text=changes.realLastStatus.newValue;note('desktop-status',text,/未能|沒有覆蓋|失敗/.test(text)?'error':'');
   if(text.includes('已寫入雲端')&&!busy&&signed)void refreshVisible();
  }
 });
 setInterval(()=>{if(signed&&active==='analysis')A.updateClock($('analysis-content'),new Date());},60000);
 (async()=>{
  setBusy(true);try{const st=await api.status();if(desktop){$('auto-sync').checked=!!st.autoEnabled;note('desktop-status',st.lastStatus||'尚未同步。');}if(st.signedIn){signedUI(true);await readCurrent();}}
  catch(e){await handleError(e,signed?'global-status':'login-status');}finally{setBusy(false);}
 })();
})();
