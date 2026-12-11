/* Fixed-origin Supabase client. The publishable key is not a secret.
 * SMS login details and raw school HTML never enter this client.
 */
(function attachBetterSMSCloud(root){
 'use strict';
 const model=root.BSMSRealModel || (typeof require==='function'?require('./model.js'):null);
 const subject=root.BSMSRealSubject || (typeof require==='function'?require('./subject-filter.js'):null);
 const ORIGIN='https://vatezubbamkrilnuuxqq.supabase.co';
 const KEY='sb_publishable_61erlRoTyZGr8auosseMPw_PfCbrsbR';
 const ROUTES=Object.freeze({
  login:'/auth/v1/token?grant_type=password',refresh:'/auth/v1/token?grant_type=refresh_token',logout:'/auth/v1/logout?scope=local',
  read:'/rest/v1/bettersms_real_state_v1?select=revision,payload,updated_at',
  subjectReference:'/rest/v1/bettersms_subject_reference_v1?select=revision,teacher_map&revision=eq.1',
  commit:'/rest/v1/rpc/bettersms_real_commit_v1'
 });
 class ErrorCode extends Error{constructor(code){super(code);this.name='ErrorCode';this.code=code;}}
 async function request(route,{method='GET',body,token}={}){
  if(!own(ROUTES,route))throw new ErrorCode('BAD_ROUTE');
  const headers={'apikey':KEY,'Accept':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  let response,data=null;
  try{
   response=await fetch(ORIGIN+ROUTES[route],{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   if(response.status!==204){try{data=await response.json();}catch(e){if(controller.signal.aborted)throw e;}}
  }catch(_){throw new ErrorCode('NETWORK');}finally{clearTimeout(timer);}
  if(!response.ok){
   if(route==='commit'&&data&&data.code==='P0001'&&data.message==='revision_conflict')throw new ErrorCode('CONFLICT');
   if(route==='login'&&[400,401,403].includes(response.status))throw new ErrorCode('LOGIN_FAILED');
   if(route==='refresh'&&[400,401,403].includes(response.status))throw new ErrorCode('SESSION_EXPIRED');
   if([401,403].includes(response.status))throw new ErrorCode('SESSION_EXPIRED');
   if(response.status===429)throw new ErrorCode('RATE_LIMIT');
   if(response.status===413||(data&&data.code==='22023'))throw new ErrorCode('BAD_STATE');
   throw new ErrorCode('SERVER');
  }
  return data;
 }
 function own(o,k){return Object.prototype.hasOwnProperty.call(o,k);}
 function normalizeSession(d){
  if(!d||typeof d.access_token!=='string'||!d.access_token||typeof d.refresh_token!=='string'||!d.refresh_token)throw new ErrorCode('BAD_SESSION');
  const ttl=Number(d.expires_in);let expiresAt=Number(d.expires_at);
  if(!Number.isFinite(expiresAt)||expiresAt<=0)expiresAt=Math.floor(Date.now()/1000)+(Number.isFinite(ttl)&&ttl>0?ttl:3600);
  return {access_token:d.access_token,refresh_token:d.refresh_token,expires_at:expiresAt};
 }
 async function login(email,password){
  if(typeof email!=='string'||!email.trim()||email.length>254||typeof password!=='string'||!password||password.length>1024)throw new ErrorCode('BAD_INPUT');
  return normalizeSession(await request('login',{method:'POST',body:{email:email.trim(),password}}));
 }
 async function refresh(s){if(!s||typeof s.refresh_token!=='string'||!s.refresh_token)throw new ErrorCode('SESSION_EXPIRED');return normalizeSession(await request('refresh',{method:'POST',body:{refresh_token:s.refresh_token}}));}
 async function logout(s){if(s&&s.access_token)await request('logout',{method:'POST',token:s.access_token});}
 function row(d){
  if(!d||!Number.isSafeInteger(Number(d.revision))||Number(d.revision)<1||typeof d.updated_at!=='string'||!Number.isFinite(Date.parse(d.updated_at)))throw new ErrorCode('BAD_STATE');
  try{model.validateState(d.payload);}catch(_){throw new ErrorCode('BAD_STATE');}
  return {revision:Number(d.revision),state:d.payload,updatedAt:d.updated_at};
 }
 async function read(s){
  if(!s||!s.access_token)throw new ErrorCode('SESSION_EXPIRED');
  const d=await request('read',{token:s.access_token});
  if(!Array.isArray(d)||d.length>1)throw new ErrorCode('BAD_STATE');
  return d.length?row(d[0]):{revision:0,state:model.emptyState(),updatedAt:null};
 }
 async function readSubjectReference(s){
  if(!s||!s.access_token)throw new ErrorCode('SESSION_EXPIRED');
  const d=await request('subjectReference',{token:s.access_token});
  if(!Array.isArray(d)||d.length!==1||!d[0]||Number(d[0].revision)!==1||!subject||!subject.validTeacherReference(d[0].teacher_map))throw new ErrorCode('BAD_STATE');
  return d[0].teacher_map;
 }
 async function commit(s,expected,state){
  if(!s||!s.access_token)throw new ErrorCode('SESSION_EXPIRED');
  if(!Number.isSafeInteger(expected)||expected<0||expected>=Number.MAX_SAFE_INTEGER)throw new ErrorCode('BAD_INPUT');
  try{model.validateState(state);}catch(_){throw new ErrorCode('BAD_STATE');}
  const d=await request('commit',{method:'POST',token:s.access_token,body:{p_expected_revision:expected,p_payload:state}});
  if(!Array.isArray(d)||d.length!==1)throw new ErrorCode('BAD_STATE');
  const result=row(d[0]);if(result.revision!==expected+1)throw new ErrorCode('BAD_STATE');return result;
 }
 function sessionManager(store){
  let generation=0,inFlight=null;
  async function save(s){generation++;await store.set(normalizeSession(s));}
  async function clear(){generation++;await store.remove();}
  async function peek(){return store.get();}
  async function getValid(){
   const start=generation,s=await store.get();
   if(!s||!s.access_token||!s.refresh_token||!Number.isFinite(s.expires_at))throw new ErrorCode('SESSION_EXPIRED');
   if(s.expires_at>Math.floor(Date.now()/1000)+60)return s;
   if(inFlight)return inFlight;
   inFlight=(async()=>{try{const updated=await refresh(s);if(generation!==start)throw new ErrorCode('SESSION_CHANGED');await store.set(updated);return updated;}
   catch(e){if(e&&e.code==='SESSION_EXPIRED'&&generation===start)await clear();throw e;}finally{inFlight=null;}})();
   return inFlight;
  }
  return Object.freeze({save,clear,peek,getValid});
 }
 const api=Object.freeze({ORIGIN,login,logout,read,readSubjectReference,commit,sessionManager,ErrorCode});
 root.BSMSRealCloud=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
