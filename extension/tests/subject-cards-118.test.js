const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'..','subject-picker.js'),'utf8');
function setup(){
    const dom=new JSDOM(`<!doctype html><label for="profile-x1">X1</label><select id="profile-x1">
        <option value="ALL">全部（虛構）</option><option value="PHY">物理（虛構）</option>
        <option value="CHEM">化學（虛構）</option><option value="HIST">歷史（虛構）</option>
        <option value="BAFS">商科（虛構）</option><option value="ECON">經濟（虛構）</option>
        <option value="ICT">資訊（虛構）</option><option value="TH">THS（虛構）</option></select>
        <label for="profile-math">Math</label><select id="profile-math"><option value="ALL">全部</option><option value="Gp6">Group 6</option></select>
        <label for="motion-style">效果</label><select id="motion-style"><option value="glass">玻璃</option><option value="off">關閉</option></select>`,
        {runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window,d=w.document;
    w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{left:10,top:10,width:150,height:30}];};
    w.HTMLElement.prototype.getBoundingClientRect=function(){return {left:10,top:10,right:210,bottom:80,width:200,height:70};};
    w.eval(source);return {dom,w,d,picker:w.BetterSMSSubjectPicker.create()};
}

test('subject cards show only confirmed categories, accessible names, codes, and native values',()=>{
    const a=setup(),{d,picker}=a,select=d.querySelector('#profile-x1'),trigger=d.querySelector('#profile-x1-glass-trigger');
    trigger.click();const rows=[...d.querySelectorAll('#better-sms-subject-options [role=option]')];
    assert.equal(d.querySelector('#better-sms-subject-picker').dataset.picker,'subjects');
    assert.deepEqual(rows.map(x=>x.dataset.subjectGroup),['all','science','other','humanities','business','other','other','other']);
    assert.deepEqual(rows.map(x=>x.querySelector('.subject-card-code').textContent),['ALL','PHY','CHEM','HIST','BAFS','ECON','ICT','THS']);
    assert.deepEqual(rows.map(x=>x.getAttribute('aria-label')),[...select.options].map(x=>x.textContent));
    assert.equal(rows[0].getAttribute('aria-selected'),'true');let changes=0;select.addEventListener('change',()=>changes++);
    rows[1].click();assert.equal(select.value,'PHY');assert.equal(changes,1);assert.equal(trigger.dataset.subjectShort,'PHY');
    assert.equal(trigger.dataset.subjectGroup,'science');assert.equal(trigger.textContent,'物理（虛構）');
    trigger.click();d.querySelector('#better-sms-subject-options [data-index="5"]').click();
    assert.equal(select.value,'ECON');assert.equal(trigger.dataset.subjectGroup,'other');
    assert.equal(changes,2);trigger.click();d.querySelector('#better-sms-subject-options [data-index="7"]').click();
    assert.equal(select.value,'TH');assert.equal(trigger.dataset.subjectShort,'THS');assert.equal(changes,3);picker.destroy();assert.equal(select.hidden,false);a.dom.window.close();
});

test('math group is neutral, and motion style keeps its original plain list',()=>{
    const a=setup(),{d,picker}=a;
    d.querySelector('#profile-math-glass-trigger').click();
    let rows=[...d.querySelectorAll('#better-sms-subject-options [role=option]')];
    assert.deepEqual(rows.map(x=>x.dataset.subjectGroup),['all','math']);
    assert.equal(rows[1].querySelector('.subject-card-code').textContent,'Gp6');rows[1].click();
    assert.equal(d.querySelector('#profile-math').value,'Gp6');
    d.querySelector('#motion-style-glass-trigger').click();
    rows=[...d.querySelectorAll('#better-sms-subject-options [role=option]')];
    assert.equal(d.querySelector('#better-sms-subject-picker').dataset.picker,'motion');
    assert.ok(rows.every(x=>!x.classList.contains('subject-game-card')));rows[1].click();
    assert.equal(d.querySelector('#motion-style').value,'off');picker.destroy();a.dom.window.close();
});

test('left and right keys navigate subject options without selecting until Enter',()=>{
    const a=setup(),{d,w,picker}=a,trigger=d.querySelector('#profile-x1-glass-trigger');trigger.focus();trigger.click();
    function key(name){trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));}
    key('ArrowRight');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-1');
    key('ArrowRight');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-2');
    key('ArrowLeft');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-1');
    assert.equal(d.querySelector('#profile-x1').value,'ALL');key('Enter');assert.equal(d.querySelector('#profile-x1').value,'PHY');
    assert.equal(d.activeElement,trigger);picker.destroy();a.dom.window.close();
});
