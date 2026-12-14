'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Vault=require('../token-vault.js');
function area() {
    const data={};return {data,get(keys,cb){const out={};keys.forEach(k=>{if(Object.hasOwn(data,k))out[k]=data[k];});queueMicrotask(()=>cb(out));},
        set(values,cb){Object.assign(data,values);queueMicrotask(()=>cb&&cb());},
        remove(keys,cb){(Array.isArray(keys)?keys:[keys]).forEach(k=>delete data[k]);queueMicrotask(()=>cb&&cb());}};
}

test('defaults to session only, supports explicit local remember and deletion',async()=>{
    const local=area(),session=area(),v=Vault.create({local,session});
    assert.equal(await v.status(),'none');await v.save('FAKE_PRIVATE_TOKEN',false);
    assert.equal(await v.status(),'session');assert.equal(await v.token(),'FAKE_PRIVATE_TOKEN');assert.equal(local.data[Vault.TOKEN_KEY],undefined);
    await v.save('ANOTHER_FAKE_TOKEN',true);assert.equal(await v.status(),'local');assert.equal(session.data[Vault.TOKEN_KEY],undefined);
    assert.equal(await v.token(),'ANOTHER_FAKE_TOKEN');await v.clear();assert.equal(await v.status(),'none');
});

test('changing from persistent to session removes the disk copy',async()=>{
    const local=area(),session=area(),v=Vault.create({local,session});
    await v.save('FAKE_A',true);await v.save('FAKE_B',false);
    assert.equal(local.data[Vault.TOKEN_KEY],undefined);assert.equal(await v.token(),'FAKE_B');
});

test('never silently persists when session storage is unavailable',async()=>{
    const local=area(),v=Vault.create({local});
    await assert.rejects(v.save('FAKE_PRIVATE_TOKEN',false),/不支援/);
    assert.equal(local.data[Vault.TOKEN_KEY],undefined);
});

test('rejects Bearer prefix, newline, blank and oversized tokens without revealing inputs',async()=>{
    const v=Vault.create({local:area(),session:area()});
    for(const value of ['Bearer FAKE_PRIVATE_TOKEN','FAKE_PRIVATE_TOKEN\nOops',' ', 'x'.repeat(4097)]) {
        await assert.rejects(v.save(value,false),error=>!error.message.includes('FAKE_PRIVATE_TOKEN'));
    }
});

test('rate state is separate from the token and only stored in session',async()=>{
    const local=area(),session=area(),v=Vault.create({local,session});
    await v.rateStore.write({times:[123],blockedUntil:456});
    assert.deepEqual(await v.rateStore.read(),{times:[123],blockedUntil:456});
    assert.equal(local.data[Vault.RATE_KEY],undefined);assert.equal(session.data[Vault.TOKEN_KEY],undefined);
});

test('overlapping save and delete operations run in user order and deletion wins',async()=>{
    const local=area(),session=area(),v=Vault.create({local,session});
    const first=v.save('FAKE_CONCURRENT_TOKEN',true),second=v.clear();
    await Promise.all([first,second]);
    assert.equal(await v.status(),'none');assert.equal(local.data[Vault.TOKEN_KEY],undefined);assert.equal(session.data[Vault.TOKEN_KEY],undefined);
    const third=v.clear(),fourth=v.save('ANOTHER_FAKE_TOKEN',false);
    await Promise.all([third,fourth]);assert.equal(await v.status(),'session');
});

test('a failed persistent save never discards an existing session token',async()=>{
    const local=area(),session=area();session.data[Vault.TOKEN_KEY]='FICTIONAL_OLD_SESSION';
    local.set=()=>{throw Error('fictional quota');};
    const v=Vault.create({local,session});
    await assert.rejects(v.save('FICTIONAL_NEW',true),error=>!error.message.includes('FICTIONAL'));
    assert.equal(session.data[Vault.TOKEN_KEY],'FICTIONAL_OLD_SESSION');assert.equal(local.data[Vault.TOKEN_KEY],undefined);
    assert.equal(await v.token(),'FICTIONAL_OLD_SESSION');
});

test('a later storage failure rolls both token slots back without revealing values',async()=>{
    const local=area(),session=area();local.data[Vault.TOKEN_KEY]='FICTIONAL_OLD_LOCAL';session.data[Vault.TOKEN_KEY]='FICTIONAL_OLD_SESSION';
    const remove=session.remove;session.remove=()=>{throw Error('fictional denied');};
    const v=Vault.create({local,session});
    await assert.rejects(v.save('FICTIONAL_NEW',true),error=>/原有權杖已保留/.test(error.message)&&!error.message.includes('FICTIONAL'));
    assert.equal(local.data[Vault.TOKEN_KEY],'FICTIONAL_OLD_LOCAL');assert.equal(session.data[Vault.TOKEN_KEY],'FICTIONAL_OLD_SESSION');
    session.remove=remove;assert.equal(await v.token(),'FICTIONAL_OLD_SESSION');
});

test('a failed transition to session mode restores both slots and never leaves a new session token behind',async()=>{
    const local=area(),session=area();local.data[Vault.TOKEN_KEY]='FICTIONAL_OLD_LOCAL';
    local.remove=()=>{throw Error('fictional denied');};const v=Vault.create({local,session});
    await assert.rejects(v.save('FICTIONAL_NEW',false),/原有權杖已保留/);
    assert.equal(local.data[Vault.TOKEN_KEY],'FICTIONAL_OLD_LOCAL');assert.equal(session.data[Vault.TOKEN_KEY],undefined);
});
