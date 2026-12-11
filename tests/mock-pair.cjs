'use strict';
// Deterministic fictional backend: never contacts Supabase or real records.
const crypto=require('node:crypto'),M=require('../src/common/model.js'),REF=require('./synthetic-map.cjs').map();
const hash=k=>crypto.createHash('sha256').update(Buffer.from(k,'hex')).digest('hex');
function create(){
 const rows=new Map(),keys=new Map(),invites=new Map(),writes=[],calls=[];
 let seq=0,mapMode='good',conflictNext=false,loseRotation=false;
 function owner(key){return typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)?keys.get(hash(key)):null;}
 function addInvite(k){invites.set(hash(k),{owner:null,keyHash:null});}
 function handle({url,method='POST',body='',auth=''}){
  const u=new URL(url),b=body?JSON.parse(body):{},p=u.pathname;calls.push({path:p,method,auth,post:body});
  const invalid={status:403,data:{code:'42501',message:'invalid_pair'}};let account;
  if(p==='/auth/v1/token'){
   account=b.email==='a@example.invalid'?'a':b.email==='b@example.invalid'?'b':null;
   if(!account||b.password!=='FICTIONAL-CLOUD-PASSWORD')return {status:400,data:{}};
   return {status:200,data:{access_token:'fake-access-'+account,refresh_token:'fake-refresh-'+account,expires_in:3600}};
  }
  if(p==='/auth/v1/logout')return {status:204,data:null};
  if(p==='/rest/v1/rpc/bettersms_pair_enroll_v1'){
   account=auth.replace('Bearer fake-access-','');if(!['a','b'].includes(account))return invalid;
   if(!/^[a-f0-9]{64}$/.test(b.p_key_hash)||keys.has(b.p_key_hash)&&keys.get(b.p_key_hash)!==account)return {status:400,data:{code:'22023'}};
   keys.set(b.p_key_hash,account);return {status:200,data:true};
  }
  if(p==='/rest/v1/rpc/bettersms_pair_redeem_v1'){
   if(!/^[a-f0-9]{64}$/.test(b.p_invite||'')||!/^[a-f0-9]{64}$/.test(b.p_key_hash||''))return invalid;
   const invite=invites.get(hash(b.p_invite));if(!invite)return invalid;
   if(invite.owner){if(invite.keyHash!==b.p_key_hash)return invalid;return {status:200,data:true};}
   account='new-'+ ++seq;invite.owner=account;invite.keyHash=b.p_key_hash;keys.set(b.p_key_hash,account);return {status:200,data:true};
  }
  account=owner(b.p_key);if(!account)return invalid;
  if(p==='/rest/v1/rpc/bettersms_pair_read_v1')return {status:200,data:rows.has(account)?[rows.get(account)]:[]};
  if(p==='/rest/v1/rpc/bettersms_pair_reference_v1'){
   if(mapMode==='offline')return {status:500,data:{}};
   return {status:200,data:[{revision:1,teacher_map:mapMode==='malformed'?{}:REF}]};
  }
  if(p==='/rest/v1/rpc/bettersms_pair_commit_v1'){
   M.validateState(b.p_payload);const prior=rows.get(account),rev=prior?prior.revision:0;
   if(conflictNext){conflictNext=false;const next=JSON.parse(JSON.stringify(prior.payload));next.profile.x1='CHEM';rows.set(account,{revision:rev+1,payload:next,updated_at:new Date().toISOString()});return {status:400,data:{code:'P0001',message:'revision_conflict'}};}
   if(b.p_expected_revision!==rev)return {status:400,data:{code:'P0001',message:'revision_conflict'}};
   const payload=JSON.parse(JSON.stringify(b.p_payload));writes.push({account,payload});const row={revision:rev+1,payload,updated_at:new Date().toISOString()};rows.set(account,row);return {status:200,data:[row]};
  }
  if(p==='/rest/v1/rpc/bettersms_pair_rotate_v1'){
   if(!/^[a-f0-9]{64}$/.test(b.p_new_hash||''))return invalid;
   for(const [k,v] of keys)if(v===account)keys.delete(k);keys.set(b.p_new_hash,account);
   if(loseRotation){loseRotation=false;throw Error('mock lost response');}return {status:200,data:true};
  }
  throw Error('Unexpected fictional endpoint '+p);
 }
 return {handle,rows,keys,invites,writes,calls,addInvite,setMapMode:v=>mapMode=v,conflict:()=>conflictNext=true,loseRotation:()=>loseRotation=true};
}
module.exports={create,hash};
