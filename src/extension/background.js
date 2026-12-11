/* Independent MV3 companion. SMS credentials are never requested or stored. */
'use strict';
importScripts('subject-filter.js','model.js','cloud.js','pair-cloud.js','pair-manager.js');
const model=globalThis.BSMSRealModel,cloud=globalThis.BSMSRealCloud,pairCloud=globalThis.BSMSPairCloud;
const ALARM='bettersms_real_hourly_v1',SMS='https://sms.twghlkss.edu.hk';
const store={async get(){return (await chrome.storage.session.get('realSession')).realSession||null;},async set(s){await chrome.storage.session.set({realSession:s});},async remove(){await chrome.storage.session.remove('realSession');}};
const sessions=cloud.sessionManager(store);
// Persistent bearer key is accessible only to trusted extension contexts.
const pairStore={
 async get(name){return (await chrome.storage.local.get(name))[name]??null;},
 async set(name,value){await chrome.storage.local.set({[name]:value});},
 async remove(name){await chrome.storage.local.remove(name);}
};
const pairs=globalThis.BSMSPairManager.create(pairStore);
let tail=Promise.resolve();function enqueue(fn){const result=tail.then(fn);tail=result.catch(()=>{});return result;}
function E(code){return new cloud.ErrorCode(code);}
const human={NETWORK:'網絡未能連接雲端，本次未確認成功。',LOGIN_FAILED:'雲端帳號或密碼不正確。不要輸入 SMS 密碼。',SESSION_EXPIRED:'雲端登入已過期或瀏覽器重開，請重新登入。',SESSION_CHANGED:'登入狀態已改變，請再試。',PAIR_REQUIRED:'請先連接裝置。',PAIR_INVALID:'配對已失效，請重新連接。',BAD_PAIR:'配對碼或連結不正確。',INVALID_INVITE:'開始連結已使用或過期。',ALREADY_PAIRED:'此裝置已連接。',ROTATION_PENDING:'正在恢復配對碼，請連網後再試。',STORAGE:'無法儲存裝置設定。',UNSUPPORTED:'此瀏覽器不支援安全配對。',RATE_LIMIT:'服務暫時限制請求，請稍後再試。',BAD_STATE:'資料格式不符，沒有套用。',BAD_INPUT:'輸入資料不正確。',CONFLICT:'另一部裝置更新了雲端；沒有覆蓋，請重新整理後再操作。',NO_TAB:'請開啟並登入一個 SMS 學生頁，重新載入後再試。',MULTIPLE_TABS:'找到多個 SMS 學生頁；請只保留一個，避免混淆帳號。',NO_CAPTURE:'沒有一個類別可完整辨識；沒有更新雲端。',SERVER:'雲端未能完成操作，請稍後再試。'};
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
async function status(){const d=await chrome.storage.local.get(['realAutoEnabled','realLastStatus','realLastAttemptAt']);const p=await pairs.status();return {paired:p.paired,autoEnabled:d.realAutoEnabled===true,lastStatus:d.realLastStatus||'尚未同步。',lastAttemptAt:d.realLastAttemptAt||null};}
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
  await pairs.key();
  const tabs=await chrome.tabs.query({url:SMS+'/student/*'});
  const valid=tabs.filter(t=>{try{const u=new URL(t.url);return u.origin===SMS&&u.pathname.startsWith('/student/')&&Number.isInteger(t.id);}catch(_){return false;}});
  if(!valid.length)throw E('NO_TAB');if(valid.length!==1)throw E('MULTIPLE_TABS');
  const before=await pairs.read();let next=before.state;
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
  const after=await pairs.commit(before.revision,next);
  const name={homework:'功課與提醒',quiz:'小測',detention:'留堂'};
  const text=(source==='desktop_auto'?'定時':'手動')+'同步：'+success.map(k=>name[k]).join('、')+'已寫入雲端（版本 '+after.revision+'）。'+(failures.length?'未能完整辨識：'+failures.map(k=>name[k]).join('、')+'；舊資料保留，請核對 SMS。':'')+' 留堂有紀錄的解析尚未經真實樣本驗證。';
  await statusText(text);return {ok:true,revision:after.revision,success,failures,status:text};
 }catch(err){
  const code=err&&err.code||'SERVER';
  await statusText(msg(code));return {ok:false,code};
 }
}
async function handle(m){
 switch(m.type){
  case 'STATUS':return {ok:true,...await status()};
  case 'PAIR_AUTO_MIGRATE':{
   if((await pairs.status()).paired)return {ok:true,migrated:false};
   const old=await sessions.peek();if(!old)return {ok:true,migrated:false};
   const session=await sessions.getValid();await pairs.enroll(session);await sessions.clear();
   try{await cloud.logout(session);}catch(_){}
   await statusText('舊資料已連接。');return {ok:true,migrated:true};
  }
  case 'PAIR_MIGRATE':{
   const session=await cloud.login(m.email,m.password);
   try{await pairs.enroll(session);await sessions.clear();}
   finally{try{await cloud.logout(session);}catch(_){}}
   await statusText('舊資料已連接。');return {ok:true};
  }
  case 'PAIR_CONNECT':{
   await pairs.connect(m.value);
   // Switching spaces must never silently transfer an old auto-sync choice.
   await chrome.storage.local.set({realAutoEnabled:false});await ensureAlarm();
   await sessions.clear();await statusText('裝置已連接；定時同步已關閉。');return {ok:true};
  }
  case 'PAIR_REDEEM':await pairs.redeem(m.invite);await statusText('已開始使用。');return {ok:true};
  case 'PAIR_PENDING':return {ok:true,invite:await pairs.pendingInvite()};
  case 'PAIR_KEY':return {ok:true,key:await pairs.key()};
  case 'PAIR_ROTATE':await pairs.rotate();await statusText('配對碼已更換。');return {ok:true};
  case 'PAIR_DISCONNECT':{
   // Disable the alarm first. Never discard pending rotation recovery data.
   await chrome.storage.local.set({realAutoEnabled:false});await ensureAlarm();
   await pairs.disconnect();await sessions.clear();await statusText('裝置已解除；定時同步已關閉。');return {ok:true};
  }
  case 'READ':return {ok:true,result:await pairs.read()};
  case 'SUBJECT_REFERENCE':return {ok:true,result:await pairs.reference()};
  case 'COMMIT':return {ok:true,result:await pairs.commit(m.expected,m.state)};
  case 'SYNC_NOW':return sync('desktop_manual',m.from,m.month);
  case 'AUTO_SET':{
   if(typeof m.enabled!=='boolean')throw E('BAD_INPUT');
   if(m.enabled){await pairs.read();}
   await chrome.storage.local.set({realAutoEnabled:m.enabled});await ensureAlarm();
   await statusText(m.enabled?'已設定約每小時嘗試同步今日起的功課及本月月曆；須有已連接的裝置及單一 SMS 頁。':'定時同步已關閉。');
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
