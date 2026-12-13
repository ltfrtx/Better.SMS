'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../completion-bridge.js');
function html(overrides={}) { return {date:'03/12/2026',dateISO:'2026-12-03',subject:'Fictional Science',content:'Example work',teacher:'TEST_TEACHER',time:'20 分鐘',...overrides}; }
function api(overrides={}) { return {date:'2026-12-03',dateISO:'2026-12-03',subject:'Fictional Science',content:'Example  work',teacher:'test_teacher',time:'20 分鐘',apiSource:true,apiId:71,apiClassName:'FAKE_CLASS',...overrides}; }

test('unique normalized cross-source match retains the exact legacy key',()=>{
    const h=html(),a=api(), old=B.legacyKey(h,'homework');
    assert.notEqual(old,B.legacyKey(a,'homework'));
    const p=B.pair([a],[h],'homework');assert.equal(p.matchedApi.size,1);assert.equal(p.matchedHtml.size,1);
    assert.equal(p.api[0].completionAliases119[0],old);assert.equal(p.html[0].completionAliases119[0],old);
    const completed={[old]:true};assert.equal(B.isCompleted(p.api[0],'homework',completed,{}),true);
});

test('toggling a matched record updates both source keys and both directions',()=>{
    const p=B.pair([api()],[html()],'homework'), completed={}, decisions={};
    B.setCompleted(p.api[0],'homework',true,completed,decisions,100);
    assert.equal(B.isCompleted(p.html[0],'homework',completed,decisions),true);
    B.setCompleted(p.html[0],'homework',false,completed,decisions,101);
    assert.equal(B.isCompleted(p.api[0],'homework',completed,decisions),false);
    assert.ok(Object.values(decisions).every(x=>x.value===false));
});

test('API-only completion is retained when a matching HTML record appears later',()=>{
    const a=api(),completed={},decisions={};B.setCompleted(a,'reminders',true,completed,decisions,100);
    const pair=B.pair([a],[html()],'reminders');
    assert.equal(B.isCompleted(pair.html[0],'reminders',completed,decisions),true);
    B.setCompleted(pair.html[0],'reminders',false,completed,decisions,101);
    assert.equal(B.isCompleted(pair.api[0],'reminders',completed,decisions),false);
});

test('an explicit API uncheck beats an older previously unlinked legacy true',()=>{
    const a=api(),h=html(),completed={[B.legacyKey(h,'homework')]:true},decisions={};
    B.setCompleted(a,'homework',false,completed,decisions,150);
    const pair=B.pair([a],[h],'homework');
    assert.equal(B.isCompleted(pair.api[0],'homework',completed,decisions),false);
    assert.equal(B.isCompleted(pair.html[0],'homework',completed,decisions),false);
});

test('an external edit from an old extension is not overwritten by stale metadata',()=>{
    const p=B.pair([api()],[html()],'homework'),completed={},decisions={};
    B.setCompleted(p.api[0],'homework',true,completed,decisions,100);
    delete completed[B.legacyKey(html(),'homework')]; // old extension unchecked the old key
    assert.equal(B.isCompleted(p.html[0],'homework',completed,decisions),false);
});

test('same date and subject with distinct content matches only uniquely; true duplicates remain separate',()=>{
    const h1=html(),h2=html({content:'Second task'}),a1=api(),a2=api({apiId:72,content:'Second task'});
    const p=B.pair([a1,a2],[h1,h2],'homework');assert.equal(p.matchedApi.size,2);
    const duplicated=B.pair([a1,{...a1,apiId:73}],[h1],'homework');
    assert.equal(duplicated.matchedApi.size,0);assert.equal(duplicated.ambiguous,1);
    const completed={[B.legacyKey(h1,'homework')]:true};
    assert.equal(B.unmatchedCompletedHtml(duplicated,'homework',completed,{},'2026-12-01','2026-12-31'),1);
});

test('missing teacher, empty content or an inferred year never causes automatic aliasing',()=>{
    for(const h of [html({teacher:'無'}),html({content:''}),html({date:'03/12'})]) {
        assert.equal(B.fingerprint(h),'');assert.equal(B.pair([api()],[h],'homework').matchedApi.size,0);
    }
    assert.notEqual(B.fingerprint(html({date:'03/12/26'})),'');
});

test('API completion key also depends on class, record fields and kind to avoid ID reuse',()=>{
    const base=B.apiKey(api(),'homework');
    assert.notEqual(base,B.apiKey(api({apiClassName:'OTHER_CLASS'}),'homework'));
    assert.notEqual(base,B.apiKey(api({content:'Different work'}),'homework'));
    assert.notEqual(base,B.apiKey(api(),'reminders'));
    assert.notEqual(base,B.apiKey(api({apiId:72}),'homework'));
});

test('only relevant unpaired completed legacy records prevent safe API migration',()=>{
    const h=html(),p=B.pair([api({content:'Different'})],[h],'homework'),completed={[B.legacyKey(h,'homework')]:true};
    assert.equal(B.hasLegacyTrue(completed),true);
    assert.equal(B.unmatchedCompletedHtml(p,'homework',completed,{},'2026-12-01','2026-12-31'),1);
    assert.equal(B.unmatchedCompletedHtml(p,'homework',completed,{},'2027-01-01','2027-01-31'),0);
});

test('legacy ticks absent from an old HTML cache are not silently ignored',()=>{
    const h=html(), k=B.legacyKey(h,'homework'), completed={[k]:true};
    const empty={homework:[],reminders:[]};
    assert.equal(B.missingCompletedLegacy(empty,completed,'2026-12-01','2026-12-31'),true);
    assert.equal(B.missingCompletedLegacy({homework:[h],reminders:[]},completed,'2026-12-01','2026-12-31'),false);
    assert.equal(B.relevantLegacyTrue(completed,'2027-01-01','2027-01-31'),false);
    assert.equal(B.missingCompletedLegacy(empty,completed,'2027-01-01','2027-01-31'),false);
    assert.equal(B.missingCompletedLegacy(empty,{'unknown-key':true},'2027-01-01','2027-01-31'),true);
    assert.equal(B.missingCompletedLegacy(empty,{[B.legacyKey({...h,date:'03/12'},'reminders')]:true},'2027-01-01','2027-01-31'),true);
});

test('unmatched API-only completion and an edited same-ID item are detected',()=>{
    const a=api(), done={}, decisions={}; B.setCompleted(a,'homework',true,done,decisions,100);
    const noMatch=B.pair([a],[html({content:'A different item'})],'homework');
    assert.equal(B.unmatchedCompletedApi(noMatch,'homework',done,decisions,'2026-12-01'),true);
    const changed=api({content:'Edited description'});
    assert.equal(B.changedCompletedApi([a],[changed],'homework',done,decisions,'2026-12-01','2026-12-31'),true);
    assert.equal(B.changedCompletedApi([a],[a],'homework',done,decisions,'2026-12-01','2026-12-31'),false);
    assert.equal(B.changedCompletedApi([a],[changed],'homework',done,decisions,'2027-01-01','2027-01-31'),false);
});
