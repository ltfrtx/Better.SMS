// These are entirely synthetic option labels. The real choices and stored
// values are read by the extension, not copied or changed by this test.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'..','subject-picker.js'),'utf8');
function setup(){
    const subjects=[['ALL','全部（未設定）'],['PHY','Physics'],['CHEM','Chemistry'],['BIO','Biology'],['ICT','ICT'],
        ['HIST','History'],['CHIS','Chinese History'],['JAP','Japanese'],['GEOG','Geography'],
        ['BAFS','BAFS'],['TH','THS'],['ECON','Economics'],['VA','Visual Arts']];
    const choices=subjects.map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
    const math=Array.from({length:6},(_,i)=>`<option value="Gp${i+1}">Group ${i+1}</option>`).join('');
    const dom=new JSDOM(`<!doctype html><div id="quick-filter-panel"><div id="profile-menu" class="profile-content">
        <label for="profile-math">Math Group</label><select id="profile-math"><option value="ALL">全部組別（未設定）</option>${math}</select>
        ${['x1','x2','x3'].map(id=>`<label for="profile-${id}">${id.toUpperCase()}</label><select id="profile-${id}">${choices}</select>`).join('')}
        </div></div><label for="motion-style">效果</label><select id="motion-style"><option value="glass">玻璃</option><option value="off">關閉</option></select>`,
        {runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window,d=w.document;
    w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{left:10,top:10,width:150,height:30}];};
    w.HTMLElement.prototype.getBoundingClientRect=function(){return {left:10,top:10,right:210,bottom:80,width:200,height:70};};
    w.eval(source);return {dom,w,d,picker:w.BetterSMSSubjectPicker.create(),subjects};
}
function choose(d,id,value){
    const select=d.querySelector(`#profile-${id}`),trigger=d.querySelector(`#profile-${id}-glass-trigger`);
    trigger.click();const index=[...select.options].findIndex(o=>o.value===value);assert.notEqual(index,-1);
    d.querySelector(`#better-sms-subject-options [data-index="${index}"]`).click();
}
function types(d){return [...d.querySelectorAll('.subject-ambient-segment')].map(n=>n.dataset.type);}

test('all confirmed categories update only the selected X region while native events and values remain intact',()=>{
    const a=setup(),{d,picker,subjects}=a;
    const expected={ALL:'none',PHY:'science',CHEM:'science',BIO:'science',ICT:'science',HIST:'humanities',CHIS:'humanities',
        JAP:'humanities',GEOG:'humanities',BAFS:'business',TH:'business',ECON:'business',VA:'business'};
    assert.deepEqual(types(d),['none','none','none']);
    choose(d,'x2','TH');choose(d,'x3','HIST');
    let inputs=0,changes=0;const x1=d.querySelector('#profile-x1');
    x1.addEventListener('input',()=>inputs++);x1.addEventListener('change',()=>changes++);
    let prior='ALL';
    for(const [value] of subjects){
        const before=types(d);choose(d,'x1',value);const after=types(d);
        assert.equal(after[0],expected[value],value);assert.deepEqual(after.slice(1),before.slice(1));
        assert.equal(x1.value,value);if(value!==prior){assert.equal(inputs,changes);prior=value;}
    }
    assert.deepEqual([...x1.options].map(o=>o.value),subjects.map(([value])=>value));
    assert.equal(d.querySelector('.subject-ambient').getAttribute('aria-hidden'),'true');
    assert.deepEqual(types(d).slice(1),['business','humanities']);
    picker.destroy();assert.equal(d.querySelector('.subject-ambient'),null);assert.equal(x1.hidden,false);a.dom.window.close();
});

test('Math dropdown writes Group 1 to Group 6 in full, with uppercase GP badges and unchanged legacy values',()=>{
    const a=setup(),{d,picker}=a;const select=d.querySelector('#profile-math');
    const before=types(d);d.querySelector('#profile-math-glass-trigger').click();
    const rows=[...d.querySelectorAll('#better-sms-subject-options [role="option"]')];
    assert.equal(rows[0].querySelector('.glass-subject-option-label').textContent,'全部組別（未設定）');
    for(let i=1;i<=6;i++){
        assert.equal(rows[i].querySelector('.subject-option-badge').textContent,`GP${i}`);
        assert.equal(rows[i].querySelector('.glass-subject-option-label').textContent,`Group ${i}`);
        assert.equal(rows[i].getAttribute('aria-label'),`Group ${i}`);
    }
    rows[5].click();assert.equal(select.value,'Gp5');
    assert.equal(d.querySelector('#profile-math-glass-trigger').dataset.subjectShort,'GP5');
    assert.equal(d.querySelector('#profile-math-glass-trigger .glass-subject-value').textContent,'Group 5');
    assert.deepEqual(types(d),before);picker.destroy();a.dom.window.close();
});

test('BAFS, THS, ICT and Chinese History have left badges without changing accessible labels',()=>{
    const a=setup(),{d,picker}=a;d.querySelector('#profile-x1-glass-trigger').click();
    const rows=[...d.querySelectorAll('#better-sms-subject-options [role="option"]')];
    for(const [index,code,label] of [[4,'ICT','ICT'],[6,'CHIST','Chinese History'],[9,'BAFS','BAFS'],[10,'THS','THS']]){
        const badge=rows[index].querySelector('.subject-option-badge');assert.ok(badge);assert.equal(badge.textContent,code);
        assert.equal(badge.getAttribute('aria-hidden'),'true');assert.equal(rows[index].querySelector('.glass-subject-option-label').textContent,label);
        assert.equal(rows[index].getAttribute('aria-label'),label);
    }
    rows[10].click();assert.equal(d.querySelector('#profile-x1').value,'TH');
    assert.equal(d.querySelector('#profile-x1-glass-trigger').dataset.subjectShort,'THS');
    picker.destroy();a.dom.window.close();
});

test('motion-style dropdown is not affected by subject styling or selection',()=>{
    const a=setup(),{d,picker}=a;
    d.querySelector('#motion-style-glass-trigger').click();
    const rows=[...d.querySelectorAll('#better-sms-subject-options [role=option]')];
    assert.equal(d.querySelector('#better-sms-subject-picker').dataset.picker,'motion');
    assert.ok(rows.every(x=>!x.classList.contains('subject-list-option')&&!x.querySelector('.subject-option-badge')));
    rows[1].click();assert.equal(d.querySelector('#motion-style').value,'off');
    assert.deepEqual(types(d),['none','none','none']);picker.destroy();a.dom.window.close();
});

test('a partial initialization error removes ambient layers and restores native select controls',()=>{
    const dom=new JSDOM('<div id="quick-filter-panel"><div id="profile-menu"><label for="profile-x1">X1</label><select id="profile-x1"><option>ALL</option></select></div></div>',{runScripts:'outside-only'});
    const w=dom.window,d=w.document;w.eval(source);d.querySelector('#profile-x1').insertAdjacentElement=()=>{throw new Error('test failure');};
    assert.throws(()=>w.BetterSMSSubjectPicker.create(),/test failure/);assert.equal(d.querySelector('.subject-ambient'),null);
    assert.equal(d.querySelector('#profile-x1').hidden,false);assert.ok(d.querySelector('label[for="profile-x1"]'));
    assert.equal(d.querySelector('#better-sms-subject-picker'),null);dom.window.close();
});
