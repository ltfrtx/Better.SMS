/* Password-free Better.SMS pairing client. A pairing key is a bearer secret.
 * Only the user's device generates keys; never send SMS credentials or HTML.
 */
(function attachPairCloud(root){
 'use strict';
 const M=root.BSMSRealModel||(typeof require==='function'?require('./model.js'):null);
 const S=root.BSMSRealSubject||(typeof require==='function'?require('./subject-filter.js'):null);
 const ORIGIN='https://vatezubbamkrilnuuxqq.supabase.co',KEY='sb_publishable_61erlRoTyZGr8auosseMPw_PfCbrsbR';
 const ROUTES=Object.freeze({enroll:'/rest/v1/rpc/bettersms_pair_enroll_v1',redeem:'/rest/v1/rpc/bettersms_pair_redeem_v1',read:'/rest/v1/rpc/bettersms_pair_read_v1',reference:'/rest/v1/rpc/bettersms_pair_reference_v1',commit:'/rest/v1/rpc/bettersms_pair_commit_v1',rotate:'/rest/v1/rpc/bettersms_pair_rotate_v1'});
 const allowedOrigins=Object.freeze(['https://bettersms-ipad-demo.vercel.app','https://bettersms-ipad-demo-ltf306s-projects.vercel.app']);
 class ErrorCode extends Error{constructor(code){super(code);this.name='ErrorCode';this.code=code;}}
 const validKey=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 function keyOrError(v){if(!validKey(v))throw new ErrorCode('BAD_PAIR');return v;}
 function randomKey(){
  if(!root.crypto||typeof root.crypto.getRandomValues!=='function')throw new ErrorCode('UNSUPPORTED');
  return Array.from(root.crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 }
 async function keyHash(value){
  keyOrError(value);if(!root.crypto||!root.crypto.subtle)throw new ErrorCode('UNSUPPORTED');
  const bytes=new Uint8Array(value.match(/../g).map(x=>parseInt(x,16)));
  return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 }
 function parseKey(input){
  if(typeof input!=='string'||input.length>2048)throw new ErrorCode('BAD_PAIR');
  const text=input.trim();if(validKey(text))return text;
  try{
   const u=new URL(text);if(!allowedOrigins.includes(u.origin)||!/^\/real(?:\/(?:index\.html)?)?$/.test(u.pathname))throw Error();
   const params=new URLSearchParams(u.hash.slice(1)),v=params.get('pair');if(Array.from(params.keys()).length!==1||params.getAll('pair').length!==1||!validKey(v))throw Error();return v;
  }catch(_){throw new ErrorCode('BAD_PAIR');}
 }
 function pairLink(key,origin=allowedOrigins[0]){keyOrError(key);if(!allowedOrigins.includes(origin))throw new ErrorCode('BAD_PAIR');return origin+'/real/#pair='+key;}
 async function request(route,body,token){
  if(!Object.prototype.hasOwnProperty.call(ROUTES,route))throw new ErrorCode('BAD_ROUTE');
  const headers={'apikey':KEY,'Accept':'application/json','Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);let response,data=null;
  try{response=await fetch(ORIGIN+ROUTES[route],{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctrl.signal});
   if(response.status!==204){try{data=await response.json();}catch(e){if(ctrl.signal.aborted)throw e;}}
  }catch(_){throw new ErrorCode('NETWORK');}finally{clearTimeout(timer);}
  if(!response.ok){
   if(route==='commit'&&data&&data.code==='P0001'&&data.message==='revision_conflict')throw new ErrorCode('CONFLICT');
   if(response.status===429)throw new ErrorCode('RATE_LIMIT');
   if([401,403].includes(response.status))throw new ErrorCode(route==='enroll'?'SESSION_EXPIRED':route==='redeem'?'INVALID_INVITE':'PAIR_INVALID');
   if(response.status===413||(data&&data.code==='22023'))throw new ErrorCode('BAD_STATE');
   throw new ErrorCode('SERVER');
  }
  return data;
 }
 async function enroll(session,key){
  if(!session||typeof session.access_token!=='string'||!session.access_token)throw new ErrorCode('SESSION_EXPIRED');
  const d=await request('enroll',{p_key_hash:await keyHash(key)},session.access_token);if(d!==true)throw new ErrorCode('SERVER');return true;
 }
 async function redeem(invite,key){
  keyOrError(invite);const d=await request('redeem',{p_invite:invite,p_key_hash:await keyHash(key)});if(d!==true)throw new ErrorCode('SERVER');return true;
 }
 function row(d){
  if(!d||!Number.isSafeInteger(Number(d.revision))||Number(d.revision)<1||typeof d.updated_at!=='string'||!Number.isFinite(Date.parse(d.updated_at)))throw new ErrorCode('BAD_STATE');
  try{M.validateState(d.payload);}catch(_){throw new ErrorCode('BAD_STATE');}
  return {revision:Number(d.revision),state:d.payload,updatedAt:d.updated_at};
 }
 async function read(key){
  const d=await request('read',{p_key:keyOrError(key)});if(!Array.isArray(d)||d.length>1)throw new ErrorCode('BAD_STATE');
  return d.length?row(d[0]):{revision:0,state:M.emptyState(),updatedAt:null};
 }
 async function reference(key){
  const d=await request('reference',{p_key:keyOrError(key)});
  if(!Array.isArray(d)||d.length!==1||!d[0]||Number(d[0].revision)!==1||!S.validTeacherReference(d[0].teacher_map))throw new ErrorCode('BAD_STATE');
  return d[0].teacher_map;
 }
 async function commit(key,expected,state){
  keyOrError(key);if(!Number.isSafeInteger(expected)||expected<0||expected>=Number.MAX_SAFE_INTEGER)throw new ErrorCode('BAD_INPUT');
  try{M.validateState(state);}catch(_){throw new ErrorCode('BAD_STATE');}
  const d=await request('commit',{p_key:key,p_expected_revision:expected,p_payload:state});
  if(!Array.isArray(d)||d.length!==1)throw new ErrorCode('BAD_STATE');const out=row(d[0]);if(out.revision!==expected+1)throw new ErrorCode('BAD_STATE');return out;
 }
 async function rotate(oldKey,newKey){
  keyOrError(oldKey);const d=await request('rotate',{p_key:oldKey,p_new_hash:await keyHash(newKey)});if(d!==true)throw new ErrorCode('SERVER');return true;
 }
 const api=Object.freeze({ORIGIN,ErrorCode,validKey,randomKey,keyHash,parseKey,pairLink,enroll,redeem,read,reference,commit,rotate});
 root.BSMSPairCloud=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
