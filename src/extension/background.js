/* Independent MV3 companion. SMS credentials are never requested or stored. */
'use strict';
importScripts('subject-filter.js','model.js','cloud.js');
const model=globalThis.BSMSRealModel,cloud=globalThis.BSMSRealCloud;
const ALARM='bettersms_real_hourly_v1',SMS='https://sms.twghlkss.edu.hk';
const store={async get(){return (await chrome.storage.session.get('realSession')).realSession||null;},async set(s){await chrome.storage.session.set({realSession:s});},async remove(){await chrome.storage.session.remove('realSession');}};
const sessions=cloud.sessionManager(store);
let tail=Promise.resolve();function enqueue(fn){const result=tail.then(fn);tail=result.catch(()=>{});return result;}
function E(code){return new cloud.ErrorCode(code);}
const human={NETWORK:'網絡未能連接雲端，本次未確認成功。',LOGIN_FAILED:'雲端帳號或密碼不正確。不要輸入 SMS 密碼。',SESSION_EXPIRED:'雲端登入已過期或瀏覽器重開，請重新登入。',SESSION_CHANGED:'登入狀態已改變，請再試。',RATE_LIMIT:'服務暫時限制請求，請稍後再試。',BAD_STATE:'資料格式不符，沒有套用。',BAD_INPUT:'輸入資料不正確。',CONFLICT:'另一部裝置更新了雲端；沒有覆蓋，請重新整理後再操作。',NO_TAB:'請開啟並登入一個 SMS 學生頁，重新載入後再試。',MULTIPLE_TABS:'找到多個 SMS 學生頁；請只保留一個，避免混淆帳號。',NO_CAPTURE:'沒有一個類別可完整辨識；沒有更新雲端。',SERVER:'雲端未能完成操作，請稍後再試。'};
function msg(code){return human[code]||human.SERVER;}
async function statusText(text){await chrome.storage.local.set({realLastStatus:text,realLastAttemptAt:new Date().toISOString()});}
async function ensureAlarm(){
 const data=await chrome.storage.local.get('realAutoEnabled'),alarm=await chrome.alarms.get(ALARM);
 if(data.realAutoEnabled===true&&!alarm)await chrome.alarms.create(ALARM,{delayInMinutes:60,periodInMinutes:60});
 if(data.realAutoEnabled!==true&&alarm)await chrome.alarms.clear(ALARM);
}
async function setup(){
 try{if(chrome.storage.local.setAccessLevel)await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});}catch(_){}
 try{if(chrome.storage.session.setAccessLevel)await chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});}catch(_){}
 await ensureAlarm();
}
async function status(){const d=await chrome.storage.local.get(['realAutoEnabled','realLastStatus','realLastAttemptAt']);const s=await sessions.peek();return {signedIn:!!(s&&s.access_token),autoEnabled:d.realAutoEnabled===true,lastStatus:d.realLastStatus||'尚未同步。',lastAttemptAt:d.realLastAttemptAt||null};}
function localToday(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function askTab(tabId,kind,value){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(E('NO_TAB')),20000);
  chrome.tabs.sendMessage(tabId,{type:'BSMS_REAL_FETCH_V1',kind,value}).then(x=>{clearTimeout(timer);resolve(x);},()=>{clearTimeout(timer);reject(E('NO_TAB'));});
 });
}
async function sync(source,from,month){
 const failures=[],success=[];
 try{
  if(!model.validDate(from)||!model.validMonth(month))throw E('BAD_INPUT');
  const session=await sessions.getValid();
  const tabs=await chrome.tabs.query({url:SMS+'/student/*'});
  const valid=tabs.filter(t=>{try{const u=new URL(t.url);return u.origin===SMS&&u.pathname.startsWith('/student/')&&Number.isInteger(t.id);}catch(_){return false;}});
  if(!valid.length)throw E('NO_TAB');if(valid.length!==1)throw E('MULTIPLE_TABS');
  const before=await cloud.read(session);let next=before.state;
  for(const kind of ['homework','quiz','detention']){
   try{
    const answer=await askTab(valid[0].id,kind,kind==='homework'?from:month);
    if(!answer||answer.ok!==true||!answer.data)throw Error('頁面未能完整辨識');
    const normalized=await model.normalizeCapture(kind,answer.data);
    // The SMS page may change between initiating and parsing.
    if(kind==='homework'&&normalized.from>from)throw Error('功課起始日期不符');
    if(kind!=='homework'&&normalized.month!==month)throw Error('月份不符');
    next=model.applyCapture(next,normalized,source);success.push(kind);
   }catch(_){failures.push(kind);}
  }
  if(!success.length)throw E('NO_CAPTURE');
  const after=await cloud.commit(session,before.revision,next);
  const name={homework:'功課與提醒',quiz:'小測',detention:'留堂'};
  const text=(source==='desktop_auto'?'定時':'手動')+'同步：'+success.map(k=>name[k]).join('、')+'已寫入雲端（版本 '+after.revision+'）。'+(failures.length?'未能完整辨識：'+failures.map(k=>name[k]).join('、')+'；舊資料保留，請核對 SMS。':'')+' 留堂有紀錄的解析尚未經真實樣本驗證。';
  await statusText(text);return {ok:true,revision:after.revision,success,failures,status:text};
 }catch(err){
  const code=err&&err.code||'SERVER';if(code==='SESSION_EXPIRED')await sessions.clear();
  await statusText(msg(code));return {ok:false,code};
 }
}
async function handle(m){
 switch(m.type){
  case 'STATUS':return {ok:true,...await status()};
  case 'LOGIN':{const s=await cloud.login(m.email,m.password);try{await sessions.save(s);}catch(e){try{await cloud.logout(s);}catch(_){}throw e;}await statusText('已登入 Better.SMS 雲端帳號。');return {ok:true};}
  case 'LOGOUT':{const old=await sessions.peek();await sessions.clear();await chrome.storage.local.set({realAutoEnabled:false});await ensureAlarm();try{await cloud.logout(old);await statusText('此裝置已登出，定時同步已關閉。');return {ok:true};}catch(_){await statusText('本機已登出；網絡未確認伺服器端登出。');return {ok:true,warning:'NETWORK'};}}
  case 'READ':return {ok:true,result:await cloud.read(await sessions.getValid())};
  case 'SUBJECT_REFERENCE':return {ok:true,result:await cloud.readSubjectReference(await sessions.getValid())};
  case 'COMMIT':return {ok:true,result:await cloud.commit(await sessions.getValid(),m.expected,m.state)};
  case 'SYNC_NOW':return sync('desktop_manual',m.from,m.month);
  case 'AUTO_SET':{
   if(typeof m.enabled!=='boolean')throw E('BAD_INPUT');
   if(m.enabled){await sessions.getValid();}
   await chrome.storage.local.set({realAutoEnabled:m.enabled});await ensureAlarm();
   await statusText(m.enabled?'已設定約每小時嘗試同步今日起的功課及本月月曆；須有已登入的雲端及單一 SMS 頁。':'定時同步已關閉。');
   return {ok:true};
  }
  case 'OPEN_SMS':await chrome.tabs.create({url:SMS+'/student/records.php?feature=homework'});return {ok:true};
  default:throw E('BAD_INPUT');
 }
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
 if(!sender||sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('popup.html')||!message||typeof message.type!=='string')return false;
 enqueue(()=>handle(message)).then(sendResponse,e=>sendResponse({ok:false,code:e&&e.code||'SERVER'}));return true;
});
chrome.alarms.onAlarm.addListener(a=>{if(!a||a.name!==ALARM)return;void enqueue(async()=>{const d=await chrome.storage.local.get('realAutoEnabled');if(d.realAutoEnabled===true){const today=localToday();await sync('desktop_auto',today,today.slice(0,7));}}).catch(()=>{});});
chrome.runtime.onInstalled.addListener(()=>{void enqueue(setup).catch(()=>{});});
chrome.runtime.onStartup.addListener(()=>{void enqueue(setup).catch(()=>{});});
void enqueue(setup).catch(()=>{});
